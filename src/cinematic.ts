import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { BBox, HillPeak } from './types';
import { Soundtrack } from './soundtrack';
import { buildStoryboard, type FocusKind, type StoryInput } from './storyboard';

export interface CinematicInput extends StoryInput {
    bbox: BBox;
}

class Cancelled extends Error { }

type EndChoice = 'replay' | 'explore';

const HILL_LAYERS = ['hills-circle', 'hills-hit', 'hills-label'];

const fmt = (n: number, digits = 0) =>
    n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Big mountains need a wide frame; small hills need the camera close. */
const zoomFor = (p: HillPeak) => clamp(15 - 0.8 * Math.log2(Math.max(p.prominence, 20) / 20), 10.5, 14.5);

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const setToggle = (button: HTMLButtonElement, pressed: boolean, label: string) => {
    button.setAttribute('aria-pressed', String(pressed));
    button.setAttribute('aria-label', label);
    button.title = label;
};

export class Cinematic {
    private cancelled = false;
    private paused = false;
    private restarting = false;
    /** Fast-forwarding through the intro slides to the count. */
    private skipping = false;
    private atOverview = false;
    private sway = 1;
    private readonly resumeWaiters = new Set<() => void>();
    private readonly pending = new Set<() => void>();
    private readonly music = new Soundtrack();
    private readonly root = el('cinema');
    private readonly heading = el('cinema-heading');
    private readonly sub = el('cinema-sub');
    private readonly caption = el('cinema-caption');
    private readonly counter = el('cinema-counter');
    private readonly muteButton = el<HTMLButtonElement>('cinema-mute');
    private readonly exitButton = el<HTMLButtonElement>('cinema-exit');
    private readonly skipButton = el<HTMLButtonElement>('cinema-skip');
    private readonly pauseButton = el<HTMLButtonElement>('cinema-pause');
    private readonly restartButton = el<HTMLButtonElement>('cinema-restart');
    private readonly credits = el('cinema-credits');
    private readonly endScreen = el('cinema-end');
    private readonly onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') this.stop();
        else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement) && this.endScreen.hidden) {
            e.preventDefault();
            this.togglePause();
        }
    };
    private readonly onMute = () => {
        const muted = this.muteButton.getAttribute('aria-pressed') !== 'true';
        setToggle(this.muteButton, muted, muted ? 'Turn music on' : 'Turn music off');
        this.music.setMuted(muted);
    };
    private readonly onPause = () => this.togglePause();
    private readonly onRestart = () => this.restart();
    private readonly onExit = () => this.stop();
    private readonly onSkip = () => this.skipIntro();
    // The browser drops the wake lock when the tab is hidden; take it again on return.
    private readonly onVisibility = () => {
        if (document.visibilityState === 'visible') void this.keepScreenOn();
    };
    private wakeLock: WakeLockSentinel | null = null;

    constructor(
        private readonly map: MapLibreMap,
        private readonly input: CinematicInput,
        private readonly onShare: () => void = () => undefined,
    ) { }

    async play() {
        this.enter();
        try {
            for (; ;) {
                let result: EndChoice | void;
                try {
                    result = await this.script();
                } catch (err) {
                    if (!(err instanceof Cancelled) || !this.restarting) throw err;
                    result = 'replay';
                }
                if (result !== 'replay') break;
                this.resetRun();
            }
        } catch (err) {
            if (!(err instanceof Cancelled)) throw err;
        } finally {
            this.leave();
        }
    }

    stop() {
        this.cancelled = true;
        this.map.stop();
        for (const resolve of [...this.pending, ...this.resumeWaiters]) resolve();
        this.pending.clear();
        this.resumeWaiters.clear();
    }

    /** Abandons the current run and starts again from the opening scene. */
    restart() {
        this.restarting = true;
        this.stop();
    }

    /** Ends the current intro slide and jumps straight to the count. */
    skipIntro() {
        if (this.skipButton.hidden || this.skipping) return;
        this.skipButton.hidden = true;
        if (this.paused) this.togglePause();
        this.skipping = true;
        this.map.stop();
        for (const resolve of [...this.pending]) resolve();
    }

    togglePause() {
        if (!this.endScreen.hidden) return;
        this.paused = !this.paused;
        this.root.classList.toggle('paused', this.paused);
        setToggle(this.pauseButton, this.paused, this.paused ? 'Resume' : 'Pause');
        if (this.paused) {
            this.music.pause();
            // Freezes the camera; the interrupted move is resumed with its remaining time.
            this.map.stop();
        } else {
            this.music.resume();
            for (const resolve of this.resumeWaiters) resolve();
            this.resumeWaiters.clear();
        }
    }

    private resetRun() {
        this.cancelled = false;
        this.restarting = false;
        this.skipping = false;
        if (this.paused) this.togglePause();
        this.endScreen.hidden = true;
        this.credits.hidden = true;
        this.root.classList.remove('ending');
        this.caption.classList.remove('show');
        this.counter.classList.remove('show');
        this.title('', '');
        this.setFocus(null, 'hill');
        this.setDim(false);
        this.setScrim(false);
        this.music.fade(1, 2);
    }

    private untilResumed() {
        return new Promise<void>((resolve) => this.resumeWaiters.add(resolve)).then(() => this.check());
    }

    private async script(): Promise<EndChoice | void> {
        this.setReveal(0);
        const scenes = buildStoryboard(this.input);
        const introEnd = scenes.findIndex((s) => s.kind === 'reveal');
        this.skipButton.hidden = introEnd <= 0;
        for (const [i, scene] of scenes.entries()) {
            if (i === introEnd) {
                this.skipButton.hidden = true;
                if (this.skipping) {
                    this.skipping = false;
                    this.title('', '');
                    this.setDim(false);
                    await this.overview(1500);
                }
            } else if (this.skipping) {
                continue;
            }
            switch (scene.kind) {
                case 'overview':
                    this.title('', '');
                    this.setScrim(true);
                    this.setDim(!!scene.dim);
                    // Whole-country shots stay north-up, as on any familiar map; the outro also flattens.
                    await this.overview(3000, scene.dim ? 30 : 52);
                    this.title(scene.heading, scene.sub);
                    await this.drift(scene.hold);
                    break;
                case 'title':
                    this.setScrim(true);
                    this.setDim(!!scene.dim);
                    this.title(scene.heading, scene.sub);
                    await this.hold(scene.hold, scene.hold / 400);
                    break;
                case 'reveal': {
                    this.title('', '');
                    this.setScrim(false);
                    const spin = this.hold(scene.duration + 500, 40);
                    await this.reveal(scene.count, scene.duration);
                    await spin;
                    this.music.chime(4);
                    break;
                }
                case 'visit':
                    this.title('', '');
                    this.setScrim(false);
                    await this.visit(scene.hill, `#${fmt(scene.rank)}`, scene.detail, scene.focus, scene.focus === 'hill' ? 0 : 0.6, scene.hold);
                    break;
                case 'credits':
                    this.title('', '');
                    this.setDim(true);
                    this.music.fade(0.35, 5);
                    this.showCredits(scene.lines, scene.signature);
                    await this.hold(scene.hold, 4);
                    this.credits.hidden = true;
                    break;
                case 'end':
                    this.title('', '');
                    return this.showEnd(scene.heading, scene.sub);
            }
        }
        this.title('', '');
    }

    /** Darkens the map behind centred text so it stays readable on light terrain. */
    private setScrim(on: boolean) {
        this.root.classList.toggle('scrim', on);
    }

    private setDim(on: boolean) {
        this.root.classList.toggle('dim', on);
        if (!this.map.getLayer('hills-circle')) return;
        this.map.setPaintProperty('hills-circle', 'circle-opacity-transition', { duration: 1200, delay: 0 });
        this.map.setPaintProperty('hills-circle', 'circle-stroke-opacity-transition', { duration: 1200, delay: 0 });
        this.map.setPaintProperty('hills-circle', 'circle-opacity', on ? 0.25 : 1);
        this.map.setPaintProperty('hills-circle', 'circle-stroke-opacity', on ? 0.25 : 1);
    }

    private showCredits(lines: [string, string][], signature: string) {
        const list = el('cinema-credits-list');
        list.replaceChildren();
        for (const [label, value] of lines) {
            const dt = document.createElement('dt');
            dt.textContent = label;
            const dd = document.createElement('dd');
            dd.textContent = value;
            list.append(dt, dd);
        }
        el('cinema-signature').textContent = signature;
        this.credits.hidden = false;
    }

    /** Holds on the end screen until the viewer replays, explores, or exits. */
    private showEnd(heading: string, sub: string): Promise<EndChoice> {
        el('cinema-end-heading').textContent = heading;
        el('cinema-end-sub').textContent = sub;
        this.root.classList.add('ending');
        this.endScreen.hidden = false;
        const replay = el<HTMLButtonElement>('cinema-replay');
        const explore = el<HTMLButtonElement>('cinema-explore');
        const share = el<HTMLButtonElement>('cinema-end-share');
        replay.focus();
        return new Promise<EndChoice>((resolve) => {
            const done = (choice: EndChoice) => {
                replay.removeEventListener('click', onReplay);
                explore.removeEventListener('click', onExplore);
                share.removeEventListener('click', this.onShare);
                this.pending.delete(onExplore);
                resolve(choice);
            };
            const onReplay = () => done('replay');
            const onExplore = () => done('explore');
            replay.addEventListener('click', onReplay);
            explore.addEventListener('click', onExplore);
            share.addEventListener('click', this.onShare);
            this.pending.add(onExplore);
        });
    }

    private async visit(p: HillPeak, rank: string, detail: string, kind: FocusKind, zoomBoost = 0, hold = 6000) {
        this.setFocus(p, kind);
        this.caption.classList.remove('show');
        this.atOverview = false;
        // Approach from alternating sides, then orbit back toward north, so close-ups never end up upside down.
        this.sway = -this.sway;
        const bearing = this.sway * 30;
        await this.move(
            (ms) =>
                this.map.flyTo({
                    center: [p.lon, p.lat],
                    zoom: zoomFor(p) + zoomBoost,
                    pitch: 62,
                    bearing,
                    duration: ms,
                    curve: 1.6,
                    essential: true,
                }),
            4000,
        );
        const name = p.name;
        this.caption.innerHTML = '';
        const strong = document.createElement('strong');
        strong.textContent = name ? `${rank} · ${name}` : rank;
        const small = document.createElement('span');
        small.textContent = `${detail} · ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;
        this.caption.append(strong, small);
        this.caption.dataset.kind = kind;
        this.caption.classList.add('show');
        this.music.chime();
        await this.orbit(-this.sway * 25, hold);
        this.caption.classList.remove('show');
        this.setFocus(null, kind);
    }

    private overview(duration: number, pitch = 52) {
        const [w, s, e, n] = this.input.bbox;
        this.atOverview = true;
        return this.move(
            (ms) =>
                this.map.fitBounds([w, s, e, n], {
                    padding: { top: 90, bottom: 110, left: 60, right: 60 },
                    pitch,
                    bearing: 0,
                    duration: ms,
                    essential: true,
                }),
            duration,
        );
    }

    /** Keeps the camera alive without spinning: a gentle sway either side of north. */
    private drift(duration: number) {
        this.sway = -this.sway;
        const bearing = this.sway * 6;
        return this.move((ms) => this.map.easeTo({ bearing, duration: ms, easing: easeInOut, essential: true }), duration);
    }

    /** Holds a shot: sways around north on whole-country views, orbits on close-ups. */
    private hold(duration: number, degrees: number) {
        return this.atOverview ? this.drift(duration) : this.orbit(degrees, duration);
    }

    private orbit(degrees: number, duration: number) {
        const target = this.map.getBearing() + degrees;
        return this.move(
            (ms) =>
                this.map.easeTo({
                    bearing: target,
                    duration: ms,
                    easing: (t) => t,
                    essential: true,
                }),
            duration,
        );
    }

    private reveal(total: number, duration: number) {
        this.check();
        this.counter.classList.add('show');
        return new Promise<void>((resolve) => {
            const start = performance.now();
            const chimeEvery = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(total, 1))) - 1);
            let shown = 0;
            let frame = 0;
            let pausedFor = 0;
            let pausedAt = 0;
            const finish = () => {
                cancelAnimationFrame(frame);
                this.pending.delete(finish);
                this.counter.classList.remove('show');
                resolve();
            };
            this.pending.add(finish);
            const tick = (now: number) => {
                if (this.paused) {
                    pausedAt ||= now;
                    frame = requestAnimationFrame(tick);
                    return;
                }
                if (pausedAt) {
                    pausedFor += now - pausedAt;
                    pausedAt = 0;
                }
                const t = Math.min(1, (now - start - pausedFor) / duration);
                const n = Math.round(total * easeInOut(t));
                if (n !== shown) {
                    if (Math.floor(n / chimeEvery) > Math.floor(shown / chimeEvery)) this.music.chime(Math.floor(n / chimeEvery));
                    shown = n;
                    this.setReveal(n);
                    this.counter.textContent = fmt(n);
                }
                if (t < 1) frame = requestAnimationFrame(tick);
                else window.setTimeout(finish, 600);
            };
            frame = requestAnimationFrame(tick);
        }).then(() => this.check());
    }

    /**
     * Runs a camera move and resolves when it ends. If the viewer pauses mid-move, waits for
     * resume and continues to the same target with the remaining time.
     */
    private async move(start: (ms: number) => void, duration: number) {
        let remaining = duration;
        for (; ;) {
            this.check();
            if (this.skipping) return;
            if (this.paused) {
                await this.untilResumed();
                continue;
            }
            const began = performance.now();
            await new Promise<void>((resolve) => {
                const timer = window.setTimeout(done, remaining + 1500);
                const map = this.map;
                const pending = this.pending;
                function done() {
                    window.clearTimeout(timer);
                    map.off('moveend', done);
                    pending.delete(done);
                    resolve();
                }
                this.pending.add(done);
                map.once('moveend', done);
                start(remaining);
            });
            this.check();
            if (!this.paused || this.skipping) return;
            remaining = Math.max(300, remaining - (performance.now() - began));
            await this.untilResumed();
        }
    }

    private check() {
        if (this.cancelled) throw new Cancelled();
    }

    private title(heading: string, sub: string) {
        const box = this.heading.parentElement!;
        box.classList.remove('show');
        if (!heading && !sub) return;
        // Restart the fade-in animation.
        void box.offsetWidth;
        this.heading.textContent = heading;
        this.sub.textContent = sub;
        box.classList.add('show');
    }

    private setReveal(n: number | null) {
        const filter: FilterSpecification | null = n === null ? null : ['<=', ['get', 'rank'], n];
        for (const id of HILL_LAYERS) if (this.map.getLayer(id)) this.map.setFilter(id, filter);
    }

    private setFocus(p: HillPeak | null, kind: FocusKind) {
        const source = this.map.getSource('focus') as GeoJSONSource | undefined;
        source?.setData({
            type: 'FeatureCollection',
            features: p
                ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { kind } }]
                : [],
        });
    }

    private enter() {
        const map = this.map;
        if (!map.getSource('focus')) {
            map.addSource('focus', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
            const color: ExpressionSpecification = ['match', ['get', 'kind'], 'mention', '#c8d0d8', 'last', '#ff5a5f', '#ffd23f'];
            map.addLayer({
                id: 'focus-halo',
                type: 'circle',
                source: 'focus',
                paint: {
                    'circle-radius': 26,
                    'circle-color': 'rgba(0,0,0,0)',
                    'circle-stroke-width': 3,
                    'circle-stroke-color': color,
                },
            });
            map.addLayer({
                id: 'focus-dot',
                type: 'circle',
                source: 'focus',
                paint: { 'circle-radius': 7, 'circle-color': color, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
            });
        }
        map.setLayoutProperty('hills-label', 'visibility', 'none');
        document.body.classList.add('cinematic');
        this.root.hidden = false;
        setToggle(this.muteButton, false, 'Turn music off');
        setToggle(this.pauseButton, false, 'Pause');
        this.muteButton.addEventListener('click', this.onMute);
        this.pauseButton.addEventListener('click', this.onPause);
        this.restartButton.addEventListener('click', this.onRestart);
        this.exitButton.addEventListener('click', this.onExit);
        this.skipButton.addEventListener('click', this.onSkip);
        window.addEventListener('keydown', this.onKey);
        document.addEventListener('visibilitychange', this.onVisibility);
        void this.keepScreenOn();
        this.music.start();
    }

    /** Asks the device not to dim or lock the screen while the cinematic plays (Screen Wake Lock API). */
    private async keepScreenOn() {
        if (!('wakeLock' in navigator) || this.wakeLock) return;
        try {
            this.wakeLock = await navigator.wakeLock.request('screen');
            this.wakeLock.addEventListener('release', () => (this.wakeLock = null));
        } catch {
            // Refused (e.g. low battery or page hidden); the screen just follows its normal timeout.
        }
    }

    private leave() {
        this.music.stop();
        this.paused = false;
        this.root.classList.remove('paused');
        this.setDim(false);
        this.setScrim(false);
        this.credits.hidden = true;
        this.endScreen.hidden = true;
        this.root.classList.remove('ending');
        this.setReveal(null);
        this.setFocus(null, 'hill');
        this.map.setLayoutProperty('hills-label', 'visibility', 'visible');
        this.title('', '');
        this.caption.classList.remove('show');
        this.counter.classList.remove('show');
        this.root.hidden = true;
        document.body.classList.remove('cinematic');
        this.muteButton.removeEventListener('click', this.onMute);
        this.pauseButton.removeEventListener('click', this.onPause);
        this.restartButton.removeEventListener('click', this.onRestart);
        this.exitButton.removeEventListener('click', this.onExit);
        this.skipButton.removeEventListener('click', this.onSkip);
        window.removeEventListener('keydown', this.onKey);
        document.removeEventListener('visibilitychange', this.onVisibility);
        void this.wakeLock?.release();
        this.wakeLock = null;
    }
}

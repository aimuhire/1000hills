import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { BBox, HillPeak } from './types';
import { Soundtrack } from './soundtrack';
import { buildStoryboard, type FocusKind, type StoryInput } from './storyboard';

export interface CinematicInput extends StoryInput {
    bbox: BBox;
}

class Cancelled extends Error { }

const HILL_LAYERS = ['hills-circle', 'hills-label'];

const fmt = (n: number, digits = 0) =>
    n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Big mountains need a wide frame; small hills need the camera close. */
const zoomFor = (p: HillPeak) => clamp(15 - 0.8 * Math.log2(Math.max(p.prominence, 20) / 20), 10.5, 14.5);

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Cinematic {
    private cancelled = false;
    private readonly pending = new Set<() => void>();
    private readonly music = new Soundtrack();
    private readonly root = el('cinema');
    private readonly heading = el('cinema-heading');
    private readonly sub = el('cinema-sub');
    private readonly caption = el('cinema-caption');
    private readonly counter = el('cinema-counter');
    private readonly muteButton = el<HTMLButtonElement>('cinema-mute');
    private readonly exitButton = el<HTMLButtonElement>('cinema-exit');
    private readonly onKey = (e: KeyboardEvent) => e.key === 'Escape' && this.stop();
    private readonly onMute = () => {
        const muted = this.muteButton.getAttribute('aria-pressed') !== 'true';
        this.muteButton.setAttribute('aria-pressed', String(muted));
        this.muteButton.textContent = muted ? 'Music off' : 'Music on';
        this.music.setMuted(muted);
    };
    private readonly onExit = () => this.stop();

    constructor(
        private readonly map: MapLibreMap,
        private readonly input: CinematicInput,
    ) { }

    async play() {
        this.enter();
        try {
            await this.script();
        } catch (err) {
            if (!(err instanceof Cancelled)) throw err;
        } finally {
            this.leave();
        }
    }

    stop() {
        this.cancelled = true;
        this.map.stop();
        for (const resolve of this.pending) resolve();
        this.pending.clear();
    }

    private async script() {
        this.setReveal(0);
        let bearing = -25;
        for (const scene of buildStoryboard(this.input)) {
            switch (scene.kind) {
                case 'overview':
                    this.title('', '');
                    await this.overview(bearing, 4000);
                    this.title(scene.heading, scene.sub);
                    await this.orbit(20, scene.hold);
                    break;
                case 'title':
                    this.title(scene.heading, scene.sub);
                    await this.orbit(scene.hold / 400, scene.hold);
                    break;
                case 'reveal': {
                    this.title('', '');
                    const spin = this.orbit(40, scene.duration + 500);
                    await this.reveal(scene.count, scene.duration);
                    await spin;
                    this.music.chime(4);
                    break;
                }
                case 'visit':
                    this.title('', '');
                    await this.visit(scene.hill, `#${fmt(scene.rank)}`, scene.detail, scene.focus, scene.focus === 'hill' ? 0 : 0.6, scene.hold);
                    break;
            }
            bearing = this.map.getBearing() + 30;
        }
        this.title('', '');
    }

    private async visit(p: HillPeak, rank: string, detail: string, kind: FocusKind, zoomBoost = 0, hold = 6000) {
        this.setFocus(p, kind);
        this.caption.classList.remove('show');
        await this.move(
            () =>
                this.map.flyTo({
                    center: [p.lon, p.lat],
                    zoom: zoomFor(p) + zoomBoost,
                    pitch: 62,
                    bearing: this.map.getBearing() + 35,
                    duration: 5500,
                    curve: 1.6,
                    essential: true,
                }),
            5500,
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
        await this.orbit(25, hold);
        this.caption.classList.remove('show');
        this.setFocus(null, kind);
    }

    private overview(bearing: number, duration: number) {
        const [w, s, e, n] = this.input.bbox;
        return this.move(
            () =>
                this.map.fitBounds([w, s, e, n], {
                    padding: { top: 90, bottom: 110, left: 60, right: 60 },
                    pitch: 52,
                    bearing,
                    duration,
                    essential: true,
                }),
            duration,
        );
    }

    private orbit(degrees: number, duration: number) {
        return this.move(
            () =>
                this.map.easeTo({
                    bearing: this.map.getBearing() + degrees,
                    duration,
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
            const finish = () => {
                cancelAnimationFrame(frame);
                this.pending.delete(finish);
                this.counter.classList.remove('show');
                resolve();
            };
            this.pending.add(finish);
            const tick = (now: number) => {
                const t = Math.min(1, (now - start) / duration);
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

    /** Resolves when the camera move ends (or is interrupted), with a timeout fallback. */
    private move(start: () => void, duration: number) {
        this.check();
        return new Promise<void>((resolve) => {
            const timer = window.setTimeout(done, duration + 1500);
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
            start();
        }).then(() => this.check());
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
        this.muteButton.setAttribute('aria-pressed', 'false');
        this.muteButton.textContent = 'Music on';
        this.muteButton.addEventListener('click', this.onMute);
        this.exitButton.addEventListener('click', this.onExit);
        window.addEventListener('keydown', this.onKey);
        this.music.start();
    }

    private leave() {
        this.music.stop();
        this.setReveal(null);
        this.setFocus(null, 'hill');
        this.map.setLayoutProperty('hills-label', 'visibility', 'visible');
        this.title('', '');
        this.caption.classList.remove('show');
        this.counter.classList.remove('show');
        this.root.hidden = true;
        document.body.classList.remove('cinematic');
        this.muteButton.removeEventListener('click', this.onMute);
        this.exitButton.removeEventListener('click', this.onExit);
        window.removeEventListener('keydown', this.onKey);
    }
}

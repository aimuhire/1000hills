// Renders a vertical (9:16) promo video of the app, frame by frame.
//
//   npm run promo          # → promo/out/hills-promo.mp4   (add `-- --fps 12` for a quick draft)
//
// It starts its own dev server (needed for the dev-only window.__hills handle) with file watching
// off, so editing the project mid-render can't reload the page.
// Every frame is a deterministic camera pose: the map renders until its tiles are idle, then it is
// screenshotted, so the result is smooth regardless of machine speed. Music is the app's own
// procedural score, rendered offline. Output is not committed (promo/out is git-ignored).
import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Page } from 'playwright-core';
import { createServer } from 'vite';

const run = promisify(execFile);
const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > -1 ? process.argv[i + 1] : undefined;
};

const FPS = Number(arg('--fps') ?? 30);
const OUT = path.resolve('promo/out');
const FRAMES = path.join(tmpdir(), 'hills-promo-frames');
const VIDEO = path.join(OUT, 'hills-promo.mp4');
/** Other countries in the montage, each counted to the same 1,000 hills. */
const MONTAGE = (arg('--countries') ?? 'CHE,NPL,IRL').split(',');

type LonLat = [number, number];
interface Camera { center: LonLat; zoom: number; pitch: number; bearing: number }
interface Overlay {
    kicker?: string;
    headline?: string;
    sub?: string;
    note?: string;
    counter?: string;
    counterLabel?: string;
    /** Opacity of the caption block. */
    text: number;
    /** Opacity of the full-frame dark scrim. */
    scrim: number;
    /** Opacity of the end card. */
    end?: number;
}
interface FrameState { camera: Camera; overlay: Overlay; reveal: number; focus: { at: LonLat; opacity: number; radius: number } | null }
interface Scene { duration: number; frame(t: number): FrameState; chimes?: number[] }
interface Hill { lon: number; lat: number; name: string | null; prominence: number; elevation: number }
interface CountryData { country: string; threshold: number; summits: number; hills: Hill[]; detail: { label: string; metres: number } | null; overview: Camera }

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** 0 → 1 → 0 over a scene, with soft edges. */
const fade = (t: number, duration: number, fadeIn = 0.5, fadeOut = 0.5) =>
    clamp01(Math.min(fadeIn ? t / fadeIn : 1, fadeOut ? (duration - t) / fadeOut : 1));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Camera interpolation that pans while zoomed out (like flyTo), so the target never races across the screen. */
function between(a: Camera, b: Camera, k: number): Camera {
    const dz = b.zoom - a.zoom;
    const w = Math.abs(dz) < 0.05 ? k : (1 - 2 ** (-dz * k)) / (1 - 2 ** -dz);
    return {
        center: [lerp(a.center[0], b.center[0], w), lerp(a.center[1], b.center[1], w)],
        zoom: lerp(a.zoom, b.zoom, k),
        pitch: lerp(a.pitch, b.pitch, k),
        bearing: lerp(a.bearing, b.bearing, k),
    };
}
const tweak = (c: Camera, change: Partial<Camera>): Camera => ({ ...c, ...change });

// ---------------------------------------------------------------------------------------------
// Story

function rwandaScenes(d: CountryData): Scene[] {
    const wide = tweak(d.overview, { pitch: 35 });
    const plateau = tweak(d.overview, { zoom: d.overview.zoom + 1.3, pitch: 62, bearing: -20 });
    const top = d.hills[0];
    const closeUp: Camera = { center: [top.lon, top.lat], zoom: 11.6, pitch: 64, bearing: -32 };
    const note = d.detail ? `Elevation: AWS Terrain Tiles · ${fmt(d.detail.metres)} m grid` : 'Elevation: AWS Terrain Tiles';
    const n = d.hills.length;
    const countEnd = 5.4;
    const still = (camera: Camera) => ({ camera, reveal: 0, focus: null });

    return [
        {
            duration: 4.6,
            frame: (t) => ({
                ...still(between(tweak(wide, { zoom: wide.zoom - 0.3 }), wide, ease(t / 4.6))),
                overlay: { kicker: d.country, headline: '“The Land of a Thousand Hills”', sub: 'That’s what Rwanda is famously called.', text: fade(t, 4.6, 0.8), scrim: clamp01(1 - t / 0.8) },
            }),
        },
        {
            duration: 5.6,
            frame: (t) => ({
                ...still(between(wide, plateau, ease(t / 5.6))),
                overlay: { kicker: 'Pays des Mille Collines', headline: 'Rolling hills and steep ridges', sub: 'stretch across much of the country.', text: fade(t, 5.6), scrim: 0 },
            }),
        },
        {
            duration: 4,
            frame: (t) => ({
                ...still(between(plateau, tweak(plateau, { bearing: -6, zoom: plateau.zoom + 0.2 }), t / 4)),
                overlay: { headline: 'But is it literally 1,000 hills?', sub: 'We took the nickname at its word.', text: fade(t, 4), scrim: 0 },
            }),
        },
        {
            duration: 6.6,
            frame: (t) => ({
                ...still(between(tweak(plateau, { bearing: -6, zoom: plateau.zoom + 0.2 }), wide, ease(t / 6.6))),
                overlay: {
                    kicker: 'How we counted',
                    headline: 'Find every summit',
                    sub: 'in satellite elevation data, then measure how much each one stands out from its surroundings.',
                    note,
                    text: fade(t, 6.6),
                    scrim: 0,
                },
            }),
        },
        {
            duration: 7.4,
            chimes: [countEnd],
            frame: (t) => {
                const shown = Math.round(n * clamp01((t - 0.4) / (countEnd - 0.4)) ** 2);
                return {
                    camera: tweak(wide, { zoom: wide.zoom + 0.15 * (t / 7.4) }),
                    reveal: shown,
                    focus: null,
                    overlay: {
                        kicker: `${fmt(d.summits)} summits inside the border`,
                        headline: 'Ranked by how much they stand out',
                        sub: t > countEnd ? `The ${fmt(n)}th stands out ${fmt(d.threshold)} m.` : '',
                        counter: fmt(shown),
                        counterLabel: 'hills',
                        note,
                        text: fade(t, 7.4),
                        scrim: 0,
                    },
                };
            },
        },
        {
            duration: 4.8,
            frame: (t) => ({
                camera: tweak(wide, { zoom: wide.zoom + 0.15 + 0.1 * (t / 4.8) }),
                reveal: n,
                focus: null,
                overlay: { kicker: 'The verdict', headline: `Yes: ${fmt(n)} hills`, sub: `if a hill is anything that stands out ${fmt(d.threshold)} m or more.`, note, text: fade(t, 4.8), scrim: 0 },
            }),
        },
        {
            duration: 6,
            chimes: [3],
            frame: (t) => {
                const arrive = ease(clamp01(t / 3));
                const orbit = clamp01((t - 3) / 3);
                return {
                    camera: t < 3 ? between(tweak(wide, { zoom: wide.zoom + 0.25 }), closeUp, arrive) : tweak(closeUp, { bearing: closeUp.bearing + 14 * orbit }),
                    reveal: n,
                    focus: { at: [top.lon, top.lat], opacity: clamp01((t - 2.4) / 0.6), radius: 16 + 4 * Math.sin(t * 3) },
                    overlay: {
                        kicker: `#1 of ${fmt(n)}`,
                        headline: top.name ?? 'The most prominent summit',
                        sub: d.hills.every((h) => h.elevation <= top.elevation)
                            ? `The highest point in ${d.country}, and the summit that stands out most.`
                            : 'The summit that stands out most.',
                        text: fade(t - 2.6, 3.4),
                        scrim: 0,
                    },
                };
            },
        },
        {
            duration: 2.6,
            frame: (t) => ({
                camera: tweak(closeUp, { bearing: closeUp.bearing + 14 + 6 * (t / 2.6) }),
                reveal: n,
                focus: null,
                overlay: { headline: 'Now count any country.', sub: 'Same rule, anywhere on Earth.', text: fade(t, 2.6, 0.5, 0), scrim: clamp01(t / 0.9) * 0.9 },
            }),
        },
    ];
}

function countryScene(d: CountryData, last: boolean): Scene {
    const wide = tweak(d.overview, { pitch: 40 });
    const duration = 3.8;
    return {
        duration,
        chimes: [0.3],
        frame: (t) => ({
            camera: tweak(wide, { zoom: wide.zoom - 0.15 + 0.3 * (t / duration) }),
            reveal: Math.round(d.hills.length * clamp01((t - 0.2) / 1.8)),
            focus: null,
            overlay: {
                kicker: d.country,
                headline: `${fmt(d.hills.length)} hills`,
                sub: `if a hill stands out ${fmt(d.threshold)} m`,
                text: fade(t, duration, 0.5, last ? 0 : 0.3),
                scrim: Math.max(clamp01(1 - t / 0.5), last ? 0 : clamp01((t - duration + 0.25) / 0.25)) * 0.9,
            },
        }),
    };
}

function endScene(d: CountryData): Scene {
    const wide = tweak(d.overview, { pitch: 40 });
    const duration = 5.2;
    return {
        duration,
        chimes: [0.2],
        frame: (t) => ({
            camera: tweak(wide, { zoom: wide.zoom + 0.15 + 0.1 * (t / duration) }),
            reveal: d.hills.length,
            focus: null,
            overlay: { text: 0, scrim: 0.86 * clamp01(t / 0.6), end: clamp01((t - 0.3) / 0.6) },
        }),
    };
}

// ---------------------------------------------------------------------------------------------
// Page plumbing

const CSS = `
body.promo > :not(#map):not(#promo), body.promo .maplibregl-control-container { display: none !important; }
#promo { position: fixed; inset: 0; pointer-events: none; z-index: 10; color: #fff;
  font-family: -apple-system, 'SF Pro Display', 'Helvetica Neue', system-ui, sans-serif; }
#promo .scrim { position: absolute; inset: 0; background: #0b0d10; z-index: 1; }
#promo .caption, #promo .counter, #promo .note { z-index: 2; }
#promo .end { z-index: 3; }
#promo .grad { position: absolute; inset: 0 0 auto 0; height: 48%; background: linear-gradient(rgba(8,10,14,.85), rgba(8,10,14,.45) 60%, rgba(8,10,14,0)); }
#promo .low { position: absolute; inset: auto 0 0 0; height: 40%; background: linear-gradient(rgba(8,10,14,0), rgba(8,10,14,.7)); }
#promo .caption { position: absolute; left: 34px; right: 34px; top: 112px; text-align: center; }
#promo .kicker { font-size: 16px; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; color: #ffd23f; margin-bottom: 12px; }
#promo .headline { font-size: 42px; font-weight: 800; line-height: 1.1; letter-spacing: -.01em; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
#promo .sub { font-size: 23px; font-weight: 500; line-height: 1.35; margin-top: 14px; color: rgba(255,255,255,.94); text-shadow: 0 1px 10px rgba(0,0,0,.6); }
#promo .counter { position: absolute; left: 0; right: 0; bottom: 215px; text-align: center; font-size: 104px; font-weight: 800;
  font-variant-numeric: tabular-nums; line-height: 1; color: #ffd23f; text-shadow: 0 4px 30px rgba(0,0,0,.6); }
#promo .counter small { display: block; margin-top: 6px; font-size: 16px; letter-spacing: .3em; text-transform: uppercase; color: #fff; }
#promo .note { position: absolute; left: 30px; right: 30px; bottom: 172px; text-align: center; font-size: 13px; color: rgba(255,255,255,.75); }
#promo .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding: 0 40px; text-align: center; }
#promo .end img { width: 88px; height: 88px; }
#promo .end .q { font-size: 36px; font-weight: 800; line-height: 1.15; }
#promo .end .url { font-size: 27px; font-weight: 800; color: #ffd23f; padding: 12px 24px; border: 2px solid #ffd23f; border-radius: 999px; }
#promo .end .by { font-size: 15px; color: rgba(255,255,255,.8); }
#promo .end .ig { font-size: 19px; color: #fff; }
#promo .end .ig b { color: #ffd23f; }
`;

const HTML = `
<div class="grad"></div><div class="low"></div>
<div class="caption"><div class="kicker"></div><div class="headline"></div><div class="sub"></div></div>
<div class="counter"><span></span><small></small></div>
<div class="note"></div>
<div class="scrim"></div>
<div class="end">
  <img src="/favicon.svg" alt="">
  <div class="q">How many hills does your country have?</div>
  <div class="url">hills.aimuhire.com</div>
  <div class="by">Made by <svg class="ig-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle class="dot" cx="17.5" cy="6.5" r="1.2" /></svg>aimateur</div>
  <div class="ig">Follow <b>@aimateur</b> for more cool projects</div>
</div>`;

async function setUpPage(page: Page, url: string) {
    await page.goto(url);
    await page.waitForFunction(() => {
        const h = (window as any).__hills;
        return h && h.map.loaded() && h.map.getSource('hills');
    }, undefined, { timeout: 60_000 });
    await page.addStyleTag({ content: CSS });
    await page.evaluate((html) => {
        const map = (window as any).__hills.map;
        document.body.classList.add('promo');
        const root = document.createElement('div');
        root.id = 'promo';
        root.innerHTML = html;
        document.body.append(root);
        map.setLayoutProperty('hills-label', 'visibility', 'none');
        map.addSource('promo-focus', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
            id: 'promo-focus',
            type: 'circle',
            source: 'promo-focus',
            paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffd23f', 'circle-stroke-width': 3, 'circle-pitch-alignment': 'viewport' },
        });
        map.resize();
    }, HTML);
}

async function loadCountry(page: Page, iso: string): Promise<CountryData> {
    console.log(`Analysing ${iso}…`);
    await page.evaluate((search) => (window as any).__hills.load(search), `?c=${iso}&n=1000`);
    // Lakes are holes in the border polygons; at video scale their outlines read as yellow blobs.
    await page.evaluate(async () => {
        const source = (window as any).__hills.map.getSource('country');
        const fc = await source.getData();
        for (const f of fc.features) {
            const g = f.geometry;
            if (g.type === 'Polygon') g.coordinates = g.coordinates.slice(0, 1);
            if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map((p: number[][][]) => p.slice(0, 1));
        }
        source.setData(fc);
    });
    return page.evaluate(() => {
        const h = (window as any).__hills;
        const input = h.input();
        const camera = h.map.cameraForBounds(input.bbox, { padding: { top: 330, bottom: 150, left: 24, right: 24 } });
        return {
            country: input.country,
            threshold: input.threshold,
            summits: h.summits(),
            detail: input.detail ?? null,
            hills: input.hills.map((p: any) => ({ lon: p.lon, lat: p.lat, name: p.name ?? null, prominence: p.prominence, elevation: p.elevation })),
            overview: { center: [camera.center.lng, camera.center.lat], zoom: camera.zoom - 0.25, pitch: 0, bearing: 0 },
        };
    });
}

/** Applies one frame's state and resolves once the map has finished drawing it. */
function drawFrame(page: Page, state: FrameState) {
    return page.evaluate(async (s) => {
        const map = (window as any).__hills.map;
        const root = document.getElementById('promo')!;
        const q = (sel: string) => root.querySelector(sel) as HTMLElement;
        const text = (sel: string, value: string | undefined) => {
            const el = q(sel);
            if (el.textContent !== (value ?? '')) el.textContent = value ?? '';
            el.style.display = value ? '' : 'none';
        };
        map.jumpTo(s.camera);
        map.setFilter('hills-circle', ['<=', ['get', 'rank'], s.reveal]);
        map.getSource('promo-focus').setData({
            type: 'FeatureCollection',
            features: s.focus ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: s.focus.at } }] : [],
        });
        if (s.focus) {
            map.setPaintProperty('promo-focus', 'circle-radius', s.focus.radius);
            map.setPaintProperty('promo-focus', 'circle-stroke-opacity', s.focus.opacity);
        }
        const o = s.overlay;
        text('.kicker', o.kicker);
        text('.headline', o.headline);
        text('.sub', o.sub);
        text('.note', o.note);
        text('.counter span', o.counter);
        text('.counter small', o.counterLabel);
        q('.caption').style.opacity = String(o.text);
        q('.grad').style.opacity = String(o.text);
        q('.note').style.opacity = String(o.text);
        q('.counter').style.opacity = String(o.counter ? Math.min(1, o.text * 1.5) : 0);
        q('.low').style.opacity = String(o.counter ? o.text : 0);
        q('.scrim').style.opacity = String(o.scrim);
        q('.end').style.opacity = String(o.end ?? 0);
        await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
                if (!done) (done = true), resolve();
            };
            map.once('idle', finish);
            setTimeout(finish, 10_000);
            map.triggerRepaint();
        });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, state);
}

// ---------------------------------------------------------------------------------------------

async function main() {
    await rm(FRAMES, { recursive: true, force: true });
    await mkdir(FRAMES, { recursive: true });
    await mkdir(OUT, { recursive: true });
    const server = await createServer({ server: { port: 4173, strictPort: false, watch: null, hmr: false }, logLevel: 'warn' });
    await server.listen();
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
    page.on('pageerror', (e) => console.warn('page error:', e.message));
    page.on('framenavigated', (f) => f === page.mainFrame() && !f.url().includes('?') && console.warn('page navigated:', f.url()));
    await setUpPage(page, server.resolvedUrls!.local[0]);

    let frame = 0;
    let clock = 0;
    const chimes: number[] = [];
    const render = async (scenes: Scene[]) => {
        for (const scene of scenes) {
            for (const c of scene.chimes ?? []) chimes.push(clock + c);
            const frames = Math.round(scene.duration * FPS);
            for (let i = 0; i < frames; i++) {
                await drawFrame(page, scene.frame(i / FPS));
                await page.screenshot({ path: path.join(FRAMES, `${String(frame++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
                if (frame % FPS === 0) process.stdout.write(`\r  ${(frame / FPS).toFixed(0)} s rendered`);
            }
            clock += frames / FPS;
        }
        process.stdout.write('\n');
    };

    await render(rwandaScenes(await loadCountry(page, 'RWA')));
    let last: CountryData | null = null;
    for (const [i, iso] of MONTAGE.entries()) {
        last = await loadCountry(page, iso);
        await render([countryScene(last, i === MONTAGE.length - 1)]);
    }
    if (last) await render([endScene(last)]);

    console.log('Rendering music…');
    const wav = await page.evaluate(([seconds, at]) => (window as any).__hills.renderMusic(seconds, at), [clock, chimes] as const);
    await writeFile(path.join(FRAMES, 'music.wav'), Buffer.from(wav as string, 'base64'));
    await browser.close();
    await server.close();

    console.log('Encoding…');
    await run('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.jpg'),
        '-i', path.join(FRAMES, 'music.wav'),
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
        '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
        VIDEO,
    ]);
    console.log(`Done: ${VIDEO} (${clock.toFixed(1)} s)`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

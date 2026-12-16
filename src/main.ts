import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { chooseZoom, metersPerPixel } from './mercator';
import { Cinematic, type CinematicInput } from './cinematic';
import { assignNames, fetchPeakNames, withReferences } from './names';
import { loadSnapshot } from './snapshots';
import { fetchCountryFacts, type CountryFacts } from './facts';
import { createCountryPicker } from './countryPicker';
import { enhanceSelect } from './select';
import { COUNTRIES, countryName } from './countries';
import { LocateControl, countryAt } from './locate';
import { ThemeControl, basemapPaint, currentTheme } from './theme';
import { decodeState, encodeState, type Resolution, type ShareState } from './share';
import type { RankBy } from './storyboard';
import { MAX_BORDER_DISTANCE_M, type AnalysisResult, type BBox, type HillPeak, type Polygons, type WorkerMessage, type WorkerRequest } from './types';

const TERRARIUM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const FONT = ['Open Sans Semibold'];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const headline = $('headline');
const shared = decodeState(location.search);
const picker = createCountryPicker(shared.state.country, () => void analyze());
const budgetSelect = $<HTMLSelectElement>('budget');
const analyzeButton = $<HTMLButtonElement>('analyze');
const statusEl = $('status');
const progressBar = $('progress-bar');
const targetInput = $<HTMLInputElement>('target');
const minPromInput = $<HTMLInputElement>('min-prom');
const minPromOut = $('min-prom-out');
const maxPromInput = $<HTMLInputElement>('max-prom');
const minElevInput = $<HTMLInputElement>('min-elev');
const borderInput = $<HTMLInputElement>('border');
const borderTolInput = $<HTMLInputElement>('border-tol');
const labelsSelect = $<HTMLSelectElement>('labels');
const budgetUi = enhanceSelect($<HTMLSelectElement>('budget'));
enhanceSelect(labelsSelect);

const panel = $('panel');
const sheetHandle = $<HTMLButtonElement>('sheet-handle');
// Phone bottom sheet: swipe the handle or title down to reveal the map, up for all settings.
const SHEET_STATES = ['collapsed', 'default', 'expanded'] as const;
type SheetState = (typeof SHEET_STATES)[number];
let sheetState: SheetState = 'default';
function setSheet(state: SheetState) {
    sheetState = state;
    panel.classList.toggle('expanded', state === 'expanded');
    panel.classList.toggle('collapsed', state === 'collapsed');
    sheetHandle.setAttribute('aria-expanded', String(state === 'expanded'));
    sheetHandle.setAttribute('aria-label', state === 'expanded' ? 'Collapse settings' : 'Expand settings');
    if (state !== 'expanded') panel.scrollTop = 0;
}
let swipeFrom: number | null = null;
let swiped = false;
for (const grip of [sheetHandle, $('headline')]) {
    grip.addEventListener('pointerdown', (e) => {
        swipeFrom = e.clientY;
        swiped = false;
    });
}
window.addEventListener('pointerup', (e) => {
    if (swipeFrom === null) return;
    const dy = e.clientY - swipeFrom;
    swipeFrom = null;
    if (Math.abs(dy) < 24) return;
    swiped = true;
    const i = SHEET_STATES.indexOf(sheetState) + (dy > 0 ? -1 : 1);
    setSheet(SHEET_STATES[Math.max(0, Math.min(SHEET_STATES.length - 1, i))]);
});
window.addEventListener('pointercancel', () => (swipeFrom = null));
sheetHandle.addEventListener('click', () => {
    if (swiped) return void (swiped = false);
    setSheet(sheetState === 'expanded' ? 'default' : 'expanded');
});
$('headline').addEventListener('click', () => {
    if (swiped) return void (swiped = false);
    if (sheetState === 'collapsed') setSheet('default');
});
// Dropdowns need room on phones, so opening one expands the sheet.
panel.addEventListener('click', (e) => {
    if (!matchMedia('(max-width: 640px)').matches || sheetState === 'expanded') return;
    if ((e.target as Element).closest('.picker-button')) setSheet('expanded');
});
const exagInput = $<HTMLInputElement>('exag');
const exagOut = $('exag-out');
const countEl = $('count');
const definitionEl = $('definition');
const chart = $<HTMLCanvasElement>('chart');
const playButton = $<HTMLButtonElement>('play');
const playSub = $('play-sub');
const noticeEl = $('notice');
const factsSection = $('facts');
const factsList = $('facts-list');
const useClaimButton = $<HTMLButtonElement>('use-claim');

let peaks: HillPeak[] = [];
let activeWorker: Worker | null = null;
let country: { name: string; bbox: BBox; view: BBox } | null = null;
let hillPopup: maplibregl.Popup | null = null;
/** The loaded border, as soon as it arrives (before the hills are analysed). */
let boundary: { iso: string; name: string; polygons: Polygons } | null = null;
let analysis: AnalysisResult | null = null;
let facts: CountryFacts | null = null;
let baseStatus = '';
let runId = 0;
let cinematicInput: CinematicInput | null = null;
let cinematic: Cinematic | null = null;
let enrichRequest: AbortController | null = null;

const demSource = {
    type: 'raster-dem' as const,
    tiles: [TERRARIUM_TILES],
    encoding: 'terrarium' as const,
    tileSize: 256,
    maxzoom: 15,
    attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> (SRTM, GMTED, ETOPO1)',
};

const style: StyleSpecification = {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
        osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        },
        terrain: demSource,
        hillshade: demSource,
    },
    layers: [
        { id: 'osm', type: 'raster', source: 'osm', paint: basemapPaint(currentTheme()).osm },
        {
            id: 'hillshade', type: 'hillshade', source: 'hillshade', paint: {
                // Anchor the light to the map so shading doesn't swing around as the camera rotates.
                'hillshade-illumination-anchor': 'map',
                'hillshade-illumination-direction': 315,
                'hillshade-illumination-altitude': 40,
                'hillshade-method': 'igor',
                'hillshade-exaggeration': 0.4,
                ...basemapPaint(currentTheme()).hillshade,
            }
        },
    ],
    terrain: { source: 'terrain', exaggeration: 1.5 },
};

// MapLibre derives its worker URL at runtime, which Vite can't see; ship a bundled copy instead.
maplibregl.setWorkerUrl(maplibreWorkerUrl);

const map = new maplibregl.Map({
    container: 'map',
    style,
    center: [29.9, -1.95],
    zoom: 8,
    pitch: 55,
    maxPitch: 80,
    attributionControl: false,
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new LocateControl((message) => showToast(message, 4000), (position) => void checkLocationCountry(position)), 'top-right');
map.addControl(new ThemeControl(() => applyDefinition()), 'top-right');
map.addControl(new maplibregl.ScaleControl(), 'bottom-right');
map.addControl(
    new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
            'Made by <a class="ig-link" href="https://www.instagram.com/aimateur/" target="_blank" rel="noopener" aria-label="aimateur on Instagram"><svg class="ig-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle class="dot" cx="17.5" cy="6.5" r="1.2" /></svg>aimateur</a>',
    }),
);

const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] };

map.on('load', () => {
    map.addSource('country', { type: 'geojson', data: emptyFC });
    map.addSource('hills', { type: 'geojson', data: emptyFC });
    map.addLayer({
        id: 'country-glow',
        type: 'line',
        source: 'country',
        paint: { 'line-color': '#ffd23f', 'line-width': 10, 'line-blur': 8, 'line-opacity': 0.45 },
    });
    map.addLayer({ id: 'country-line', type: 'line', source: 'country', paint: { 'line-color': '#ffd23f', 'line-width': 2 } });
    map.addLayer({
        id: 'hills-circle',
        type: 'circle',
        source: 'hills',
        paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 2.5, 12, 6],
            'circle-color': [
                'interpolate', ['linear'], ['log10', ['max', ['get', 'prominence'], 1]],
                1, '#2c7bb6', 2, '#abd9e9', 2.5, '#fdae61', 3, '#d7191c',
            ],
            'circle-stroke-color': '#fff',
            'circle-stroke-width': 1,
        },
    });
    // Invisible, generous hit area so the small dots are easy to click or tap.
    map.addLayer({
        id: 'hills-hit',
        type: 'circle',
        source: 'hills',
        paint: { 'circle-radius': matchMedia('(pointer: coarse)').matches ? 22 : 14, 'circle-opacity': 0 },
    });
    map.addLayer({
        id: 'hills-label',
        type: 'symbol',
        source: 'hills',
        layout: {
            'text-field': ['get', 'label'],
            'text-font': FONT,
            'text-size': ['case', ['!=', ['get', 'name'], ''], 13, 11],
            'text-offset': [0, -1.2],
            'text-anchor': 'bottom',
            // Named summits win label collisions, then more prominent ones.
            'symbol-sort-key': ['case', ['!=', ['get', 'name'], ''], ['-', ['get', 'rank'], 1e6], ['get', 'rank']],
        },
        paint: { ...basemapPaint(currentTheme()).label, 'text-halo-width': 1.5 },
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
        if (cinematic) return;
        // A label belongs to one summit, so it wins; otherwise take the dot nearest the pointer.
        const label = map.queryRenderedFeatures(e.point, { layers: ['hills-label'] })[0];
        const hits = label ? [label] : map.queryRenderedFeatures(e.point, { layers: ['hills-hit'] });
        if (!hits.length) return;
        const distance = (g: Feature['geometry']) => map.project((g as Point).coordinates as [number, number]).dist(e.point);
        const f = hits.reduce((a, b) => (distance(b.geometry) < distance(a.geometry) ? b : a));
        const p = f.properties as { rank: number; name?: string; elevation: number; prominence: number; saddleElevation: number; outsideBy: number };
        const [lon, lat] = (f.geometry as Point).coordinates;
        const title = document.createElement('strong');
        title.textContent = p.name ? `Hill #${p.rank} · ${p.name}` : `Hill #${p.rank}`;
        const body = document.createElement('div');
        body.innerHTML =
            `Summit: ${p.elevation.toFixed(0)} m<br>` +
            `Prominence: ${p.prominence.toFixed(1)} m<br>Key col: ${p.saddleElevation.toFixed(0)} m<br>` +
            (p.outsideBy > 0 ? `Shared border summit (${p.outsideBy.toFixed(0)} m outside the boundary)<br>` : '') +
            `<span class="muted">${lat.toFixed(5)}, ${lon.toFixed(5)}</span>`;
        const maps = document.createElement('a');
        maps.className = 'maps-link';
        maps.href = `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${lat.toFixed(6)},${lon.toFixed(6)}` })}`;
        maps.target = '_blank';
        maps.rel = 'noopener noreferrer';
        maps.textContent = 'Open in Google Maps ↗';
        const content = document.createElement('div');
        content.append(title, body, maps);
        hillPopup?.remove();
        hillPopup = new maplibregl.Popup()
            .setLngLat([lon, lat])
            .setDOMContent(content)
            .addTo(map);
    });
    for (const layer of ['hills-hit', 'hills-label']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }

    void start();
});
// Registered after the setup handler, so it resolves once the app's sources and layers exist.
const mapReady = new Promise<void>((resolve) => map.once('load', () => resolve()));
// Start the attribution collapsed (its "i" expands it); expanded, it runs under the bottom play bar.
void mapReady.then(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
let analysisFailed = false;

const BUDGETS: Record<Resolution, string> = { fast: '3000000', detailed: '8000000', max: '16000000' };
const shareButton = $<HTMLButtonElement>('share');
const toast = $('toast');
const intro = $('intro');
const introPlay = $<HTMLButtonElement>('intro-play');
const introStatus = $('intro-status');
let autoplayPending = shared.play;
let enrichPromise: Promise<void> = Promise.resolve();

function readControls(): ShareState {
    return {
        country: picker.value,
        resolution: (Object.keys(BUDGETS) as Resolution[]).find((r) => BUDGETS[r] === budgetSelect.value) ?? 'detailed',
        mode: mode() === 'threshold' ? 'threshold' : 'target',
        rankBy: rankBy(),
        count: requestedCount().value,
        minProminence: 10 ** Number(minPromInput.value),
        maxProminence: numberOrNull(maxPromInput),
        minElevation: numberOrNull(minElevInput),
        border: borderInput.checked,
        borderTolerance: Number(borderTolInput.value) || 0,
    };
}

function writeControls(state: ShareState) {
    picker.set(state.country);
    budgetSelect.value = BUDGETS[state.resolution];
    budgetUi.refresh();
    (document.querySelector(`input[name="mode"][value="${state.mode}"]`) as HTMLInputElement).checked = true;
    (document.querySelector(`input[name="rank"][value="${state.rankBy}"]`) as HTMLInputElement).checked = true;
    targetInput.value = String(state.count);
    minPromInput.value = String(Math.log10(state.minProminence));
    maxPromInput.value = state.maxProminence === null ? '' : String(state.maxProminence);
    minElevInput.value = state.minElevation === null ? '' : String(state.minElevation);
    borderInput.checked = state.border;
    borderTolInput.value = String(state.borderTolerance);
}

const shareUrl = (play: boolean) => {
    const url = new URL(location.href);
    url.search = encodeState(readControls(), play).toString();
    url.hash = '';
    return url.href;
};

let toastTimer = 0;
function showToast(text: string, ms = 2600) {
    toast.textContent = text;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), ms);
}

async function shareCinematic() {
    if (!cinematicInput) return;
    const url = shareUrl(true);
    const n = cinematicInput.hills.length;
    const title = `${fmt(n)} ${n === 1 ? 'hill' : 'hills'} of ${cinematicInput.country}`;
    // Native share sheets suit phones; on desktop a copied link is what people expect.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try {
            await navigator.share({ title, text: `${title}: a cinematic hill count`, url });
            return;
        } catch (err) {
            if ((err as Error).name === 'AbortError') return;
        }
    }
    try {
        await navigator.clipboard.writeText(url);
        showToast(`Link copied: ${title} cinematic`);
    } catch {
        showToast(`Copy this link: ${url}`, 10_000);
    }
}

async function playCinematic() {
    if (!cinematicInput || cinematic) return;
    hillPopup?.remove();
    hillPopup = null;
    cinematic = new Cinematic(map, cinematicInput, () => void shareCinematic());
    playButton.disabled = true;
    try {
        await cinematic.play();
    } finally {
        cinematic = null;
        applyDefinition();
    }
}

/** Applies settings from the URL; a shared `play=1` link opens on a play screen (audio needs a click). */
async function start() {
    writeControls(shared.state);
    syncAllRanges();
    if (autoplayPending) {
        document.body.classList.add('intro');
        intro.hidden = false;
        $('intro-heading').textContent = countryName(shared.state.country);
        $('intro-sub').textContent =
            shared.state.mode === 'target'
                ? shared.state.rankBy === 'elevation'
                    ? `The ${fmt(shared.state.count)} highest summits`
                    : `${fmt(shared.state.count)} hills, counted by prominence`
                : `Every summit rising at least ${fmt(shared.state.minProminence)} m`;
    }
    await analyze();
    if (autoplayPending) introStatus.textContent = 'Looking up hill names…';
    // Lookups have their own timeouts, so this always settles; bundled countries resolve instantly.
    await enrichPromise;
    if (!autoplayPending) return;
    introPlay.disabled = !cinematicInput;
    introStatus.textContent = cinematicInput ? playSub.textContent ?? '' : 'Nothing to show for this definition';
    if (cinematicInput) introPlay.focus();
}

function closeIntro() {
    autoplayPending = false;
    intro.hidden = true;
    document.body.classList.remove('intro');
    syncUrl();
}

function syncUrl() {
    history.replaceState(null, '', `?${encodeState(readControls(), autoplayPending)}`);
}

async function fetchJson<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
    return res.json() as Promise<T>;
}

async function fetchCountry(iso: string): Promise<{ fc: FeatureCollection; name: string }> {
    const meta = await fetchJson<{ simplifiedGeometryGeoJSON?: string; gjDownloadURL: string; boundaryName?: string }>(
        `https://www.geoboundaries.org/api/current/gbOpen/${iso}/ADM0/`,
    );
    const fc = await fetchJson<FeatureCollection>(meta.simplifiedGeometryGeoJSON ?? meta.gjDownloadURL);
    return { fc, name: meta.boundaryName ?? iso };
}

function extractPolygons(fc: FeatureCollection): Polygons {
    const out: Polygons = [];
    for (const f of fc.features) {
        if (f.geometry?.type === 'Polygon') out.push(f.geometry.coordinates);
        else if (f.geometry?.type === 'MultiPolygon') out.push(...f.geometry.coordinates);
    }
    if (!out.length) throw new Error('Boundary contains no polygons');
    return out;
}

function bboxOf(polygons: Polygons): BBox {
    const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const poly of polygons)
        for (const [lon, lat] of poly[0]) {
            b[0] = Math.min(b[0], lon);
            b[1] = Math.min(b[1], lat);
            b[2] = Math.max(b[2], lon);
            b[3] = Math.max(b[3], lat);
        }
    return b;
}

/**
 * Camera framing. Countries crossing the 180° meridian (Alaska's Aleutians, Russia, Fiji) otherwise
 * span the whole globe; measuring longitudes 0–360 gives their real extent (east may exceed 180).
 */
function viewBoundsOf(polygons: Polygons): BBox {
    const b = bboxOf(polygons);
    const shifted = bboxOf(polygons.map((poly) => poly.map((ring) => ring.map(([lon, lat]) => [lon < 0 ? lon + 360 : lon, lat]))));
    return shifted[2] - shifted[0] < b[2] - b[0] ? shifted : b;
}

function runWorker(request: WorkerRequest): Promise<AnalysisResult> {
    activeWorker?.terminate();
    const worker = new Worker(new URL('./hills.worker.ts', import.meta.url), { type: 'module' });
    activeWorker = worker;
    return new Promise((resolve, reject) => {
        worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
            const msg = e.data;
            if (msg.type === 'progress') {
                setStatus(msg.message);
                progressBar.style.width = `${msg.fraction * 100}%`;
                return;
            }
            worker.terminate();
            if (activeWorker === worker) activeWorker = null;
            if (msg.type === 'result') resolve(msg.result);
            else reject(new Error(msg.message));
        };
        worker.onerror = (e) => reject(new Error(e.message || 'Worker failed'));
        worker.postMessage(request);
    });
}

function setStatus(text: string) {
    statusEl.textContent = text;
}

/** The playful nickname (e.g. Rwanda's “Land of a Thousand Hills”) applies only when counting exactly its number. */
const nicknameApplies = () =>
    !!facts?.nickname && facts.claimedCount !== null && mode() === 'target' && requestedCount().value === facts.claimedCount;

function setHeadline(name: string) {
    headline.textContent = nicknameApplies() ? `${facts!.nickname}?` : `How many hills does ${name} have?`;
    document.title = `${name} · Hill Counter · hills.aimuhire.com`;
}

async function analyze() {
    const iso = picker.value;
    const id = ++runId;
    analyzeButton.disabled = true;
    progressBar.style.width = '0';
    enrichRequest?.abort();
    peaks = [];
    country = null;
    analysis = null;
    facts = null;
    analysisFailed = false;
    setHeadline(countryName(iso));
    applyDefinition();
    try {
        setStatus(`Loading ${countryName(iso)} boundary from geoBoundaries…`);
        const { fc, name } = await fetchCountry(iso);
        await mapReady;
        if (id !== runId) return;
        const polygons = extractPolygons(fc);
        boundary = { iso, name, polygons };
        const bbox = bboxOf(polygons);
        const view = viewBoundsOf(polygons);
        (map.getSource('country') as GeoJSONSource).setData(fc);
        const narrow = window.innerWidth <= 640;
        map.fitBounds([view[0], view[1], view[2], view[3]], {
            padding: narrow
                ? { top: 20, bottom: window.innerHeight / 2 + 20, left: 20, right: 20 }
                : { top: 40, bottom: 40, left: 360, right: 40 },
            pitch: 45,
        });

        const pad = MAX_BORDER_DISTANCE_M / 100_000;
        const demBBox: BBox = [bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad];
        const zoom = chooseZoom(demBBox, Number(budgetSelect.value));
        const result = await runWorker({ bbox: demBBox, zoom, polygons });
        if (id !== runId) return;
        peaks = result.peaks;
        analysis = result;
        country = { name, bbox, view };
        const res = metersPerPixel((bbox[1] + bbox[3]) / 2, result.zoom);
        const insideCount = peaks.filter((p) => p.outsideBy === 0).length;
        baseStatus =
            `${iso}: ${insideCount.toLocaleString()} summits ≥ 1 m prominence (+${(peaks.length - insideCount).toLocaleString()} near the border) · DEM z${result.zoom} ` +
            `(~${res.toFixed(0)} m/px, ${result.tiles} tiles, ${((result.width * result.height) / 1e6).toFixed(1)}M cells` +
            (result.despiked ? `, ${result.despiked.toLocaleString()} spike cells repaired)` : ')');
        setStatus(`${baseStatus} · looking up names and reference facts…`);
        progressBar.style.width = '100%';
        void (enrichPromise = enrich(iso, bbox, peaks));
    } catch (err) {
        if (id !== runId) return;
        analysisFailed = true;
        setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
        analyzeButton.disabled = false;
        applyDefinition();
    }
}

/** Adds reference facts and summit names: from a bundled snapshot when there is one, otherwise live (Wikidata, OSM). */
async function enrich(iso: string, bbox: BBox, forPeaks: HillPeak[]) {
    const request = new AbortController();
    enrichRequest = request;
    const stale = () => request.signal.aborted || forPeaks !== peaks;
    const snapshot = await loadSnapshot(iso).catch(() => null);
    const [countryFacts, livePlaces] = snapshot
        ? [snapshot.facts, snapshot.places]
        : await Promise.all([
            fetchCountryFacts(iso, request.signal).catch(() => null),
            fetchPeakNames(bbox, request.signal).catch(() => []),
        ]);
    if (stale()) return;
    facts = countryFacts;
    if (country) setHeadline(country.name);
    const lowest = facts?.lowest?.elevation;
    if (lowest !== null && lowest !== undefined) {
        // The grid's top summit has no higher ground in the data; the country's published low point is a better base.
        for (const p of peaks) {
            if (!p.unbounded) continue;
            p.prominence = p.elevation - lowest;
            p.saddleElevation = lowest;
        }
        peaks.sort((a, b) => b.prominence - a.prominence);
    }
    const places = withReferences(livePlaces, facts?.highest ? [facts.highest] : []);
    const named = assignNames(peaks, places, analysis ? metersPerPixel((bbox[1] + bbox[3]) / 2, analysis.zoom) : 0);
    setStatus(`${baseStatus} · ${named} summits named (OSM + Wikidata${snapshot ? ', bundled' : ''})`);
    applyDefinition();
}

const fmt = (n: number, digits = 0) =>
    n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });

function renderFacts(candidates: HillPeak[]) {
    factsSection.hidden = !facts;
    useClaimButton.hidden = true;
    factsList.replaceChildren();
    if (!facts) return;
    const add = (kind: 'ok' | 'warn' | 'info', text: string) => {
        const li = document.createElement('li');
        li.className = kind;
        li.textContent = text;
        factsList.append(li);
    };

    const high = facts.highest;
    if (high) {
        const published = `${high.name}${high.elevation !== null ? ` (${fmt(high.elevation)} m)` : ''}`;
        const match = peaks.find((p) => p.name === high.name);
        const tallest = candidates.reduce<HillPeak | null>((a, b) => (!a || b.elevation > a.elevation ? b : a), null);
        if (!match) add('warn', `Highest point: ${published}, but no matching summit was found in the elevation data.`);
        else if (!candidates.includes(match))
            add('warn', `Highest point: ${published} is ${fmt(match.outsideBy)} m outside the boundary. Turn on “Include shared border summits” to count it.`);
        else if (tallest !== match)
            add('warn', `Highest point: ${published}, but the tallest counted summit is ${tallest?.name ?? 'an unnamed summit'} (${fmt(tallest?.elevation ?? 0)} m).`);
        else add('ok', `Highest point: ${published}. Elevation data: ${fmt(match.elevation)} m.`);
    }

    const low = facts.lowest;
    if (low && low.elevation !== null && analysis?.lowest) {
        const diff = analysis.lowest.elevation - low.elevation;
        add(
            Math.abs(diff) <= 100 ? 'ok' : 'warn',
            `Lowest point: ${low.name} (${fmt(low.elevation)} m). Elevation data: ${fmt(analysis.lowest.elevation)} m.`,
        );
    }

    if (facts.nickname) {
        const claim = facts.claimedCount;
        if (claim === null) add('info', `Nickname: “${facts.nickname}”.`);
        else if (claim > candidates.length)
            add('warn', `“${facts.nickname}” claims ${fmt(claim)}, more than the ${fmt(candidates.length)} summits detected at this resolution.`);
        else {
            add('info', `“${facts.nickname}”: exactly ${fmt(claim)} hills means a summit must rise ≥ ${fmt(candidates[claim - 1].prominence, 1)} m above its key col.`);
            if (mode() !== 'target' || requestedCount().value !== claim) {
                useClaimButton.textContent = `Use the claimed count (${fmt(claim)})`;
                useClaimButton.hidden = false;
            }
        }
    }
}

/** Parses the top-N input; anything that isn't a whole number ≥ 1 falls back to 1. */
function requestedCount(): { value: number; valid: boolean } {
    const raw = Number(targetInput.value);
    const value = Math.floor(raw);
    return Number.isFinite(raw) && value >= 1 ? { value, valid: true } : { value: 1, valid: false };
}

const numberOrNull = (input: HTMLInputElement) => (input.value.trim() === '' ? null : Number(input.value));
const mode = () => (document.querySelector('input[name="mode"]:checked') as HTMLInputElement).value;
const rankBy = (): RankBy =>
    (document.querySelector('input[name="rank"]:checked') as HTMLInputElement).value === 'elevation' ? 'elevation' : 'prominence';

function applyDefinition() {
    const minProm = 10 ** Number(minPromInput.value);
    const byHeight = rankBy() === 'elevation';
    minPromOut.textContent = `${minProm < 10 ? minProm.toFixed(1) : minProm.toFixed(0)} m`;
    $('target-row').hidden = mode() !== 'target';
    $('threshold-row').hidden = mode() !== 'threshold' && !byHeight;
    $('rank-hint').hidden = !byHeight;

    const maxProm = numberOrNull(maxPromInput);
    const minElev = numberOrNull(minElevInput);
    const borderTolerance = borderInput.checked ? Math.min(MAX_BORDER_DISTANCE_M, Number(borderTolInput.value) || 0) : 0;
    $('border-row').hidden = !borderInput.checked;
    const candidates = peaks.filter(
        (p) =>
            p.outsideBy <= borderTolerance &&
            (maxProm === null || p.prominence <= maxProm) &&
            (minElev === null || p.elevation >= minElev),
    );
    // Prominence-ordered base list; height ranking keeps only separate summits, then reorders.
    const pool = byHeight
        ? candidates.filter((p) => p.prominence >= minProm).sort((a, b) => b.elevation - a.elevation)
        : candidates;
    const requested = requestedCount();
    const selected =
        mode() === 'target'
            ? pool.slice(0, requested.value)
            : pool.filter((p) => p.prominence >= minProm);
    const last = selected.at(-1);
    const threshold = last ? (byHeight || mode() === 'threshold' ? minProm : last.prominence) : null;
    const notices: string[] = [];
    if (mode() === 'target' && !requested.valid) notices.push('Enter a whole number of 1 or more; showing 1.');
    if (peaks.length && mode() === 'target' && requested.value > pool.length) {
        notices.push(
            `You asked for ${fmt(requested.value)}, but only ${fmt(pool.length)} summits match this definition at this resolution, so all of them are shown. ` +
            'Try a higher DEM resolution or loosen the filters.',
        );
    }
    if (peaks.length && !selected.length) notices.push('No summit matches this definition.');
    noticeEl.textContent = notices.join(' ');
    noticeEl.hidden = !notices.length;
    const detail =
        analysis && country
            ? {
                label: budgetSelect.selectedOptions[0]?.textContent ?? 'Detailed',
                metres: Math.round(metersPerPixel((country.bbox[1] + country.bbox[3]) / 2, analysis.zoom)),
            }
            : undefined;
    cinematicInput =
        country && threshold !== null
            ? {
                country: country.name,
                bbox: country.view,
                hills: selected,
                mentions: pool.slice(selected.length, selected.length + 3),
                threshold,
                rankBy: rankBy(),
                requested: mode() === 'target' ? requested.value : null,
                nickname: nicknameApplies() ? facts!.nickname : null,
                claimedCount: nicknameApplies() ? facts!.claimedCount : null,
                filters: {
                    maxProminence: maxProm,
                    minElevation: minElev,
                    borderTolerance: borderInput.checked ? borderTolerance : null,
                },
                detail,
            }
            : null;
    setHeadline(country?.name ?? countryName(picker.value));
    playButton.disabled = !cinematicInput || cinematic !== null;
    playSub.textContent = cinematicInput
        ? `${fmt(cinematicInput.hills.length)} ${cinematicInput.hills.length === 1 ? 'hill' : 'hills'} of ${cinematicInput.country}`
        : peaks.length ? 'No hills match this definition' : analysisFailed ? 'Analysis failed · try Re-analyze' : 'Analyzing…';
    renderFacts(candidates);

    countEl.textContent = peaks.length ? `${fmt(selected.length)} ${selected.length === 1 ? 'hill' : 'hills'}` : '—';
    definitionEl.textContent =
        threshold === null || !last
            ? ''
            : (byHeight
                ? `The ${fmt(selected.length)} highest summits rising ≥ ${threshold.toFixed(0)} m above their key col, from ${fmt(selected[0].elevation)} m down to ${fmt(last.elevation)} m`
                : `Every summit rising ≥ ${threshold.toFixed(1)} m above its key col`) +
            (maxProm !== null ? `, ≤ ${maxProm} m prominence` : '') +
            (minElev !== null ? `, summit ≥ ${minElev} m` : '') +
            '.' +
            (detail ? ` Measured with the “${detail.label}” setting (~${detail.metres} m grid); other settings give a different line.` : '');

    const showValue = labelsSelect.value === 'rank-prom';
    const value = (p: HillPeak) => (byHeight ? `${fmt(p.elevation)} m` : `${p.prominence.toFixed(0)} m`);
    const features: Feature[] = selected.map((p, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        properties: {
            rank: i + 1,
            name: p.name ?? '',
            elevation: p.elevation,
            prominence: p.prominence,
            saddleElevation: p.saddleElevation,
            outsideBy: p.outsideBy,
            label: labelsSelect.value === 'none' ? '' : `#${i + 1}${p.name ? ` ${p.name}` : ''}${showValue ? ` · ${value(p)}` : ''}`,
        },
    }));
    (map.getSource('hills') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
    drawChart(candidates, byHeight ? null : threshold, selected.length);
    shareButton.disabled = !cinematicInput;
    if (country) syncUrl();
}

function drawChart(candidates: HillPeak[], threshold: number | null, count: number) {
    const dpr = window.devicePixelRatio || 1;
    const w = chart.clientWidth;
    const h = chart.clientHeight;
    chart.width = w * dpr;
    chart.height = h * dpr;
    const ctx = chart.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    if (!candidates.length) return;

    const pad = { l: 34, r: 8, t: 8, b: 20 };
    const xMax = Math.max(10, candidates[0].prominence);
    const yMax = Math.max(10, candidates.length);
    const sx = (v: number) => pad.l + (Math.log10(Math.max(v, 1)) / Math.log10(xMax)) * (w - pad.l - pad.r);
    const sy = (v: number) => h - pad.b - (Math.log10(Math.max(v, 1)) / Math.log10(yMax)) * (h - pad.t - pad.b);

    const dark = currentTheme() === 'dark';
    ctx.strokeStyle = dark ? '#34433c' : '#c9d4cd';
    ctx.fillStyle = dark ? '#9fb3a7' : '#5f7368';
    ctx.font = '10px system-ui';
    for (let d = 1; d <= xMax; d *= 10) {
        ctx.beginPath();
        ctx.moveTo(sx(d), pad.t);
        ctx.lineTo(sx(d), h - pad.b);
        ctx.stroke();
        ctx.fillText(`${d}m`, sx(d) - 6, h - 6);
    }
    for (let d = 1; d <= yMax; d *= 10) {
        ctx.beginPath();
        ctx.moveTo(pad.l, sy(d));
        ctx.lineTo(w - pad.r, sy(d));
        ctx.stroke();
        ctx.fillText(d >= 1000 ? `${d / 1000}k` : `${d}`, 4, sy(d) + 3);
    }

    ctx.strokeStyle = dark ? '#4fbf86' : '#1f7a4d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(candidates.length / 600));
    for (let i = 0; i < candidates.length; i += step) {
        const x = sx(candidates[i].prominence);
        const y = sy(i + 1);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.lineWidth = 1;

    if (threshold !== null) {
        ctx.fillStyle = '#d7191c';
        ctx.beginPath();
        ctx.arc(sx(threshold), sy(count), 4, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = dark ? '#9fb3a7' : '#5f7368';
    ctx.fillText('hills counted vs. prominence threshold (log–log)', pad.l + 4, pad.t + 10);
}

analyzeButton.addEventListener('click', () => void analyze());
useClaimButton.addEventListener('click', () => {
    if (facts?.claimedCount == null) return;
    (document.querySelector('input[name="mode"][value="target"]') as HTMLInputElement).checked = true;
    targetInput.value = String(facts.claimedCount);
    applyDefinition();
});
playButton.addEventListener('click', () => void playCinematic());
shareButton.addEventListener('click', () => void shareCinematic());
$('cinema-share').addEventListener('click', () => void shareCinematic());
introPlay.addEventListener('click', () => {
    closeIntro();
    void playCinematic();
});
$('intro-skip').addEventListener('click', closeIntro);
for (const el of [targetInput, minPromInput, maxPromInput, minElevInput, borderInput, borderTolInput, labelsSelect]) {
    el.addEventListener('input', applyDefinition);
}
document.querySelectorAll('input[name="mode"], input[name="rank"]').forEach((el) => el.addEventListener('change', applyDefinition));
exagInput.addEventListener('input', () => {
    const v = Number(exagInput.value);
    exagOut.textContent = `${v.toFixed(1)}×`;
    map.setTerrain(v > 0 ? { source: 'terrain', exaggeration: v } : null);
});
budgetSelect.addEventListener('change', () => void analyze());

function syncRangeFill(range: HTMLInputElement) {
    const min = Number(range.min || 0);
    const max = Number(range.max || 100);
    range.style.setProperty('--fill', `${((Number(range.value) - min) / (max - min)) * 100}%`);
}
function syncAllRanges() {
    document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(syncRangeFill);
}
document.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((range) => {
    syncRangeFill(range);
    range.addEventListener('input', () => syncRangeFill(range));
});
window.addEventListener('resize', applyDefinition);

/** Even-odd ray casting over every ring, so lakes and enclaves count as outside. */
function insidePolygons(lon: number, lat: number, polygons: Polygons): boolean {
    let inside = false;
    for (const polygon of polygons)
        for (const ring of polygon)
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [xi, yi] = ring[i];
                const [xj, yj] = ring[j];
                if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
            }
    return inside;
}

const locateDialog = $<HTMLDialogElement>('locate-dialog');
/** When the viewer's location is outside the country on screen, says where they are and offers to switch. */
async function checkLocationCountry(position: GeolocationPosition) {
    const { latitude: lat, longitude: lon } = position.coords;
    const shown = boundary;
    if (!shown || insidePolygons(lon, lat, shown.polygons)) return;
    const here = await countryAt(lat, lon);
    if (boundary !== shown || cinematic) return;
    const supported = here?.iso3 && here.iso3 !== shown.iso && COUNTRIES.some(([iso3]) => iso3 === here.iso3) ? here.iso3 : null;
    if (!supported) {
        showToast(here ? `You’re in ${here.name}, outside ${shown.name}.` : `You’re outside ${shown.name}.`, 4000);
        return;
    }
    $('locate-heading').textContent = `You’re in ${countryName(supported)}`;
    $('locate-body').textContent = `The map is showing ${shown.name}. Count the hills where you are instead?`;
    $('locate-stay').textContent = `Stay on ${shown.name}`;
    $('locate-switch').textContent = `Count ${countryName(supported)}’s hills`;
    locateDialog.returnValue = '';
    locateDialog.showModal();
    locateDialog.addEventListener(
        'close',
        () => {
            if (locateDialog.returnValue !== 'switch') return;
            picker.set(supported);
            void analyze();
        },
        { once: true },
    );
}

// Dev-only handle for scripted capture (scripts/promo); the whole block is dropped from production builds.
if (import.meta.env.DEV) {
    void import('./devHook').then(({ installDevHook }) =>
        installDevHook({
            map,
            async load(search: string) {
                writeControls(decodeState(search).state);
                syncAllRanges();
                await analyze();
                await enrichPromise;
            },
            input: () => cinematicInput,
            summits: () => peaks.filter((p) => p.outsideBy === 0).length,
        }),
    );
}

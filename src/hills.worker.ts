import { computeProminence } from './prominence';
import { despike } from './dem';
import { TILE_SIZE, lonLatToPixel, metersPerPixel, pixelToLonLat, tileRange } from './mercator';
import { MAX_BORDER_DISTANCE_M, type AnalysisResult, type HillPeak, type WorkerMessage, type WorkerRequest } from './types';

const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const CONCURRENCY = 8;

const post = (msg: WorkerMessage) => self.postMessage(msg);

async function fetchTile(z: number, x: number, y: number): Promise<Uint8ClampedArray> {
    const res = await fetch(`${TERRARIUM_URL}/${z}/${x}/${y}.png`);
    if (!res.ok) throw new Error(`DEM tile ${z}/${x}/${y} failed: HTTP ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob(), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
    });
    const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
}

async function analyze({ bbox, zoom, polygons }: WorkerRequest): Promise<AnalysisResult> {
    const { x0, y0, nx, ny } = tileRange(bbox, zoom);
    const width = nx * TILE_SIZE;
    const height = ny * TILE_SIZE;
    const elev = new Float32Array(width * height);

    const jobs: [number, number][] = [];
    for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) jobs.push([tx, ty]);
    let done = 0;
    const worker = async () => {
        for (let job = jobs.pop(); job; job = jobs.pop()) {
            const [tx, ty] = job;
            const rgba = await fetchTile(zoom, x0 + tx, y0 + ty);
            for (let py = 0; py < TILE_SIZE; py++) {
                const row = (ty * TILE_SIZE + py) * width + tx * TILE_SIZE;
                for (let px = 0; px < TILE_SIZE; px++) {
                    const o = (py * TILE_SIZE + px) * 4;
                    elev[row + px] = rgba[o] * 256 + rgba[o + 1] + rgba[o + 2] / 256 - 32768;
                }
            }
            done++;
            post({ type: 'progress', message: `Downloading elevation tiles ${done}/${nx * ny}`, fraction: (0.7 * done) / (nx * ny) });
        }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    post({ type: 'progress', message: 'Rasterizing country boundary', fraction: 0.72 });
    const maskCanvas = new OffscreenCanvas(width, height);
    const mctx = maskCanvas.getContext('2d', { willReadFrequently: true })!;
    mctx.fillStyle = '#fff';
    mctx.beginPath();
    for (const polygon of polygons) {
        for (const ring of polygon) {
            ring.forEach(([lon, lat], i) => {
                const [px, py] = lonLatToPixel(lon, lat, zoom);
                const x = px - x0 * TILE_SIZE;
                const y = py - y0 * TILE_SIZE;
                if (i === 0) mctx.moveTo(x, y);
                else mctx.lineTo(x, y);
            });
            mctx.closePath();
        }
    }
    mctx.fill('evenodd');
    const mask = mctx.getImageData(0, 0, width, height).data;

    post({ type: 'progress', message: 'Removing DEM spikes', fraction: 0.74 });
    const despiked = despike(elev, width, height);

    post({ type: 'progress', message: `Computing prominence for ${(width * height / 1e6).toFixed(1)}M cells`, fraction: 0.75 });
    const gridPeaks = computeProminence(elev, width, height, 1);

    const peaks: HillPeak[] = [];
    const inside = (col: number, row: number) => mask[(row * width + col) * 4 + 3] >= 128;
    let lowestIndex = -1;
    for (let i = 0; i < width * height; i++) {
        if (mask[i * 4 + 3] >= 128 && (lowestIndex < 0 || elev[i] < elev[lowestIndex])) lowestIndex = i;
    }
    const cellLonLat = (index: number) => {
        const col = index % width;
        const row = (index - col) / width;
        return pixelToLonLat(x0 * TILE_SIZE + col + 0.5, y0 * TILE_SIZE + row + 0.5, zoom);
    };
    for (const p of gridPeaks) {
        const unbounded = p.saddleIndex === -1;
        // Without higher ground in the grid, measure from the country's lowest point (refined later from reference facts).
        if (unbounded && lowestIndex >= 0) p.prominence = p.elevation - elev[lowestIndex];
        const col = p.index % width;
        const row = (p.index - col) / width;
        const [lon, lat] = cellLonLat(p.index);
        let outsideBy = 0;
        if (!inside(col, row)) {
            // Distance to the nearest in-country cell, so shared border summits can be included.
            const mpp = metersPerPixel(lat, zoom);
            const r = Math.ceil(MAX_BORDER_DISTANCE_M / mpp);
            let best = Infinity;
            for (let dy = -r; dy <= r; dy++) {
                const y = row + dy;
                if (y < 0 || y >= height) continue;
                for (let dx = -r; dx <= r; dx++) {
                    const x = col + dx;
                    if (x < 0 || x >= width) continue;
                    const d2 = dx * dx + dy * dy;
                    if (d2 < best && inside(x, y)) best = d2;
                }
            }
            outsideBy = Math.sqrt(best) * mpp;
            if (outsideBy > MAX_BORDER_DISTANCE_M) continue;
        }
        peaks.push({
            lon,
            lat,
            elevation: p.elevation,
            prominence: p.prominence,
            saddleElevation: p.elevation - p.prominence,
            outsideBy,
            ...(unbounded ? { unbounded } : {}),
        });
    }
    peaks.sort((a, b) => b.prominence - a.prominence);
    let lowest: AnalysisResult['lowest'] = null;
    if (lowestIndex >= 0) {
        const [lon, lat] = cellLonLat(lowestIndex);
        lowest = { lon, lat, elevation: elev[lowestIndex] };
    }
    return { peaks, zoom, width, height, tiles: nx * ny, despiked, lowest };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
    try {
        post({ type: 'result', result: await analyze(event.data) });
    } catch (err) {
        post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    }
};

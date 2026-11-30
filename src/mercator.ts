import type { BBox } from './types';

export const TILE_SIZE = 256;
export const MAX_DEM_ZOOM = 13;

const worldSize = (z: number) => TILE_SIZE * 2 ** z;

export function lonLatToPixel(lon: number, lat: number, z: number): [number, number] {
    const ws = worldSize(z);
    const phi = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
    const x = ((lon + 180) / 360) * ws;
    const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * ws;
    return [x, y];
}

export function pixelToLonLat(px: number, py: number, z: number): [number, number] {
    const ws = worldSize(z);
    const lon = (px / ws) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / ws))) * 180) / Math.PI;
    return [lon, lat];
}

export function tileRange(bbox: BBox, z: number) {
    const [w, s, e, n] = bbox;
    const [x0p, y0p] = lonLatToPixel(w, n, z);
    const [x1p, y1p] = lonLatToPixel(e, s, z);
    const max = 2 ** z - 1;
    const x0 = Math.max(0, Math.floor(x0p / TILE_SIZE));
    const y0 = Math.max(0, Math.floor(y0p / TILE_SIZE));
    const x1 = Math.min(max, Math.floor(x1p / TILE_SIZE));
    const y1 = Math.min(max, Math.floor(y1p / TILE_SIZE));
    return { x0, y0, x1, y1, nx: x1 - x0 + 1, ny: y1 - y0 + 1 };
}

/** Highest zoom whose DEM grid fits within the cell budget. */
export function chooseZoom(bbox: BBox, maxCells: number): number {
    for (let z = MAX_DEM_ZOOM; z > 4; z--) {
        const { nx, ny } = tileRange(bbox, z);
        if (nx * ny * TILE_SIZE * TILE_SIZE <= maxCells) return z;
    }
    return 4;
}

export function metersPerPixel(lat: number, z: number): number {
    return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

export type BBox = [west: number, south: number, east: number, north: number];

/** Furthest a summit may sit outside the border and still be offered as a border summit. */
export const MAX_BORDER_DISTANCE_M = 3000;

/** GeoJSON MultiPolygon coordinates: polygons -> rings -> [lon, lat]. */
export type Polygons = number[][][][];

export interface HillPeak {
    lon: number;
    lat: number;
    elevation: number;
    prominence: number;
    saddleElevation: number;
    /** Metres from the summit to the country (0 when inside). */
    outsideBy: number;
    /** Highest summit in the analysed grid: its true key col lies beyond the data. */
    unbounded?: boolean;
    name?: string;
}

export interface WorkerRequest {
    bbox: BBox;
    zoom: number;
    polygons: Polygons;
}

export interface AnalysisResult {
    peaks: HillPeak[];
    zoom: number;
    width: number;
    height: number;
    tiles: number;
    /** DEM cells corrected by spike removal. */
    despiked: number;
    lowest: { lon: number; lat: number; elevation: number } | null;
}

export type WorkerMessage =
    | { type: 'progress'; message: string; fraction: number }
    | { type: 'result'; result: AnalysisResult }
    | { type: 'error'; message: string };

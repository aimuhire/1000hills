import { COUNTRIES } from './countries';
import { MAX_BORDER_DISTANCE_M } from './types';

export type Resolution = 'fast' | 'detailed' | 'max';

export interface ShareState {
    country: string;
    resolution: Resolution;
    mode: 'target' | 'threshold';
    rankBy: 'prominence' | 'elevation';
    count: number;
    minProminence: number;
    maxProminence: number | null;
    minElevation: number | null;
    border: boolean;
    borderTolerance: number;
}

export const DEFAULT_STATE: ShareState = {
    country: 'RWA',
    resolution: 'detailed',
    mode: 'target',
    rankBy: 'prominence',
    count: 1000,
    minProminence: 50,
    maxProminence: null,
    minElevation: null,
    border: true,
    borderTolerance: 1000,
};

const RESOLUTIONS: Resolution[] = ['fast', 'detailed', 'max'];
const MAX_COUNT = 1_000_000;

const round = (n: number) => String(Math.round(n * 10) / 10);

/** URL parameters for a state; only values that differ from the defaults are written. */
export function encodeState(state: ShareState, play: boolean): URLSearchParams {
    const p = new URLSearchParams();
    p.set('c', state.country);
    if (state.resolution !== DEFAULT_STATE.resolution) p.set('r', state.resolution);
    if (state.mode === 'target') p.set('n', String(state.count));
    // Height ranking uses min prominence as its summit floor, so it is shared in both modes.
    if (state.mode === 'threshold' || state.rankBy === 'elevation') p.set('p', round(state.minProminence));
    if (state.rankBy === 'elevation') p.set('rank', 'height');
    if (state.maxProminence !== null) p.set('maxp', round(state.maxProminence));
    if (state.minElevation !== null) p.set('mine', round(state.minElevation));
    if (!state.border) p.set('border', '0');
    else if (state.borderTolerance !== DEFAULT_STATE.borderTolerance) p.set('bt', String(state.borderTolerance));
    if (play) p.set('play', '1');
    return p;
}

const finite = (value: string | null, min: number, max: number): number | null => {
    if (value === null || value.trim() === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Parses untrusted URL parameters, falling back to defaults for anything invalid. */
export function decodeState(search: string): { state: ShareState; play: boolean } {
    const p = new URLSearchParams(search);
    const state = { ...DEFAULT_STATE };
    const country = p.get('c')?.toUpperCase();
    if (country && COUNTRIES.some(([iso3]) => iso3 === country)) state.country = country;
    const resolution = p.get('r') as Resolution | null;
    if (resolution && RESOLUTIONS.includes(resolution)) state.resolution = resolution;
    const count = finite(p.get('n'), 1, MAX_COUNT);
    const minProminence = finite(p.get('p'), 1, 1000);
    if (minProminence !== null) state.minProminence = minProminence;
    if (minProminence !== null && count === null) {
        state.mode = 'threshold';
    } else if (count !== null) {
        state.count = Math.floor(count);
    }
    state.rankBy = p.get('rank') === 'height' ? 'elevation' : 'prominence';
    state.maxProminence = finite(p.get('maxp'), 0, 10_000);
    state.minElevation = finite(p.get('mine'), -500, 9000);
    state.border = p.get('border') !== '0';
    state.borderTolerance = finite(p.get('bt'), 0, MAX_BORDER_DISTANCE_M) ?? DEFAULT_STATE.borderTolerance;
    return { state, play: p.get('play') === '1' };
}

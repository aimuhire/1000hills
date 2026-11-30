import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, decodeState, encodeState } from './share';

describe('share state', () => {
    it('round-trips a state through the URL', () => {
        const state = { ...DEFAULT_STATE, country: 'CHE', resolution: 'max' as const, count: 250, maxProminence: 600, border: false };
        const decoded = decodeState(`?${encodeState(state, true)}`);
        expect(decoded.play).toBe(true);
        expect(decoded.state).toEqual(state);
    });

    it('round-trips threshold mode', () => {
        const state = { ...DEFAULT_STATE, mode: 'threshold' as const, minProminence: 120 };
        expect(decodeState(`?${encodeState(state, false)}`)).toEqual({ state, play: false });
    });

    it('round-trips height ranking with its prominence floor', () => {
        const state = { ...DEFAULT_STATE, rankBy: 'elevation' as const, count: 5, minProminence: 80 };
        expect(decodeState(`?${encodeState(state, false)}`)).toEqual({ state, play: false });
    });

    it('ignores invalid or hostile values', () => {
        const { state, play } = decodeState('?c=<script>&r=huge&n=-5e99&bt=99999&maxp=abc&play=yes');
        expect(state.country).toBe('RWA');
        expect(state.resolution).toBe('detailed');
        expect(state.count).toBe(1);
        expect(state.borderTolerance).toBe(3000);
        expect(state.maxProminence).toBeNull();
        expect(play).toBe(false);
    });
});

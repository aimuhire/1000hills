import { describe, expect, it } from 'vitest';
import { computeProminence } from './prominence';

describe('computeProminence', () => {
    it('assigns prominence relative to the key col', () => {
        // 1-row ridge: peak 100, col 50, peak 80, valley 10
        const elev = new Float32Array([0, 100, 50, 80, 10]);
        const peaks = computeProminence(elev, 5, 1, 1);
        const byIndex = new Map(peaks.map((p) => [p.index, p]));
        expect(byIndex.get(3)?.prominence).toBe(30);
        expect(byIndex.get(3)?.saddleIndex).toBe(2);
        expect(byIndex.get(1)?.prominence).toBe(100);
        expect(peaks).toHaveLength(2);
    });

    it('ignores summits below the minimum prominence', () => {
        const elev = new Float32Array([
            0, 0, 0, 0, 0,
            0, 20, 19.5, 20.2, 0,
            0, 0, 0, 0, 0,
        ]);
        const peaks = computeProminence(elev, 5, 3, 1);
        expect(peaks.map((p) => p.index)).toEqual([8]);
    });
});

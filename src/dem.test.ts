import { describe, expect, it } from 'vitest';
import { despike } from './dem';

describe('despike', () => {
    it('removes a lake-shore spike cluster but keeps a real summit', () => {
        // Values sampled from Terrarium tiles: a false 3,455 m spike on Lake Burera.
        const lake = new Float32Array([
            1860, 1860, 1860, 2041, 1833, 1867, 1859,
            1860, 1860, 1860, 1850, 1502, 1877, 1860,
            1860, 1860, 1860, 2735, 2295, 1841, 1860,
            1860, 1860, 1860, 3455, 3122, 1811, 1860,
            1860, 1860, 1860, -38, 516, 1937, 1860,
            1861, 1860, 1860, 1860, 1860, 2083, 1860,
            1862, 1860, 1860, 1860, 1860, 1860, 1860,
        ]);
        despike(lake, 7, 7);
        expect(Math.max(...lake)).toBeLessThan(2100);
        expect(Math.min(...lake)).toBeGreaterThan(1800);

        // Mount Karisimbi summit neighbourhood: must stay untouched.
        const karisimbi = new Float32Array([
            4295, 4382, 4421, 4403, 4335,
            4318, 4419, 4469, 4450, 4373,
            4300, 4403, 4462, 4451, 4377,
            4249, 4338, 4394, 4397, 4344,
            4189, 4266, 4318, 4330, 4297,
        ]);
        const before = karisimbi.slice();
        expect(despike(karisimbi, 5, 5)).toBe(0);
        expect(karisimbi).toEqual(before);
    });
});

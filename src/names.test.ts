import { describe, expect, it } from 'vitest';
import { assignNames, type NamedPlace } from './names';
import type { HillPeak } from './types';

const peak = (lon: number, lat: number, elevation: number, prominence: number): HillPeak => ({
    lon,
    lat,
    elevation,
    prominence,
    saddleElevation: elevation - prominence,
    outsideBy: 0,
});

describe('assignNames', () => {
    it('rejects a misplaced gazetteer point whose elevation does not match', () => {
        const karisimbi = peak(29.4495, -1.5056, 4469, 3500);
        const bisoke = peak(29.4853, -1.4581, 3698, 700);
        const smallHill = peak(29.452, -1.507, 4380, 15);
        const places: NamedPlace[] = [
            // Wikidata places Bisoke's coordinate on Karisimbi.
            { lon: 29.4483, lat: -1.5111, name: 'Mount Bisoke', source: 'wikidata', elevation: 3711 },
            { lon: 29.45, lat: -1.5, name: 'Mount Karisimbi', source: 'wikidata', elevation: 4507 },
        ];
        assignNames([karisimbi, bisoke, smallHill], places);
        expect(karisimbi.name).toBe('Mount Karisimbi');
        expect(bisoke.name).toBeUndefined();
        expect(smallHill.name).toBeUndefined();

        assignNames([karisimbi, bisoke, smallHill], [
            ...places,
            { lon: 29.4853, lat: -1.4581, name: 'Mount Bisoke', source: 'osm', elevation: 3711 },
        ]);
        expect(bisoke.name).toBe('Mount Bisoke');
    });
});

import { describe, expect, it } from 'vitest';
import { parseClaimedCount } from './facts';

describe('parseClaimedCount', () => {
    it('reads numbers from nicknames', () => {
        expect(parseClaimedCount('The Land of a Thousand Hills')).toBe(1000);
        expect(parseClaimedCount('City of Seven Hills')).toBe(7);
        expect(parseClaimedCount('Land of 10,000 Lakes')).toBe(10000);
        expect(parseClaimedCount('Two Hundred Islands')).toBe(200);
        expect(parseClaimedCount('The Pearl of Africa')).toBeNull();
    });
});

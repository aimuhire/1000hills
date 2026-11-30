import { describe, expect, it } from 'vitest';
import { buildStoryboard, type StoryInput } from './storyboard';
import type { HillPeak } from './types';

const hill = (prominence: number, elevation = 1500): HillPeak => ({
    lon: 30,
    lat: -2,
    elevation,
    prominence,
    saddleElevation: elevation - prominence,
    outsideBy: 0,
});

const input = (count: number, extra: Partial<StoryInput> = {}): StoryInput => {
    const hills = Array.from({ length: count }, (_, i) => hill(1000 - i));
    return { country: 'Testland', hills, mentions: [], threshold: hills.at(-1)?.prominence ?? 0, rankBy: 'prominence', requested: count, nickname: null, claimedCount: null, ...extra };
};

const visits = (scenes: ReturnType<typeof buildStoryboard>) => scenes.filter((s) => s.kind === 'visit');

describe('buildStoryboard', () => {
    it('returns nothing when there are no hills', () => {
        expect(buildStoryboard(input(0))).toEqual([]);
    });

    it('visits a single hill once', () => {
        const scenes = buildStoryboard(input(1));
        expect(visits(scenes)).toHaveLength(1);
        expect(scenes.some((s) => s.kind === 'title' && s.heading === 'The only one')).toBe(true);
    });

    it('never visits the same hill twice and ranks mentions after the hills', () => {
        const base = input(50);
        const mentions = [hill(950), hill(949)];
        const scenes = buildStoryboard({ ...base, mentions });
        const seen = visits(scenes).map((s) => (s.kind === 'visit' ? s.hill : null));
        expect(new Set(seen).size).toBe(seen.length);
        const mentionRanks = visits(scenes).filter((s) => s.kind === 'visit' && s.focus === 'mention').map((s) => (s.kind === 'visit' ? s.rank : 0));
        expect(mentionRanks).toEqual([51, 52]);
    });

    it('explains a request larger than what was found', () => {
        const scenes = buildStoryboard(input(12, { requested: 5000 }));
        const shortfall = scenes.find((s) => s.kind === 'title' && s.heading === 'Not enough summits');
        expect(shortfall && shortfall.kind === 'title' && shortfall.sub).toContain('5,000');
    });

    it('uses the nickname claim', () => {
        const scenes = buildStoryboard(input(1000, { nickname: 'The Land of a Thousand Hills', claimedCount: 1000 }));
        expect(scenes[0]).toMatchObject({ kind: 'overview', sub: '“The Land of a Thousand Hills”' });
    });

    it('visits the tallest summit when it is not among the most prominent', () => {
        const base = input(20);
        base.hills[15] = hill(985 - 15, 4000);
        const scenes = buildStoryboard(base);
        expect(visits(scenes).some((s) => s.kind === 'visit' && s.hill === base.hills[15])).toBe(true);
    });

    it('tells a height-ranked story', () => {
        const hills = Array.from({ length: 10 }, (_, i) => hill(100 + i, 4000 - i * 100));
        const mentions = [hill(500, 3050)];
        const scenes = buildStoryboard({ ...input(10), hills, mentions, rankBy: 'elevation', threshold: 50 });
        expect(scenes.some((s) => s.kind === 'title' && s.heading === 'The tallest')).toBe(true);
        const mention = visits(scenes).find((s) => s.kind === 'visit' && s.focus === 'mention');
        expect(mention && mention.kind === 'visit' && mention.detail).toContain('Missed the cut by 50 m of height');
        // The most prominent (last by height here) is visited as the other measure's champion.
        expect(visits(scenes).some((s) => s.kind === 'visit' && s.hill === hills[9])).toBe(true);
    });
});

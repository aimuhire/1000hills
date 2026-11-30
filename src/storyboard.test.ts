import { describe, expect, it } from 'vitest';
import { buildStoryboard, readingTime, type StoryInput } from './storyboard';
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

    it('explains in plain words how the cutoff follows from the requested count', () => {
        const base = input(1000);
        const text = buildStoryboard({ ...base, threshold: 73, filters: { maxProminence: null, minElevation: null, borderTolerance: 1000 } })
            .map((s) => (s.kind === 'title' || s.kind === 'overview' ? `${s.heading} ${s.sub}` : ''))
            .join(' | ');
        expect(text).toContain('What makes a hill?');
        expect(text).toContain('Finding the 1,000th hill');
        expect(text).toContain('It rises 73 m above its surroundings');
        expect(text).toContain('So 73 m is the bar');
        expect(text).toContain('Peaks shared with neighbouring countries count too');
    });

    it('says which elevation detail level the bar was measured at', () => {
        const scenes = buildStoryboard({ ...input(1000), threshold: 81, detail: { label: 'Max detail', metres: 76 } });
        const text = scenes.map((s) => (s.kind === 'title' ? `${s.heading} ${s.sub}` : '')).join(' | ');
        expect(text).toContain('Measured on a 76 m elevation grid (the “Max detail” setting)');
        expect(text).toContain('Here it was 81 m on the “Max detail” setting.');
    });

    it('uses correct ordinals and gives every slide enough time to read', () => {
        const ordinalOf = (count: number) => {
            const scene = buildStoryboard(input(count)).find((s) => s.kind === 'title' && s.heading.startsWith('Finding the'));
            return scene?.kind === 'title' ? scene.heading : undefined;
        };
        expect(ordinalOf(1)).toBe('Finding the 1st hill');
        expect(ordinalOf(2)).toBe('Finding the 2nd hill');
        expect(ordinalOf(3)).toBe('Finding the 3rd hill');
        expect(ordinalOf(11)).toBe('Finding the 11th hill');
        expect(ordinalOf(22)).toBe('Finding the 22nd hill');
        expect(ordinalOf(113)).toBe('Finding the 113th hill');

        for (const scene of buildStoryboard(input(1000))) {
            if (scene.kind !== 'title' && scene.kind !== 'overview') continue;
            expect(scene.hold).toBeGreaterThanOrEqual(readingTime(`${scene.heading} ${scene.sub}`));
        }
    });

    it('describes a user-chosen bar in threshold mode', () => {
        const text = buildStoryboard({ ...input(40), requested: null, threshold: 120 })
            .map((s) => (s.kind === 'title' ? `${s.heading} ${s.sub}` : ''))
            .join(' | ');
        expect(text).toContain('Any summit that stands out by at least 120 m is a hill');
        expect(text).not.toContain('Finding the');
    });

    it('closes on the line question, credits and an end screen', () => {
        const titles = (scenes: ReturnType<typeof buildStoryboard>) =>
            scenes.map((s) => (s.kind === 'title' ? `${s.heading} ${s.sub}` : '')).join(' | ');
        const nick = { nickname: 'The Land of a Thousand Hills', claimedCount: 1000 };
        const match = buildStoryboard({ ...input(1000, nick), threshold: 73 });
        expect(titles(match)).not.toContain('give or take');
        expect(titles(match)).toContain('Where would you draw the line? Here it was 73 m.');
        expect(match.at(-2)?.kind).toBe('credits');
        expect(match.at(-1)).toMatchObject({ kind: 'end', heading: '1,000 hills of Testland' });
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

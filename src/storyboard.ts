import type { HillPeak } from './types';

export type FocusKind = 'hill' | 'mention' | 'last';

export type RankBy = 'prominence' | 'elevation';

export interface StoryInput {
    country: string;
    /** Hills that meet the definition, in rank order. */
    hills: HillPeak[];
    /** The next-ranked summits that just missed the cutoff. */
    mentions: HillPeak[];
    /** Prominence a summit needs: the cutoff when ranking by prominence, the floor when ranking by height. */
    threshold: number;
    rankBy: RankBy;
    /** Count the user asked for (top-N mode), or null in threshold mode. */
    requested: number | null;
    nickname: string | null;
    claimedCount: number | null;
}

export type Scene =
    | { kind: 'overview'; heading: string; sub: string; hold: number }
    | { kind: 'title'; heading: string; sub: string; hold: number }
    | { kind: 'reveal'; count: number; duration: number }
    | { kind: 'visit'; hill: HillPeak; rank: number; detail: string; focus: FocusKind; hold: number };

const fmt = (n: number, digits = 0) =>
    n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const plural = (n: number, word: string) => `${fmt(n)} ${n === 1 ? word : `${word}s`}`;
const describe = (p: HillPeak) =>
    `Summit ${fmt(p.elevation)} m · prominence ${fmt(p.prominence, 1)} m` + (p.outsideBy > 0 ? ' · shared border summit' : '');

/** Builds the cinematic scene list from the analysis results; nothing here is country-specific. */
export function buildStoryboard(input: StoryInput): Scene[] {
    const { country, hills, mentions, threshold, rankBy, requested, nickname, claimedCount } = input;
    const byHeight = rankBy === 'elevation';
    const n = hills.length;
    if (!n) return [];
    const scenes: Scene[] = [];
    const visited = new Set<HillPeak>();
    const title = (heading: string, sub: string, hold = 5000) => scenes.push({ kind: 'title', heading, sub, hold });
    const visit = (hill: HillPeak, detail: string, focus: FocusKind = 'hill', hold = 6000) => {
        if (visited.has(hill)) return;
        visited.add(hill);
        const index = hills.indexOf(hill);
        const rank = index >= 0 ? index + 1 : n + mentions.indexOf(hill) + 1;
        scenes.push({ kind: 'visit', hill, rank, detail, focus, hold });
    };

    // Opening.
    scenes.push({
        kind: 'overview',
        heading: country,
        sub: nickname ? `“${nickname}”` : `How many hills does ${country} really have?`,
        hold: 6000,
    });
    if (claimedCount !== null) {
        title('', claimedCount === n ? `The claim: ${fmt(claimedCount)}. Let’s see what it takes.` : `The claim: ${fmt(claimedCount)}. Tonight we count ${fmt(n)}.`);
    }
    if (requested !== null && requested > n) {
        title('Not enough summits', `You asked for ${fmt(requested)}. Only ${fmt(n)} summits qualify at this resolution, so every one of them counts.`, 6500);
    }
    const exact = requested !== null && requested <= n;
    title(
        'The rule',
        byHeight
            ? exact
                ? `The ${plural(n, 'highest summit')}, counting only peaks that rise at least ${fmt(threshold, 1)} m above their key col.`
                : `Every summit rising at least ${fmt(threshold, 1)} m above its key col, ranked by height.`
            : exact
                ? `To keep exactly ${plural(n, 'hill')}, a hill must rise at least ${fmt(threshold, 1)} m above its key col.`
                : `A hill is any summit rising at least ${fmt(threshold, 1)} m above its key col.`,
        7000,
    );

    // The count.
    scenes.push({ kind: 'reveal', count: n, duration: Math.min(10_000, Math.max(3000, 2500 + 2500 * Math.log10(n + 1))) });
    title(plural(n, 'hill'), '', 3000);

    // The giants (or all of them, when there are only a few).
    const giants = n <= 5 ? n : 3;
    title(
        n === 1 ? 'The only one' : n <= 5 ? `All ${n}` : byHeight ? 'The tallest' : 'The giants',
        n <= 5 ? '' : byHeight ? 'The highest summits' : 'The most prominent summits',
        2800,
    );
    for (let i = 0; i < giants; i++) visit(hills[i], describe(hills[i]));

    // Also visit the champion of the other measure when it isn't already shown.
    const champion = hills.reduce((a, b) => (byHeight ? b.prominence > a.prominence : b.elevation > a.elevation) ? b : a);
    if (!visited.has(champion)) {
        title(
            byHeight ? 'The most prominent summit' : 'The highest summit',
            byHeight ? 'Not the tallest, but the one that stands out most' : 'Not the most prominent, but the tallest',
            2800,
        );
        visit(champion, describe(champion));
    }

    if (n >= 10) {
        const middle = hills[Math.floor(n / 2)];
        if (!visited.has(middle)) {
            title('Somewhere in the middle', '', 2200);
            visit(middle, describe(middle));
        }
    }

    // So close.
    const last = hills[n - 1];
    const shown = mentions.slice(0, 3);
    if (shown.length) {
        title(shown.length === 1 ? 'An honorable mention' : 'Honorable mentions', 'So close. Just short of the cut.', 3200);
        for (const m of shown) {
            const missedBy = byHeight ? last.elevation - m.elevation : threshold - m.prominence;
            const verdict =
                missedBy < 0.05
                    ? 'Tied with the cutoff, but ranked just below it'
                    : `Missed the cut by ${fmt(missedBy, byHeight ? 0 : 1)} m${byHeight ? ' of height' : ''}`;
            visit(m, `${verdict} · ${describe(m)}`, 'mention');
        }
    }

    // The last one in.
    if (!visited.has(last)) {
        title('And the last to make the cut…', '', 3200);
        visit(
            last,
            byHeight
                ? `The lowest of the ${plural(n, 'summit')} · ${fmt(last.elevation)} m · prominence ${fmt(last.prominence, 1)} m`
                : `Rises just ${fmt(last.prominence, 1)} m above its key col · summit ${fmt(last.elevation)} m`,
            'last',
            9000,
        );
    }

    // Outro.
    const rule = byHeight
        ? `the ${plural(n, 'highest summit')}, each rising ${fmt(threshold, 1)} m above its surroundings`
        : `a ${fmt(threshold, 1)} m rule`;
    const verdict =
        claimedCount === null
            ? byHeight
                ? `From ${fmt(hills[0].elevation)} m down to ${fmt(last.elevation)} m.`
                : `…if a hill is anything that rises ${fmt(threshold, 1)} m above its surroundings.`
            : claimedCount === n && !byHeight
                ? `${fmt(claimedCount)} hills, if a hill rises ${fmt(threshold, 1)} m above its surroundings.`
                : `The claim was ${fmt(claimedCount)}. With ${rule}, we count ${fmt(n)}.`;
    scenes.push({ kind: 'overview', heading: plural(n, 'hill'), sub: verdict, hold: 8000 });
    title('hills.aimuhire.com', 'A just-for-fun project by aimuhire.com. Not to be taken literally.', 5000);
    title('', 'Elevation: AWS Terrain Tiles (SRTM) · Borders: geoBoundaries · Names & facts: OpenStreetMap, Wikidata · Map: © OpenStreetMap contributors', 4500);
    return scenes;
}

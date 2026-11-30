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
    /** Extra filters, so the cinematic can say exactly what was counted. */
    filters?: {
        maxProminence: number | null;
        minElevation: number | null;
        /** Metres outside the border a shared summit may sit, or null when border summits are excluded. */
        borderTolerance: number | null;
    };
    /** How finely the terrain was sampled; a finer grid finds more small summits and shifts the bar. */
    detail?: { label: string; metres: number };
}

export type Scene =
    | { kind: 'overview'; heading: string; sub: string; hold: number; dim?: boolean }
    | { kind: 'title'; heading: string; sub: string; hold: number; dim?: boolean }
    | { kind: 'reveal'; count: number; duration: number }
    | { kind: 'visit'; hill: HillPeak; rank: number; detail: string; focus: FocusKind; hold: number }
    | { kind: 'credits'; lines: [label: string, value: string][]; signature: string; hold: number }
    | { kind: 'end'; heading: string; sub: string };

const fmt = (n: number, digits = 0) =>
    n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const plural = (n: number, word: string) => `${fmt(n)} ${n === 1 ? word : `${word}s`}`;
const ordinal = (n: number) => {
    const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
    return `${fmt(n)}${suffix}`;
};
/** Time to read a slide comfortably: its fade-in, ~180 words a minute, and a beat to take it in. */
export const readingTime = (text: string) => 1500 + text.split(/\s+/).filter(Boolean).length * 330 + 1200;
const describe = (p: HillPeak) =>
    `Summit ${fmt(p.elevation)} m · stands out ${fmt(p.prominence)} m` + (p.outsideBy > 0 ? ' · shared with a neighbour' : '');

/** Builds the cinematic scene list from the analysis results; nothing here is country-specific. */
export function buildStoryboard(input: StoryInput): Scene[] {
    const { country, hills, mentions, threshold, rankBy, requested, nickname, claimedCount } = input;
    const byHeight = rankBy === 'elevation';
    const n = hills.length;
    if (!n) return [];
    const scenes: Scene[] = [];
    const visited = new Set<HillPeak>();
    const title = (heading: string, sub: string, hold = 0, dim = false) =>
        scenes.push({ kind: 'title', heading, sub, hold: Math.max(hold, readingTime(`${heading} ${sub}`)), dim });
    const visit = (hill: HillPeak, detail: string, focus: FocusKind = 'hill', hold = 6000) => {
        if (visited.has(hill)) return;
        visited.add(hill);
        const index = hills.indexOf(hill);
        const rank = index >= 0 ? index + 1 : n + mentions.indexOf(hill) + 1;
        scenes.push({ kind: 'visit', hill, rank, detail, focus, hold });
    };

    // Opening.
    const openingSub = nickname ? `“${nickname}”` : `How many hills does ${country} really have?`;
    scenes.push({ kind: 'overview', heading: country, sub: openingSub, hold: Math.max(6000, readingTime(`${country} ${openingSub}`)) });
    if (claimedCount !== null) {
        title('', claimedCount === n ? `The claim: ${fmt(claimedCount)}. Let’s see what it takes.` : `The claim: ${fmt(claimedCount)}. Tonight we count ${fmt(n)}.`);
    }
    if (requested !== null && requested > n) {
        title('Not enough summits', `You asked for ${fmt(requested)}. Only ${fmt(n)} summits qualify at this resolution, so every one of them counts.`, 6500);
    }
    const exact = requested !== null && requested <= n;
    const bar = `${fmt(threshold)} m`;

    // What “stands out” means, in plain words.
    title(
        'What makes a hill?',
        'Not its height above the sea, but how much it stands out: how far you would have to walk down from the top before you could climb anything taller. Geographers call this prominence.',
        9000,
    );

    // How the cutoff was chosen, so it doesn’t look arbitrary.
    if (byHeight) {
        title(
            exact ? `The ${plural(n, 'tallest summit')}` : 'Every summit, tallest first',
            `Ranked by height. To avoid counting little bumps on the shoulders of a big mountain, a summit must stand out by at least ${bar} to count as its own.`,
            8000,
        );
    } else if (exact) {
        title(
            `Finding the ${ordinal(n)} hill`,
            `We ranked every summit by how much it stands out, then counted down to the ${ordinal(n)}. It rises ${bar} above its surroundings.`,
        );
        title(
            `So ${bar} is the bar`,
            `Nothing magic about it. It’s just where the ${ordinal(n)} hill happens to sit. More hills means a lower bar; fewer means a higher one.`,
        );
    } else if (requested !== null) {
        title('Every summit counts', `So the line sits at the smallest one we found: ${bar}.`, 6000);
    } else {
        title('The line', `Any summit that stands out by at least ${bar} is a hill. That gives ${plural(n, 'hill')}.`, 7000);
    }

    const fineprint: string[] = [];
    const filters = input.filters;
    if (filters?.maxProminence != null) fineprint.push(`summits standing out more than ${fmt(filters.maxProminence)} m are treated as mountains and left out`);
    if (filters?.minElevation != null) fineprint.push(`only summits higher than ${fmt(filters.minElevation)} m above sea level count`);
    if (filters) {
        fineprint.push(
            filters.borderTolerance === null
                ? 'peaks shared with neighbouring countries are left out'
                : 'peaks shared with neighbouring countries count too',
        );
    }
    // The bar depends on how finely the terrain was sampled, so say which detail level this is.
    const detail = input.detail;
    const detailNote = detail
        ? `Measured on a ${fmt(detail.metres)} m elevation grid (the “${detail.label}” setting). Finer grids reveal more small summits, so the same count can need a different bar.`
        : '';
    if (fineprint.length || detailNote) {
        const sentence = fineprint.join('; ');
        const filtersNote = sentence ? `${sentence[0].toUpperCase()}${sentence.slice(1)}.` : '';
        title('The fine print', [detailNote, filtersNote].filter(Boolean).join(' '), 6500);
    }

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
                ? `The lowest of the ${plural(n, 'summit')} · ${fmt(last.elevation)} m · stands out ${fmt(last.prominence)} m`
                : `Stands out just ${fmt(last.prominence)} m, the smallest of the ${plural(n, 'hill')} · summit ${fmt(last.elevation)} m`,
            'last',
            9000,
        );
    }

    // Outro.
    const verdict = byHeight
        ? `The ${plural(n, 'tallest summit')} that stand out at least ${fmt(threshold)} m: from ${fmt(hills[0].elevation)} m down to ${fmt(last.elevation)} m.`
        : exact
            ? claimedCount === n
                ? `${fmt(n)} hills, if a hill is any summit that stands out at least ${fmt(threshold)} m. That line comes from the number, not the other way round.`
                : `To count ${fmt(n)}, a hill has to stand out at least ${fmt(threshold)} m.`
            : `…if a hill is any summit that stands out at least ${fmt(threshold)} m.`;
    scenes.push({ kind: 'overview', heading: plural(n, 'hill'), sub: verdict, hold: Math.max(8000, readingTime(verdict)), dim: true });

    const atDetail = input.detail ? ` on the “${input.detail.label}” setting` : '';
    title(
        'Where would you draw the line?',
        byHeight
            ? `Here, a summit had to stand out ${bar}${atDetail} to count as its own. Move it, and the hills move with it.`
            : `Here it was ${bar}${atDetail}. Move it, and the hills move with it.`,
        7000,
        true,
    );
    scenes.push({
        kind: 'credits',
        lines: [
            ['Terrain', 'Satellite radar (SRTM) via AWS Terrain Tiles'],
            ['Borders', 'geoBoundaries'],
            ['Names & facts', 'OpenStreetMap · Wikidata'],
            ['Map', '© OpenStreetMap contributors'],
        ],
        signature: 'Made by aimuhire.com',
        hold: 7000,
    });
    scenes.push({ kind: 'end', heading: `${plural(n, 'hill')} of ${country}`, sub: 'Make your own count: change the rule and watch the hills change.' });
    return scenes;
}

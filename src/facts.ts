export interface ReferencePoint {
    name: string;
    elevation: number | null;
    lon: number | null;
    lat: number | null;
}

export interface CountryFacts {
    /** Hill/mountain-themed English nickname, if any. */
    nickname: string | null;
    /** Number embedded in the nickname, e.g. 1000 for "Land of a Thousand Hills". */
    claimedCount: number | null;
    highest: ReferencePoint | null;
    lowest: ReferencePoint | null;
}

const WIKIDATA_URL = 'https://query.wikidata.org/sparql';

const SMALL: Record<string, number> = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
};
const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, million: 1_000_000 };

export function parseClaimedCount(text: string): number | null {
    const digits = /\d[\d,]*/.exec(text);
    if (digits) return Number(digits[0].replace(/,/g, ''));
    const words = text.toLowerCase().split(/[^a-z]+/);
    for (let i = 0; i < words.length; i++) {
        const scale = SCALE[words[i]];
        if (scale) return (SMALL[words[i - 1]] ?? 1) * scale;
    }
    for (const w of words) if (w in SMALL && w !== 'a' && w !== 'an') return SMALL[w];
    return null;
}

const point = (wkt: string | undefined): [number, number] | null => {
    const m = wkt && /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(wkt);
    return m ? [Number(m[1]), Number(m[2])] : null;
};

type Binding = Record<string, { value: string; 'xml:lang'?: string } | undefined>;

function reference(b: Binding, prefix: 'high' | 'low'): ReferencePoint | null {
    const name = b[`${prefix}Label`]?.value;
    if (!name) return null;
    const coord = point(b[`${prefix}Coord`]?.value);
    const elev = b[`${prefix}Elev`]?.value;
    return { name, elevation: elev ? Number(elev) : null, lon: coord?.[0] ?? null, lat: coord?.[1] ?? null };
}

/** Reference facts for a country (by ISO 3166 alpha-3) from Wikidata. */
export async function fetchCountryFacts(iso3: string, signal: AbortSignal): Promise<CountryFacts> {
    const query = `SELECT ?nickname ?highLabel ?highCoord ?highElev ?lowLabel ?lowCoord ?lowElev WHERE {
  ?country wdt:P298 "${iso3}".
  OPTIONAL { ?country wdt:P1449 ?nickname. FILTER(LANG(?nickname) = "en") }
  OPTIONAL { ?country wdt:P610 ?high. OPTIONAL { ?high wdt:P625 ?highCoord } OPTIONAL { ?high wdt:P2044 ?highElev } }
  OPTIONAL { ?country wdt:P1589 ?low. OPTIONAL { ?low wdt:P625 ?lowCoord } OPTIONAL { ?low wdt:P2044 ?lowElev } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
} LIMIT 10`;
    const res = await fetch(`${WIKIDATA_URL}?${new URLSearchParams({ query, format: 'json' })}`, {
        headers: { Accept: 'application/sparql-results+json' },
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
    const rows = ((await res.json()) as { results: { bindings: Binding[] } }).results.bindings;
    const first = rows[0] ?? {};
    // Only hill/mountain nicknames matter here; “Pearl of Africa” or “10,000 Lakes” are not hill claims.
    const nickname = rows.map((r) => r.nickname?.value).find((n) => n && /hill|mountain|peak|summit|volcano/i.test(n)) ?? null;
    return {
        nickname,
        claimedCount: nickname ? parseClaimedCount(nickname) : null,
        highest: reference(first, 'high'),
        lowest: reference(first, 'low'),
    };
}

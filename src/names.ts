import type { ReferencePoint } from './facts';
import type { BBox, HillPeak } from './types';

export interface NamedPlace {
    lon: number;
    lat: number;
    name: string;
    source: 'reference' | 'osm' | 'wikidata';
    elevation: number | null;
}

// The main Overpass instance is often overloaded (502/504); fall back to a CORS-enabled mirror.
const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const WIKIDATA_URL = 'https://query.wikidata.org/sparql';
// Wikidata classes: mountain, hill, volcano (and their subclasses).
const WIKIDATA_TYPES = 'wd:Q8502 wd:Q54050 wd:Q8072';
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;

// OSM summit nodes are precise; Wikidata/reference coordinates are often rounded to ~0.01°.
const RADIUS_KM: Record<NamedPlace['source'], number> = { reference: 3, osm: 1, wikidata: 2 };
const PRIORITY: Record<NamedPlace['source'], number> = { reference: 0, osm: 1, wikidata: 2 };

const parseElevation = (value: string | undefined) => {
    const n = value ? Number.parseFloat(value.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : null;
};

async function fromOverpass([w, s, e, n]: BBox, signal: AbortSignal): Promise<NamedPlace[]> {
    const query = `[out:json][timeout:25];node["natural"~"^(peak|hill|volcano)$"]["name"](${s},${w},${n},${e});out;`;
    let lastError: unknown = null;
    for (const url of OVERPASS_URLS) {
        try {
            const res = await fetch(url, {
                method: 'POST',
                body: new URLSearchParams({ data: query }),
                signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
            });
            if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
            const json = (await res.json()) as { elements: { lon: number; lat: number; tags: Record<string, string> }[] };
            return json.elements.map((el) => ({
                lon: el.lon,
                lat: el.lat,
                name: el.tags['name:en'] ?? el.tags.name,
                source: 'osm' as const,
                elevation: parseElevation(el.tags.ele),
            }));
        } catch (err) {
            if (signal.aborted) throw err;
            lastError = err;
        }
    }
    throw lastError;
}

/** Overpass is flaky, so keep the last good response per area (browser only). */
async function fromOverpassCached(bbox: BBox, signal: AbortSignal): Promise<NamedPlace[]> {
    const storage = typeof localStorage === 'undefined' ? null : localStorage;
    const key = `1000hills:osm-peaks:${bbox.map((v) => v.toFixed(2)).join(',')}`;
    try {
        const cached = JSON.parse(storage?.getItem(key) ?? 'null') as { at: number; places: NamedPlace[] } | null;
        if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.places;
    } catch {
        storage?.removeItem(key);
    }
    const places = await fromOverpass(bbox, signal);
    try {
        storage?.setItem(key, JSON.stringify({ at: Date.now(), places }));
    } catch {
        // Storage full or disabled; the live result is still usable.
    }
    return places;
}

async function fromWikidata([w, s, e, n]: BBox, signal: AbortSignal): Promise<NamedPlace[]> {
    const query = `SELECT ?item ?itemLabel ?coord ?ele WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord.
    bd:serviceParam wikibase:cornerSouthWest "Point(${w} ${s})"^^geo:wktLiteral;
                    wikibase:cornerNorthEast "Point(${e} ${n})"^^geo:wktLiteral.
  }
  ?item wdt:P31/wdt:P279* ?type. VALUES ?type { ${WIKIDATA_TYPES} }
  OPTIONAL { ?item wdt:P2044 ?ele. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,rw,mul". }
}`;
    const res = await fetch(`${WIKIDATA_URL}?${new URLSearchParams({ query, format: 'json' })}`, {
        headers: { Accept: 'application/sparql-results+json' },
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
    const json = (await res.json()) as {
        results: {
            bindings: { item: { value: string }; itemLabel?: { value: string }; coord: { value: string }; ele?: { value: string } }[];
        };
    };
    const places: NamedPlace[] = [];
    const seen = new Set<string>();
    for (const b of json.results.bindings) {
        const label = b.itemLabel?.value;
        const match = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
        // Items without a label in any requested language come back as their Q-id.
        if (!label || /^Q\d+$/.test(label) || !match || seen.has(b.item.value)) continue;
        seen.add(b.item.value);
        places.push({
            lon: Number(match[1]),
            lat: Number(match[2]),
            name: label,
            source: 'wikidata',
            elevation: parseElevation(b.ele?.value),
        });
    }
    return places;
}

const normalize = (name: string) =>
    name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(mount|mont|mt\.?|umusozi)\s+/, '').trim();

/** Keeps the first place for each name, so earlier (more reliable) sources win. */
function dedupe(places: NamedPlace[]): NamedPlace[] {
    const known = new Set<string>();
    return places.filter((p) => {
        const key = normalize(p.name);
        if (known.has(key)) return false;
        known.add(key);
        return true;
    });
}

/** Named summits from OpenStreetMap and Wikidata; a failing source is skipped. */
export async function fetchPeakNames(bbox: BBox, signal: AbortSignal): Promise<NamedPlace[]> {
    const [osm, wikidata] = await Promise.allSettled([fromOverpassCached(bbox, signal), fromWikidata(bbox, signal)]);
    return dedupe([
        ...(osm.status === 'fulfilled' ? osm.value : []),
        ...(wikidata.status === 'fulfilled' ? wikidata.value : []),
    ]);
}

/** Puts reference facts (e.g. the country's published highest point) ahead of gazetteer names. */
export function withReferences(places: NamedPlace[], references: ReferencePoint[]): NamedPlace[] {
    const refs = references.flatMap((r) =>
        r.lon !== null && r.lat !== null
            ? [{ lon: r.lon, lat: r.lat, name: r.name, source: 'reference' as const, elevation: r.elevation }]
            : [],
    );
    return dedupe([...refs, ...places]);
}

function distanceKm(aLon: number, aLat: number, bLon: number, bLat: number) {
    const rad = Math.PI / 180;
    const x = (bLon - aLon) * rad * Math.cos(((aLat + bLat) / 2) * rad);
    const y = (bLat - aLat) * rad;
    return Math.hypot(x, y) * 6371;
}

/** How far a DEM summit may differ from a published elevation (DEM cells flatten sharp tops). */
const elevationTolerance = (elevation: number) => Math.max(100, elevation * 0.03);

/**
 * Matches each named place to one detected summit; returns how many summits got a name.
 * Candidates must lie within the source's radius and, when the place has a published
 * elevation, within tolerance of it, which rejects misplaced gazetteer points (e.g. a
 * 3,711 m Bisoke coordinate sitting on 4,507 m Karisimbi). Nearer, better height-matched
 * and more prominent summits score better. A summit claimed by several names keeps the
 * most reliable source, then the best score.
 */
export function assignNames(peaks: HillPeak[], places: NamedPlace[], metersPerPixel = 0): number {
    const claims = new Map<HillPeak, { name: string; rank: number }>();
    for (const place of places) {
        const radius = RADIUS_KM[place.source];
        const tolerance = place.elevation !== null ? elevationTolerance(place.elevation) : 0;
        // Coarse cells average sharp summits down, so a DEM may sit well below the published height.
        const below = tolerance + metersPerPixel;
        const degLat = radius / 111;
        const degLon = degLat / Math.max(0.1, Math.cos((place.lat * Math.PI) / 180));
        let best: HillPeak | null = null;
        let bestScore = Infinity;
        for (const p of peaks) {
            if (Math.abs(p.lat - place.lat) > degLat || Math.abs(p.lon - place.lon) > degLon) continue;
            const km = distanceKm(p.lon, p.lat, place.lon, place.lat);
            if (km > radius) continue;
            let score = km / radius - 0.15 * Math.log10(Math.max(p.prominence, 1));
            if (place.elevation !== null) {
                const diff = place.elevation - p.elevation;
                if (diff < -tolerance || diff > below) continue;
                score += Math.abs(diff) / below;
            }
            if (score < bestScore) {
                best = p;
                bestScore = score;
            }
        }
        if (!best) continue;
        const rank = PRIORITY[place.source] * 10 + bestScore;
        const current = claims.get(best);
        if (!current || rank < current.rank) claims.set(best, { name: place.name, rank });
    }
    for (const p of peaks) p.name = claims.get(p)?.name;
    return claims.size;
}

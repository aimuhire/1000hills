// Regenerates bundled name/fact snapshots: `npm run snapshot -- RWA BDI`.
// Uses the same lookups as the app, so a snapshot equals what a lucky live request would return.
import { mkdir, writeFile } from 'node:fs/promises';
import { fetchCountryFacts } from '../src/facts.ts';
import { fetchPeakNames, withReferences } from '../src/names.ts';

const OUT_DIR = new URL('../src/data/snapshots/', import.meta.url);

// Wikidata's query service rejects anonymous clients, so identify ourselves.
const baseFetch = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('User-Agent', 'hills.aimuhire.com snapshot script (https://hills.aimuhire.com)');
    return baseFetch(input, { ...init, headers });
};

async function countryBBox(iso: string): Promise<[number, number, number, number]> {
    const meta = await (await fetch(`https://www.geoboundaries.org/api/current/gbOpen/${iso}/ADM0/`)).json();
    const fc = await (await fetch(meta.simplifiedGeometryGeoJSON ?? meta.gjDownloadURL)).json();
    const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of fc.features) {
        const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const poly of polygons)
            for (const [lon, lat] of poly[0]) {
                b[0] = Math.min(b[0], lon);
                b[1] = Math.min(b[1], lat);
                b[2] = Math.max(b[2], lon);
                b[3] = Math.max(b[3], lat);
            }
    }
    return b;
}

const isos = process.argv.slice(2).map((s) => s.toUpperCase());
if (!isos.length || isos.some((iso) => !/^[A-Z]{3}$/.test(iso))) {
    console.error('Usage: npm run snapshot -- <ISO3> [ISO3 ...]');
    process.exit(1);
}

await mkdir(OUT_DIR, { recursive: true });
for (const iso of isos) {
    const signal = new AbortController().signal;
    const bbox = await countryBBox(iso);
    let facts = null;
    let places: Awaited<ReturnType<typeof fetchPeakNames>> = [];
    let osm = 0;
    // The public Overpass servers are often at capacity, so retry before giving up.
    for (let attempt = 1; attempt <= 4 && (!osm || !facts); attempt++) {
        [facts, places] = await Promise.all([fetchCountryFacts(iso, signal).catch(() => null), fetchPeakNames(bbox, signal)]);
        osm = places.filter((p) => p.source === 'osm').length;
        if (!osm || !facts) console.warn(`${iso}: attempt ${attempt} incomplete (osm=${osm}, facts=${!!facts})`);
    }
    // Partial results would quietly bundle worse names than a live lookup; refuse them.
    if (!osm || !facts) throw new Error(`${iso}: incomplete lookup (osm=${osm}, facts=${!!facts}); try again`);
    const snapshot = {
        iso,
        generatedAt: new Date().toISOString(),
        facts,
        places: withReferences(places, facts.highest ? [facts.highest] : []),
    };
    await writeFile(new URL(`${iso}.json`, OUT_DIR), `${JSON.stringify(snapshot)}\n`);
    console.log(`${iso}: ${snapshot.places.length} named places (${osm} OSM), highest ${facts.highest?.name ?? '?'}`);
}

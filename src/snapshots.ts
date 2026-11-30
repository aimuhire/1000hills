import type { CountryFacts } from './facts';
import type { NamedPlace } from './names';

/** Pre-fetched facts and summit names, so popular countries don't depend on slow live lookups. */
export interface Snapshot {
    iso: string;
    generatedAt: string;
    facts: CountryFacts | null;
    places: NamedPlace[];
}

const files = import.meta.glob<Snapshot>('./data/snapshots/*.json', { import: 'default' });

export async function loadSnapshot(iso: string): Promise<Snapshot | null> {
    const load = files[`./data/snapshots/${iso}.json`];
    return load ? load() : null;
}

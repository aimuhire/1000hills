import { describe, expect, it } from 'vitest';
import { searchCountries } from './countries';

const top = (q: string) => searchCountries(q)[0]?.iso3;

describe('searchCountries', () => {
    it('finds countries by code, name, alias and accent-free text', () => {
        expect(top('rwa')).toBe('RWA');
        expect(top('Rwan')).toBe('RWA');
        expect(top('drc')).toBe('COD');
        expect(top('ivory')).toBe('CIV');
        expect(top('cote')).toBe('CIV');
        expect(top('usa')).toBe('USA');
        expect(top('kingdom')).toBe('GBR');
        expect(searchCountries('zzzz')).toEqual([]);
        expect(searchCountries('').length).toBeGreaterThan(200);
    });
});

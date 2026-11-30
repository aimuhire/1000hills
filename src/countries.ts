// ISO 3166 alpha-3 codes with a geoBoundaries ADM0 boundary (names as published by geoBoundaries).
export const COUNTRIES: readonly [iso3: string, name: string][] = [
    ["AFG", "Afghanistan"], ["ALB", "Albania"], ["DZA", "Algeria"], ["ASM", "American Samoa"], ["AND", "Andorra"],
    ["AGO", "Angola"], ["AIA", "Anguilla"], ["ATA", "Antarctica"], ["ATG", "Antigua and Barbuda"], ["ARG", "Argentina"],
    ["ARM", "Armenia"], ["ABW", "Aruba"], ["AUS", "Australia"], ["AUT", "Austria"], ["AZE", "Azerbaijan"],
    ["BHS", "Bahamas"], ["BHR", "Bahrain"], ["BGD", "Bangladesh"], ["BRB", "Barbados"], ["BLR", "Belarus"],
    ["BEL", "Belgium"], ["BLZ", "Belize"], ["BEN", "Benin"], ["BMU", "Bermuda"], ["BTN", "Bhutan"],
    ["BOL", "Bolivia (Plurinational State of)"], ["BES", "Bonaire Sint Eustatius and Saba"], ["BIH", "Bosnia and Herzegovina"],
    ["BWA", "Botswana"], ["BRA", "Brazil"], ["VGB", "British Virgin Islands"], ["BRN", "Brunei Darussalam"], ["BGR", "Bulgaria"],
    ["BFA", "Burkina Faso"], ["BDI", "Burundi"], ["CPV", "Cabo Verde"], ["KHM", "Cambodia"], ["CMR", "Cameroon"],
    ["CAN", "Canada"], ["CYM", "Cayman Islands"], ["CAF", "Central African Republic"], ["TCD", "Chad"], ["CHL", "Chile"],
    ["CHN", "China"], ["COL", "Colombia"], ["COM", "Comoros"], ["COG", "Congo"], ["COK", "Cook Islands"],
    ["CRI", "Costa Rica"], ["CIV", "Côte d'Ivoire"], ["HRV", "Croatia"], ["CUB", "Cuba"], ["CUW", "Curaçao"],
    ["CYP", "Cyprus"], ["CZE", "Czechia"], ["PRK", "Dem. People's Republic of Korea"], ["COD", "Democratic Republic of the Congo"],
    ["DNK", "Denmark"], ["DJI", "Djibouti"], ["DMA", "Dominica"], ["DOM", "Dominican Republic"], ["ECU", "Ecuador"],
    ["EGY", "Egypt"], ["SLV", "El Salvador"], ["GNQ", "Equatorial Guinea"], ["ERI", "Eritrea"], ["EST", "Estonia"],
    ["SWZ", "Eswatini"], ["ETH", "Ethiopia"], ["FLK", "Falkland Islands (Malvinas)"], ["FRO", "Faroe Islands"], ["FJI", "Fiji"],
    ["FIN", "Finland"], ["FRA", "France"], ["GUF", "French Guiana"], ["PYF", "French Polynesia"], ["GAB", "Gabon"],
    ["GMB", "Gambia"], ["GEO", "Georgia"], ["DEU", "Germany"], ["GHA", "Ghana"], ["GIB", "Gibraltar"],
    ["GRC", "Greece"], ["GRL", "Greenland"], ["GRD", "Grenada"], ["GLP", "Guadeloupe"], ["GUM", "Guam"],
    ["GTM", "Guatemala"], ["GGY", "Guernsey"], ["GIN", "Guinea"], ["GNB", "Guinea-Bissau"], ["GUY", "Guyana"],
    ["HTI", "Haiti"], ["VAT", "Holy See"], ["HND", "Honduras"], ["HUN", "Hungary"], ["ISL", "Iceland"],
    ["IND", "India"], ["IDN", "Indonesia"], ["IRN", "Iran (Islamic Republic of)"], ["IRQ", "Iraq"], ["IRL", "Ireland"],
    ["IMN", "Isle of Man"], ["ISR", "Israel"], ["ITA", "Italy"], ["JAM", "Jamaica"], ["JPN", "Japan"],
    ["JEY", "Jersey"], ["JOR", "Jordan"], ["KAZ", "Kazakhstan"], ["KEN", "Kenya"], ["KIR", "Kiribati"],
    ["XKX", "Kosovo"], ["KWT", "Kuwait"], ["KGZ", "Kyrgyzstan"], ["LAO", "Lao People's Democratic Republic"], ["LVA", "Latvia"],
    ["LBN", "Lebanon"], ["LSO", "Lesotho"], ["LBR", "Liberia"], ["LBY", "Libya"], ["LIE", "Liechtenstein"],
    ["LTU", "Lithuania"], ["LUX", "Luxembourg"], ["MDG", "Madagascar"], ["MWI", "Malawi"], ["MYS", "Malaysia"],
    ["MDV", "Maldives"], ["MLI", "Mali"], ["MLT", "Malta"], ["MHL", "Marshall Islands"], ["MTQ", "Martinique"],
    ["MRT", "Mauritania"], ["MUS", "Mauritius"], ["MYT", "Mayotte"], ["MEX", "Mexico"], ["FSM", "Micronesia (Fed. States of)"],
    ["MCO", "Monaco"], ["MNG", "Mongolia"], ["MNE", "Montenegro"], ["MSR", "Montserrat"], ["MAR", "Morocco"],
    ["MOZ", "Mozambique"], ["MMR", "Myanmar"], ["NAM", "Namibia"], ["NRU", "Nauru"], ["NPL", "Nepal"],
    ["NLD", "Netherlands"], ["NCL", "New Caledonia"], ["NZL", "New Zealand"], ["NIC", "Nicaragua"], ["NER", "Niger"],
    ["NGA", "Nigeria"], ["NIU", "Niue"], ["MKD", "North Macedonia"], ["MNP", "Northern Mariana Islands"], ["NOR", "Norway"],
    ["OMN", "Oman"], ["PAK", "Pakistan"], ["PLW", "Palau"], ["PAN", "Panama"], ["PNG", "Papua New Guinea"],
    ["PRY", "Paraguay"], ["PER", "Peru"], ["PHL", "Philippines"], ["PCN", "Pitcairn Islands"], ["POL", "Poland"],
    ["PRT", "Portugal"], ["QAT", "Qatar"], ["KOR", "Republic of Korea"], ["MDA", "Republic of Moldova"], ["REU", "Réunion"],
    ["ROU", "Romania"], ["RUS", "Russian Federation"], ["RWA", "Rwanda"], ["BLM", "Saint Barthélemy"], ["SHN", "Saint Helena"],
    ["KNA", "Saint Kitts and Nevis"], ["LCA", "Saint Lucia"], ["SPM", "Saint Pierre and Miquelon"], ["VCT", "Saint Vincent and the Grenadines"],
    ["WSM", "Samoa"], ["SMR", "San Marino"], ["STP", "Sao Tome and Principe"], ["SAU", "Saudi Arabia"], ["SEN", "Senegal"],
    ["SRB", "Serbia"], ["SYC", "Seychelles"], ["SLE", "Sierra Leone"], ["SGP", "Singapore"], ["SVK", "Slovakia"],
    ["SVN", "Slovenia"], ["SLB", "Solomon Islands"], ["SOM", "Somalia"], ["ZAF", "South Africa"], ["SSD", "South Sudan"],
    ["ESP", "Spain"], ["LKA", "Sri Lanka"], ["PSE", "State of Palestine"], ["SDN", "Sudan"], ["SUR", "Suriname"],
    ["SWE", "Sweden"], ["CHE", "Switzerland"], ["SYR", "Syrian Arab Republic"], ["TWN", "Taiwan"], ["TJK", "Tajikistan"],
    ["THA", "Thailand"], ["TLS", "Timor-Leste"], ["TGO", "Togo"], ["TKL", "Tokelau"], ["TON", "Tonga"],
    ["TTO", "Trinidad and Tobago"], ["TUN", "Tunisia"], ["TUR", "Turkey"], ["TKM", "Turkmenistan"], ["TCA", "Turks and Caicos Islands"],
    ["TUV", "Tuvalu"], ["UGA", "Uganda"], ["UKR", "Ukraine"], ["ARE", "United Arab Emirates"], ["GBR", "United Kingdom"],
    ["TZA", "United Republic of Tanzania"], ["USA", "United States of America"], ["VIR", "United States Virgin Islands"], ["URY", "Uruguay"],
    ["UZB", "Uzbekistan"], ["VUT", "Vanuatu"], ["VEN", "Venezuela (Bolivarian Republic of)"], ["VNM", "Viet Nam"],
    ["WLF", "Wallis and Futuna Islands"], ["YEM", "Yemen"], ["ZMB", "Zambia"], ["ZWE", "Zimbabwe"],
];

// Everyday names people type that differ from the official ones.
const ALIASES: Record<string, string> = {
    USA: 'usa us america united states',
    GBR: 'uk britain great britain england scotland wales',
    COD: 'drc dr congo congo kinshasa zaire',
    COG: 'congo brazzaville republic of the congo',
    CIV: 'ivory coast',
    PRK: 'north korea',
    KOR: 'south korea',
    RUS: 'russia',
    TZA: 'tanzania',
    IRN: 'iran',
    SYR: 'syria',
    VNM: 'vietnam',
    LAO: 'laos',
    BOL: 'bolivia',
    VEN: 'venezuela',
    MDA: 'moldova',
    CZE: 'czech republic',
    SWZ: 'swaziland',
    CPV: 'cape verde',
    MKD: 'macedonia',
    TUR: 'turkiye',
    MMR: 'burma',
    TLS: 'east timor',
    ARE: 'uae emirates',
    PSE: 'palestine',
    VAT: 'vatican',
    FSM: 'micronesia',
    BRN: 'brunei',
};

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface Country {
    iso3: string;
    name: string;
}

/** Countries ranked for a search query: code match, then name/alias prefix, then word prefix, then substring. */
export function searchCountries(query: string): Country[] {
    const q = fold(query.trim());
    const all = COUNTRIES.map(([iso3, name]) => ({ iso3, name }));
    if (!q) return all;
    const scored: { country: Country; score: number }[] = [];
    for (const country of all) {
        const name = fold(country.name);
        const aliases = fold(ALIASES[country.iso3] ?? '');
        const words = `${name} ${aliases}`.split(/[^a-z]+/);
        let score = -1;
        if (country.iso3.toLowerCase() === q) score = 0;
        else if (name.startsWith(q) || aliases.startsWith(q)) score = 1;
        else if (words.some((w) => w.startsWith(q))) score = 2;
        else if (name.includes(q) || aliases.includes(q)) score = 3;
        if (score >= 0) scored.push({ country, score });
    }
    return scored.sort((a, b) => a.score - b.score || a.country.name.localeCompare(b.country.name)).map((s) => s.country);
}

export const countryName = (iso3: string) => COUNTRIES.find(([code]) => code === iso3)?.[1] ?? iso3;

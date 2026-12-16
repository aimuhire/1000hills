import type { IControl, Map as MapLibreMap } from 'maplibre-gl';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = '1000hills:theme';
const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>';
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>';

/** The theme index.html applied before first paint (a recent manual choice, else night-time or the system setting). */
export const currentTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

/** Map paint for each theme. The dark basemap inverts the OpenStreetMap tiles and rotates hues back. */
export function basemapPaint(theme: Theme) {
    const dark = theme === 'dark';
    return {
        osm: {
            'raster-saturation': dark ? -0.6 : -0.5,
            'raster-opacity': 0.85,
            'raster-brightness-min': dark ? 1 : 0,
            'raster-brightness-max': dark ? 0.12 : 1,
            'raster-hue-rotate': dark ? 180 : 0,
            'raster-contrast': dark ? 0.1 : 0,
        },
        hillshade: {
            'hillshade-shadow-color': dark ? '#000000' : '#3d3a33',
            'hillshade-highlight-color': dark ? 'rgba(255, 255, 255, 0.28)' : '#ffffff',
        },
        label: { 'text-color': dark ? '#eef3f0' : '#111', 'text-halo-color': dark ? '#0d1311' : '#fff' },
    };
}

function applyToMap(map: MapLibreMap, theme: Theme) {
    const paint = basemapPaint(theme);
    const layers: [string, Record<string, string | number>][] = [['osm', paint.osm], ['hillshade', paint.hillshade], ['hills-label', paint.label]];
    for (const [id, props] of layers) {
        if (!map.getLayer(id)) continue;
        for (const [key, value] of Object.entries(props)) {
            const prop = key as Parameters<MapLibreMap['setPaintProperty']>[1];
            // No fade: draped terrain textures would otherwise cache a mid-transition frame.
            map.setPaintProperty(id, `${prop}-transition` as typeof prop, { duration: 0, delay: 0 });
            map.setPaintProperty(id, prop, value);
        }
    }
    // With 3D terrain, raster layers are cached as draped textures that ignore paint changes; a
    // one-frame visibility flip changes the cache fingerprint so they're redrawn (no tile reload).
    if (map.getLayer('osm')) {
        map.setLayoutProperty('osm', 'visibility', 'none');
        map.once('render', () => map.setLayoutProperty('osm', 'visibility', 'visible'));
    }
}

/** Light/dark toggle, remembered across visits. */
export class ThemeControl implements IControl {
    private map: MapLibreMap | null = null;
    private readonly container = document.createElement('div');
    private readonly button = document.createElement('button');

    constructor(private readonly onChange: (theme: Theme) => void = () => undefined) {
        this.container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        this.button.type = 'button';
        this.button.className = 'theme-button';
        this.button.addEventListener('click', () => this.toggle());
        this.container.append(this.button);
        this.render();
    }

    onAdd(map: MapLibreMap) {
        this.map = map;
        return this.container;
    }

    onRemove() {
        this.container.remove();
        this.map = null;
    }

    /**
     * Cross-fades the whole page where View Transitions exist; switches instantly elsewhere.
     * The new side of the fade is live, so the map redraws its new colours mid-fade (the browser
     * pauses rendering while the callback runs, so it must not wait for the map).
     */
    private toggle() {
        const swap = () => this.set(currentTheme() === 'dark' ? 'light' : 'dark', true);
        if (!('startViewTransition' in document) || matchMedia('(prefers-reduced-motion: reduce)').matches) return swap();
        document.startViewTransition(swap);
    }

    private set(theme: Theme, save: boolean) {
        document.documentElement.classList.toggle('dark', theme === 'dark');
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d1311' : '#10181a');
        if (save) {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, at: Date.now() }));
            } catch {
                // Private mode: the choice just isn't remembered.
            }
        }
        if (this.map) applyToMap(this.map, theme);
        this.render();
        this.onChange(theme);
    }

    private render() {
        const dark = currentTheme() === 'dark';
        this.button.innerHTML = dark ? SUN : MOON;
        const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
        this.button.setAttribute('aria-label', label);
        this.button.title = label;
    }
}

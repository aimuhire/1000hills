import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, IControl, Map as MapLibreMap } from 'maplibre-gl';

type State = 'off' | 'waiting' | 'on';

const ACCURACY_SOURCE = 'user-accuracy';

/** Which country a point is in, via OpenStreetMap's Nominatim; null at sea or if the lookup fails. */
export async function countryAt(lat: number, lon: number): Promise<{ iso3: string | null; name: string } | null> {
    const params = new URLSearchParams({ format: 'jsonv2', lat: String(lat), lon: String(lon), zoom: '3', extratags: '1', 'accept-language': 'en' });
    try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const data = (await res.json()) as { name?: string; extratags?: Record<string, string> };
        if (!data.name) return null;
        return { iso3: data.extratags?.['ISO3166-1:alpha3']?.toUpperCase() ?? null, name: data.name };
    } catch {
        return null;
    }
}

/**
 * "Show my location" button: watches the device position and draws it as a dot with an accuracy
 * halo. The camera only moves when the button is pressed, never on its own, so position updates
 * can't fight the cinematic or the user's panning.
 */
export class LocateControl implements IControl {
    private map: MapLibreMap | null = null;
    private readonly container = document.createElement('div');
    private readonly button = document.createElement('button');
    private readonly marker = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'user-dot' }) });
    private watchId: number | null = null;
    private state: State = 'off';
    private last: GeolocationPosition | null = null;

    constructor(
        private readonly onError: (message: string) => void,
        /** Called once per activation, with the first position found. */
        private readonly onFirstFix: (position: GeolocationPosition) => void = () => undefined,
    ) {
        this.container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        this.button.type = 'button';
        this.button.className = 'locate-button';
        this.button.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>';
        this.button.addEventListener('click', () => this.press());
        this.container.append(this.button);
        this.setState('off');
    }

    onAdd(map: MapLibreMap) {
        this.map = map;
        // Geolocation needs a secure context (https or localhost); without it, offer nothing.
        if (!('geolocation' in navigator) || !window.isSecureContext) this.container.hidden = true;
        return this.container;
    }

    onRemove() {
        this.stop();
        this.container.remove();
        this.map = null;
    }

    private press() {
        if (this.state === 'off') return this.start();
        if (!this.last || !this.map) return;
        const at = this.lngLat(this.last);
        const offset = this.map.project(at).dist(this.map.project(this.map.getCenter()));
        // Already centred on you: a second press turns location off.
        if (offset < 30) this.stop();
        else this.flyTo(this.last);
    }

    private start() {
        this.setState('waiting');
        let first = true;
        this.watchId = navigator.geolocation.watchPosition(
            (position) => {
                this.last = position;
                this.draw(position);
                this.setState('on');
                if (first) {
                    this.flyTo(position);
                    this.onFirstFix(position);
                }
                first = false;
            },
            (error) => {
                // Signal drop-outs and timeouts are transient while watching; keep the last fix and wait.
                if (error.code !== error.PERMISSION_DENIED && this.last) return;
                this.stop();
                this.onError(
                    error.code === error.PERMISSION_DENIED
                        ? 'Location is blocked. Allow it in your browser settings to see where you are.'
                        : 'Couldn’t find your location. Try again in a moment.',
                );
            },
            { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
        );
    }

    private stop() {
        if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
        this.watchId = null;
        this.last = null;
        this.marker.remove();
        (this.map?.getSource(ACCURACY_SOURCE) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
        this.setState('off');
    }

    private setState(state: State) {
        this.state = state;
        this.button.dataset.state = state;
        const label = state === 'off' ? 'Show my location' : state === 'waiting' ? 'Finding your location…' : 'Centre on my location (press again to turn off)';
        this.button.setAttribute('aria-label', label);
        this.button.title = label;
        this.button.setAttribute('aria-pressed', String(state !== 'off'));
    }

    private lngLat(p: GeolocationPosition): [number, number] {
        return [p.coords.longitude, p.coords.latitude];
    }

    private flyTo(p: GeolocationPosition) {
        this.map?.flyTo({ center: this.lngLat(p), zoom: Math.max(this.map.getZoom(), 12), essential: true });
    }

    private draw(p: GeolocationPosition) {
        const map = this.map;
        if (!map) return;
        const at = this.lngLat(p);
        this.marker.setLngLat(at).addTo(map);
        if (!map.getSource(ACCURACY_SOURCE)) {
            map.addSource(ACCURACY_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
            map.addLayer(
                {
                    id: ACCURACY_SOURCE,
                    type: 'circle',
                    source: ACCURACY_SOURCE,
                    paint: {
                        'circle-color': '#1a73e8',
                        'circle-opacity': 0.12,
                        'circle-stroke-color': '#1a73e8',
                        'circle-stroke-opacity': 0.35,
                        'circle-stroke-width': 1,
                        'circle-pitch-alignment': 'map',
                        // Metres → pixels: the accuracy in pixels at zoom 0, doubled per zoom level.
                        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 0, ['get', 'r0'], 22, ['*', ['get', 'r0'], 2 ** 22]],
                    },
                },
                map.getLayer('hills-circle') ? 'hills-circle' : undefined,
            );
        }
        const metresPerPixelAtZ0 = 156_543.03392 * Math.cos((p.coords.latitude * Math.PI) / 180);
        (map.getSource(ACCURACY_SOURCE) as GeoJSONSource).setData({
            type: 'Feature',
            properties: { r0: p.coords.accuracy / metresPerPixelAtZ0 },
            geometry: { type: 'Point', coordinates: at },
        });
    }
}

import type { Map as MapLibreMap } from 'maplibre-gl';
import type { CinematicInput } from './cinematic';
import { Soundtrack } from './soundtrack';

/** What the dev-only capture handle needs from the app. */
export interface DevHookDeps {
    map: MapLibreMap;
    /** Applies URL-style settings (e.g. `?c=RWA&n=1000`), analyses, and resolves once names are in. */
    load(search: string): Promise<void>;
    input(): CinematicInput | null;
    summits(): number;
}

function encodeWav(buffer: AudioBuffer): string {
    const channels = buffer.numberOfChannels;
    const frames = buffer.length;
    const bytes = new DataView(new ArrayBuffer(44 + frames * channels * 2));
    const text = (at: number, s: string) => [...s].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    bytes.setUint32(4, 36 + frames * channels * 2, true);
    text(8, 'WAVEfmt ');
    bytes.setUint32(16, 16, true);
    bytes.setUint16(20, 1, true);
    bytes.setUint16(22, channels, true);
    bytes.setUint32(24, buffer.sampleRate, true);
    bytes.setUint32(28, buffer.sampleRate * channels * 2, true);
    bytes.setUint16(32, channels * 2, true);
    bytes.setUint16(34, 16, true);
    text(36, 'data');
    bytes.setUint32(40, frames * channels * 2, true);
    const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
    for (let i = 0, o = 44; i < frames; i++) {
        for (let c = 0; c < channels; c++, o += 2) bytes.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 0x7fff, true);
    }
    let binary = '';
    const u8 = new Uint8Array(bytes.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) binary += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(binary);
}

/** Exposes `window.__hills` in development so scripts (e.g. the promo video renderer) can drive the app. */
export function installDevHook(deps: DevHookDeps) {
    Object.assign(window, {
        __hills: {
            ...deps,
            /** Renders the app's soundtrack offline and returns it as base64 WAV. */
            async renderMusic(seconds: number, chimes: number[] = []) {
                return encodeWav(await new Soundtrack().renderOffline(seconds, chimes));
            },
        },
    });
}

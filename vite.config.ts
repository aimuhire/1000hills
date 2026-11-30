import { defineConfig } from 'vite';

export default defineConfig({
    // maplibre-gl v6 loads its worker relative to its own module; pre-bundling breaks that URL.
    optimizeDeps: { exclude: ['maplibre-gl'] },
    // Both workers are started as module workers.
    worker: { format: 'es' },
});

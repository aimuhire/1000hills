export interface GridPeak {
    index: number;
    elevation: number;
    prominence: number;
    /** Grid index of the key col, or -1 for the highest point. */
    saddleIndex: number;
}

/**
 * Topographic prominence of every summit in a DEM grid (8-connected).
 * Cells are flooded from highest to lowest with union-find; when two "islands"
 * merge at a col, the island with the lower summit dies and that summit's
 * prominence is its height above the col.
 */
export function computeProminence(
    elev: Float32Array,
    width: number,
    height: number,
    minProminence = 1,
): GridPeak[] {
    const n = width * height;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < n; i++) {
        const e = elev[i];
        if (e < min) min = e;
        if (e > max) max = e;
    }

    // Counting sort into 0.25 m bins, descending.
    const binsPerMeter = 4;
    const bins = Math.ceil((max - min) * binsPerMeter) + 1;
    const binOf = (e: number) => bins - 1 - Math.floor((e - min) * binsPerMeter);
    const starts = new Uint32Array(bins + 1);
    for (let i = 0; i < n; i++) starts[binOf(elev[i]) + 1]++;
    for (let b = 0; b < bins; b++) starts[b + 1] += starts[b];
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[starts[binOf(elev[i])]++] = i;

    const parent = new Int32Array(n).fill(-1);
    const peakOf = new Int32Array(n);
    const find = (i: number) => {
        let r = i;
        while (parent[r] !== r) r = parent[r];
        while (parent[i] !== r) {
            const next = parent[i];
            parent[i] = r;
            i = next;
        }
        return r;
    };

    const peaks: GridPeak[] = [];
    const roots: number[] = [];
    for (let k = 0; k < n; k++) {
        const c = order[k];
        const x = c % width;
        const y = (c - x) / width;
        roots.length = 0;
        for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                if ((dx === 0 && dy === 0) || nx < 0 || nx >= width) continue;
                const nb = ny * width + nx;
                if (parent[nb] === -1) continue;
                const r = find(nb);
                if (!roots.includes(r)) roots.push(r);
            }
        }

        if (roots.length === 0) {
            parent[c] = c;
            peakOf[c] = c;
            continue;
        }

        let best = roots[0];
        for (const r of roots) if (elev[peakOf[r]] > elev[peakOf[best]]) best = r;
        parent[c] = best;
        for (const r of roots) {
            if (r === best) continue;
            const p = peakOf[r];
            const prominence = elev[p] - elev[c];
            if (prominence >= minProminence) {
                peaks.push({ index: p, elevation: elev[p], prominence, saddleIndex: c });
            }
            parent[r] = best;
        }
    }

    // The grid is connected, so exactly one island (the highest point) survives.
    const top = peakOf[find(order[0])];
    peaks.push({ index: top, elevation: elev[top], prominence: elev[top] - min, saddleIndex: -1 });
    return peaks;
}

/**
 * Removes spike/pit artifacts (common along lake shores in void-filled SRTM) in place.
 * A cell is replaced by its 3×3 median when it deviates from it by more than `threshold` metres;
 * repeated passes clean up multi-cell clusters. Returns the number of cells changed.
 */
export function despike(elev: Float32Array, width: number, height: number, threshold = 200, passes = 3): number {
    let changed = 0;
    const cells = new Float32Array(9);
    for (let pass = 0; pass < passes; pass++) {
        const source = elev.slice();
        let passChanged = 0;
        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const i = y * width + x;
                const v = source[i];
                let sum = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) if (dx || dy) sum += source[i + dy * width + dx];
                }
                // Cheap pre-check: real terrain stays close to its neighbourhood mean.
                if (Math.abs(v - sum / 8) <= threshold / 2) continue;
                let k = 0;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cells[k++] = source[i + dy * width + dx];
                cells.sort();
                const median = cells[4];
                if (Math.abs(v - median) > threshold) {
                    elev[i] = median;
                    passChanged++;
                }
            }
        }
        changed += passChanged;
        if (!passChanged) break;
    }
    return changed;
}

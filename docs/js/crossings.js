const columnsPerSide = 64;
/**
 * Finds where vertical lines cross a mesh that fits in the unit cube.
 * Triangles are sorted into columns first, so each line only looks at the ones near it.
 */
export class Crossings {
    columns = Array.from({ length: columnsPerSide ** 2 }, () => []);
    mesh;
    constructor(mesh) {
        this.mesh = mesh;
        const { positions: p, triangles: t } = mesh;
        const cell = (value) => Math.max(0, Math.min(columnsPerSide - 1, Math.floor(value * columnsPerSide)));
        for (let i = 0; i < t.length; i += 3) {
            const [a, b, c] = [3 * t[i], 3 * t[i + 1], 3 * t[i + 2]];
            const lastX = cell(Math.max(p[a], p[b], p[c]));
            const lastZ = cell(Math.max(p[a + 2], p[b + 2], p[c + 2]));
            for (let x = cell(Math.min(p[a], p[b], p[c])); x <= lastX; x++) {
                for (let z = cell(Math.min(p[a + 2], p[b + 2], p[c + 2])); z <= lastZ; z++) {
                    this.columns[z * columnsPerSide + x].push(i);
                }
            }
        }
    }
    /** The heights where the vertical line through (x, z) crosses the surface, from the bottom up. */
    at(x, z) {
        const { positions: p, triangles: t } = this.mesh;
        const heights = [];
        if (x < 0 || x >= 1 || z < 0 || z >= 1)
            return heights;
        for (const i of this.columns[Math.floor(z * columnsPerSide) * columnsPerSide + Math.floor(x * columnsPerSide)]) {
            const [a, b, c] = [3 * t[i], 3 * t[i + 1], 3 * t[i + 2]];
            // Twice the signed area of the three triangles between the line and each edge, seen from above.
            const ab = edge(p, a, b, x, z);
            const bc = edge(p, b, c, x, z);
            const ca = edge(p, c, a, x, z);
            if (!((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0)))
                continue;
            heights.push((bc * p[a + 1] + ca * p[b + 1] + ab * p[c + 1]) / (ab + bc + ca));
        }
        return heights.sort((low, high) => low - high);
    }
    /** The parity rule: a point is inside if a ray from it crosses the surface an odd number of times. */
    isInside(x, y, z) {
        return this.at(x, z).filter(height => height > y).length % 2 === 1;
    }
}
function edge(p, a, b, x, z) {
    return (p[b] - p[a]) * (z - p[a + 2]) - (p[b + 2] - p[a + 2]) * (x - p[a]);
}

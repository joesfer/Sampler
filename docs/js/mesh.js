/** Reads the vertices and faces of an OBJ file. Polygons are split into triangles. */
export function parseObj(text) {
    const positions = [];
    const triangles = [];
    for (const line of text.split("\n")) {
        const [type, ...fields] = line.trim().split(/\s+/);
        if (type === "v") {
            positions.push(Number(fields[0]), Number(fields[1]), Number(fields[2]));
        }
        else if (type === "f") {
            const corners = fields.map(field => {
                const index = parseInt(field, 10);
                return index < 0 ? positions.length / 3 + index : index - 1;
            });
            for (let i = 2; i < corners.length; i++)
                triangles.push(corners[0], corners[i - 1], corners[i]);
        }
    }
    const vertexCount = positions.length / 3;
    if (triangles.length === 0)
        throw new Error("There are no faces in this file.");
    if (!positions.every(Number.isFinite) || !triangles.every(v => v >= 0 && v < vertexCount)) {
        throw new Error("This doesn't look like a valid OBJ file.");
    }
    return { positions: new Float32Array(positions), triangles: new Uint32Array(triangles) };
}
/**
 * Closes each hole with a fan of triangles from its centre to its rim.
 * The rim is made of the edges that belong to an odd number of triangles.
 */
export function fillHoles(mesh) {
    const vertexCount = mesh.positions.length / 3;
    const rim = new Map();
    for (let i = 0; i < mesh.triangles.length; i += 3) {
        for (let k = 0; k < 3; k++) {
            const a = mesh.triangles[i + k];
            const b = mesh.triangles[i + (k + 1) % 3];
            const key = Math.min(a, b) * vertexCount + Math.max(a, b);
            if (!rim.delete(key))
                rim.set(key, [a, b]);
        }
    }
    // Rim edges that touch belong to the same hole.
    const parent = new Map();
    const root = (v) => {
        let p = v;
        while (parent.has(p))
            p = parent.get(p);
        return p;
    };
    for (const [a, b] of rim.values()) {
        const [rootA, rootB] = [root(a), root(b)];
        if (rootA !== rootB)
            parent.set(rootA, rootB);
    }
    const holes = new Map();
    for (const edge of rim.values()) {
        const hole = root(edge[0]);
        if (!holes.has(hole))
            holes.set(hole, []);
        holes.get(hole).push(edge);
    }
    const positions = [...mesh.positions];
    const triangles = [...mesh.triangles];
    for (const edges of holes.values()) {
        const centre = positions.length / 3;
        for (let axis = 0; axis < 3; axis++) {
            let sum = 0;
            for (const [a, b] of edges)
                sum += mesh.positions[3 * a + axis] + mesh.positions[3 * b + axis];
            positions.push(sum / (2 * edges.length));
        }
        for (const [a, b] of edges)
            triangles.push(b, a, centre);
    }
    return { mesh: { positions: new Float32Array(positions), triangles: new Uint32Array(triangles) }, holes: holes.size };
}
export function boundingBox(mesh) {
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    mesh.positions.forEach((value, i) => {
        low[i % 3] = Math.min(low[i % 3], value);
        high[i % 3] = Math.max(high[i % 3], value);
    });
    return { low, high };
}
/**
 * Column-major matrix that turns the mesh about its vertical axis and fits it in the unit cube at any angle.
 * It swaps y and z, so that the rows of voxels, which follow z, go up through the mesh.
 */
export function fitInUnitCube(mesh, angle) {
    const { low, high } = boundingBox(mesh);
    const [x, y, z] = low.map((value, axis) => (value + high[axis]) / 2);
    let radius = 0;
    for (let i = 0; i < mesh.positions.length; i += 3) {
        radius = Math.max(radius, Math.hypot(mesh.positions[i] - x, mesh.positions[i + 2] - z));
    }
    const scale = 0.98 / Math.max(high[1] - low[1], 2 * radius);
    const c = Math.cos(angle) * scale;
    const s = Math.sin(angle) * scale;
    return new Float32Array([
        c, -s, 0, 0,
        0, 0, scale, 0,
        s, c, 0, 0,
        0.5 - c * x - s * z, 0.5 + s * x - c * z, 0.5 - scale * y, 1,
    ]);
}
/** The same mesh in the unit cube, with y going up. */
export function placeInUnitCube(mesh, angle) {
    const m = fitInUnitCube(mesh, angle);
    const positions = new Float32Array(mesh.positions.length);
    for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = mesh.positions.subarray(i, i + 3);
        positions[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
        positions[i + 1] = m[2] * x + m[6] * y + m[10] * z + m[14];
        positions[i + 2] = m[1] * x + m[5] * y + m[9] * z + m[13];
    }
    return { positions, triangles: mesh.triangles };
}

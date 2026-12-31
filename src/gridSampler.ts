import type { Crossings } from "./crossings.ts";
import type { Mesh } from "./mesh.ts";

/** One bit per voxel, in the same order as the grid on the GPU: rows go up, and start from the far side. */
export class VoxelSet {
	readonly size: number;
	readonly wordsPerRow: number;
	readonly words: Uint32Array<ArrayBuffer>;

	constructor(size: number, words?: Uint32Array<ArrayBuffer>) {
		this.size = size;
		this.wordsPerRow = Math.ceil(size / 32);
		this.words = words ?? new Uint32Array(size ** 2 * this.wordsPerRow);
	}

	private word(x: number, y: number, z: number): number {
		return ((this.size - 1 - z) * this.size + x) * this.wordsPerRow + (y >> 5);
	}

	has(x: number, y: number, z: number): boolean {
		return ((this.words[this.word(x, y, z)] >>> (y & 31)) & 1) === 1;
	}

	add(x: number, y: number, z: number): void {
		this.words[this.word(x, y, z)] |= 1 << (y & 31);
	}
}

/** Marks every voxel that the surface goes through, by testing each triangle against the voxels around it. */
export function findHalfIn(mesh: Mesh, size: number): VoxelSet {
	const halfIn = new VoxelSet(size);
	const { positions, triangles } = mesh;
	const corners = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
	const low = [0, 0, 0];
	const high = [0, 0, 0];
	for (let i = 0; i < triangles.length; i += 3) {
		for (let axis = 0; axis < 3; axis++) {
			for (let k = 0; k < 3; k++) corners[k][axis] = positions[3 * triangles[i + k] + axis] * size;
			const values = corners.map(corner => corner[axis]);
			low[axis] = Math.max(0, Math.floor(Math.min(...values) - margin));
			high[axis] = Math.min(size - 1, Math.floor(Math.max(...values) + margin));
		}
		for (let x = low[0]; x <= high[0]; x++) {
			for (let y = low[1]; y <= high[1]; y++) {
				for (let z = low[2]; z <= high[2]; z++) {
					if (!halfIn.has(x, y, z) && touches(corners, x + 0.5, y + 0.5, z + 0.5)) halfIn.add(x, y, z);
				}
			}
		}
	}
	return halfIn;
}

// Missing a voxel is worse than marking one too many, so near misses count.
const margin = 1e-4;

/**
 * Whether a triangle touches the voxel with this centre. They are apart only if some direction
 * separates them, and it's enough to try the triangle's normal and the products of the edges with the axes.
 * The directions of the axes are already covered by the loop over the triangle's bounding box.
 */
function touches(corners: Float64Array[], cx: number, cy: number, cz: number): boolean {
	const [a, b, c] = corners.map(([x, y, z]) => [x - cx, y - cy, z - cz]);
	const separates = (x: number, y: number, z: number): boolean => {
		const [pa, pb, pc] = [a, b, c].map(p => p[0] * x + p[1] * y + p[2] * z);
		const reach = (0.5 + margin) * (Math.abs(x) + Math.abs(y) + Math.abs(z));
		return Math.min(pa, pb, pc) > reach || Math.max(pa, pb, pc) < -reach;
	};
	const edges = [[a, b], [b, c], [c, a]].map(([from, to]) => [to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
	const [[ux, uy, uz], [vx, vy, vz]] = edges;
	if (separates(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)) return false;
	return !edges.some(([x, y, z]) => separates(0, z, -y) || separates(-z, 0, x) || separates(y, -x, 0));
}

export interface Attempt {
	x: number;
	y: number;
	z: number;
	/** The voxel is half-in, so the point had to be tested with a ray. */
	tested: boolean;
	kept: boolean;
}

/** Places points evenly inside the mesh, and also returns the ones it had to throw away. */
export function sampleGrid(inside: VoxelSet, halfIn: VoxelSet, crossings: Crossings, count: number, random: () => number): Attempt[] {
	const { size } = inside;
	const voxels: number[] = [];
	for (let x = 0; x < size; x++) {
		for (let y = 0; y < size; y++) {
			for (let z = 0; z < size; z++) {
				if (inside.has(x, y, z) || halfIn.has(x, y, z)) voxels.push(x, y, z);
			}
		}
	}

	const attempts: Attempt[] = [];
	if (voxels.length === 0) return attempts;
	let kept = 0;
	while (kept < count && attempts.length < 50 * count) {
		// Every attempt starts from a new voxel. Retrying in the same one would favour the half-in voxels.
		const i = 3 * Math.floor(random() * voxels.length / 3);
		const x = (voxels[i] + random()) / size;
		const y = (voxels[i + 1] + random()) / size;
		const z = (voxels[i + 2] + random()) / size;
		const tested = halfIn.has(voxels[i], voxels[i + 1], voxels[i + 2]);
		const attempt = { x, y, z, tested, kept: !tested || crossings.isInside(x, y, z) };
		attempts.push(attempt);
		if (attempt.kept) kept++;
	}
	return attempts;
}

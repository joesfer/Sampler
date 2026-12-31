import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Crossings } from "../src/crossings.ts";
import { findHalfIn, sampleGrid, VoxelSet } from "../src/gridSampler.ts";
import { boundingBox, fillHoles, parseObj, placeInUnitCube } from "../src/mesh.ts";
import { randomSequence } from "../src/random.ts";
import { sampleRays, shootRays } from "../src/raySampler.ts";

const obj = readFileSync(new URL("../docs/models/bunny.obj", import.meta.url), "utf8");
const mesh = placeInUnitCube(fillHoles(parseObj(obj)).mesh, 0.4);
const box = boundingBox(mesh);
const crossings = new Crossings(mesh);
const size = 32;
const halfIn = findHalfIn(mesh, size);
const inside = new VoxelSet(size);
for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) {
	if (crossings.isInside((x + 0.5) / size, (y + 0.5) / size, (z + 0.5) / size)) inside.add(x, y, z);
}

type Point = { x: number; y: number; z: number };

// The volume of the mesh in each of 4x4x4 boxes, from many points tested one by one.
const boxOf = ({ x, y, z }: Point) => Math.floor(x * 4) * 16 + Math.floor(y * 4) * 4 + Math.floor(z * 4);
const reference = new Float64Array(64);
{
	const random = randomSequence(99);
	let found = 0;
	while (found < 400_000) {
		const point = { x: random(), y: random(), z: random() };
		if (crossings.isInside(point.x, point.y, point.z)) { reference[boxOf(point)]++; found++; }
	}
	reference.forEach((n, i) => { reference[i] = n / found; });
}

/** Chi-squared per box: about 1 when the points are spread evenly. */
function unevenness(points: Point[]): number {
	const counts = new Float64Array(64);
	for (const point of points) counts[boxOf(point)]++;
	let sum = 0;
	let boxes = 0;
	reference.forEach((share, i) => {
		const expected = share * points.length;
		if (expected >= 20) { sum += (counts[i] - expected) ** 2 / expected; boxes++; }
	});
	return sum / (boxes - 1);
}

test("the volume from the rays matches the volume from the triangles", () => {
	let volume = 0;
	const { positions: p, triangles: t } = mesh;
	for (let i = 0; i < t.length; i += 3) {
		const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = [0, 1, 2].map(k => p.subarray(3 * t[i + k], 3 * t[i + k] + 3));
		volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
	}
	const rays = shootRays(crossings, box, 200_000, randomSequence(1));
	const length = rays.reduce((sum, ray) => sum + ray.segments.reduce((s, { top, bottom }) => s + top - bottom, 0), 0) / rays.length
		* (box.high[0] - box.low[0]) * (box.high[2] - box.low[2]);
	assert.ok(Math.abs(length / Math.abs(volume) - 1) < 0.01, `${length} ${volume}`);
});

test("voxels that aren't half-in are completely inside or outside", () => {
	const random = randomSequence(2);
	for (let i = 0; i < 200_000; i++) {
		const [x, y, z] = [random() * size, random() * size, random() * size];
		const voxel = [Math.floor(x), Math.floor(y), Math.floor(z)] as const;
		if (halfIn.has(...voxel)) continue;
		assert.equal(crossings.isInside(x / size, y / size, z / size), inside.has(...voxel));
	}
});

test("points from the grid are inside and even", () => {
	const attempts = sampleGrid(inside, halfIn, crossings, 100_000, randomSequence(3));
	const points = attempts.filter(attempt => attempt.kept);
	assert.equal(points.length, 100_000);
	assert.ok(points.every(({ x, y, z }) => crossings.isInside(x, y, z)));
	const value = unevenness(points);
	console.log("grid", value.toFixed(2), "kept", (points.length / attempts.length).toFixed(3), "tested", (attempts.filter(a => a.tested).length / attempts.length).toFixed(3));
	assert.ok(value < 1.9);
});

test("points from the rays are inside and even", () => {
	const rays = shootRays(crossings, box, 200_000, randomSequence(4)); // well under one point per ray, so they are nearly independent
	const points = sampleRays(rays, 30_000);
	assert.ok(Math.abs(points.length / 30_000 - 1) < 0.02);
	assert.ok(points.every(({ x, y, z }) => crossings.isInside(x, y, z)));
	const value = unevenness(points);
	console.log("rays", value.toFixed(2), points.length);
	assert.ok(value < 1.9);
});

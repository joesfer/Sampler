import { Crossings } from "./crossings.ts";
import { GlassMesh } from "./glassMesh.ts";
import { Markers, type Colour } from "./markers.ts";
import { boundingBox, fillHoles, placeInUnitCube, type Box } from "./mesh.ts";
import { ModelMenu } from "./modelMenu.ts";
import { randomSequence } from "./random.ts";
import { sampleRays, shootRays, type Ray } from "./raySampler.ts";
import { Stage } from "./stage.ts";

const insideColour: Colour = [0.12, 0.47, 0.71];
const outsideColour: Colour = [0.95, 0.67, 0.44];
const pointColour: Colour = [0.03, 0.22, 0.42];

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const rayCount = element<HTMLInputElement>("rays");
const pointCount = element<HTMLInputElement>("points");
const travelled = element<HTMLInputElement>("travelled");
const play = element<HTMLButtonElement>("play");
const turn = element<HTMLInputElement>("turn");
const showOutside = element<HTMLInputElement>("outside");
const showMesh = element<HTMLInputElement>("mesh");
const status = element<HTMLParagraphElement>("status");

const number = (value: number) => value.toLocaleString("en-GB");
const count = (slider: HTMLInputElement) => Math.round(10 ** Number(slider.value));

let crossings: Crossings | undefined;
let box: Box = { low: [0, 0, 0], high: [1, 1, 1] };
let rays: Ray[] = [];
let points: { x: number; y: number; z: number }[] = [];
let playing = false;
let raysChanged = true;
let markersChanged = true;

async function start(): Promise<void> {
	const stage = await Stage.create(element<HTMLCanvasElement>("view"), () => {
		status.textContent = "The browser stopped the GPU. Reload the page to start again.";
	});
	const glass = new GlassMesh(stage);
	const markers = new Markers(stage);
	const menu = new ModelMenu(loaded => {
		const mesh = placeInUnitCube(fillHoles(loaded).mesh, 0); // the parity rule needs a closed mesh
		crossings = new Crossings(mesh);
		box = boundingBox(mesh);
		glass.setMesh(mesh);
		raysChanged = true;
	}, error => { status.textContent = error.message; });

	const placeMarkers = () => {
		// The rays start a little above the mesh, and end a little below it.
		const [top, bottom] = [box.high[1] + 0.08, box.low[1] - 0.08];
		// Everything above the front has been reached.
		const front = top + Number(travelled.value) * (bottom - top);
		const dotSize = Math.min(0.0065, 0.03 / Math.sqrt(rays.length) + 0.003);
		markers.clear();
		for (const { x, z, segments } of rays) {
			const line = (from: number, to: number, size: number, colour: Colour) => {
				if (from > front) markers.line({ x, y: from, z }, { x, y: Math.max(to, front), z }, size, colour);
			};
			let y = top;
			for (const segment of segments) {
				if (showOutside.checked) line(y, segment.top, 0.0008, outsideColour);
				line(segment.top, segment.bottom, 0.0022, insideColour);
				y = segment.bottom;
				for (const crossing of [segment.top, segment.bottom]) {
					if (crossing <= front || rays.length > 300) continue;
					markers.ring({ x, y: crossing, z }, 0.0065, insideColour);
				}
			}
			if (showOutside.checked) line(y, bottom, 0.0008, outsideColour);
		}
		let reached = 0;
		for (const point of points) {
			if (point.y <= front) continue;
			reached++;
			markers.dot(point, dotSize, pointColour);
		}
		markers.upload();

		const missed = rays.filter(ray => ray.segments.length === 0).length;
		const segments = rays.reduce((sum, ray) => sum + ray.segments.length, 0);
		status.textContent = `${number(rays.length)} rays, of which ${number(missed)} missed the object. `
			+ `The others have ${number(segments)} segments inside, with ${number(reached)} points on them.`;
	};

	for (const slider of [rayCount, pointCount]) slider.addEventListener("input", () => { raysChanged = true; });
	for (const box of [showOutside, showMesh]) box.addEventListener("change", () => { markersChanged = true; });
	travelled.addEventListener("input", () => {
		setPlaying(false);
		markersChanged = true;
	});
	play.addEventListener("click", () => {
		if (!playing && Number(travelled.value) >= 1) travelled.value = "0";
		setPlaying(!playing);
	});

	const parameters = new URLSearchParams(location.search);
	for (const slider of [rayCount, pointCount]) {
		const value = Number(parameters.get(slider.id));
		if (value >= 1) slider.value = String(Math.log10(value));
	}
	turn.checked = parameters.has("turn") ? parameters.get("turn") === "1" : !matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (turn.checked) {
		travelled.value = "0";
		setPlaying(true);
	}
	await menu.load(parameters.get("model") === "spot" ? "spot" : "bunny");

	stage.run(elapsed => {
		if (turn.checked) stage.turn(-0.3 * elapsed, 0);
		if (playing) {
			travelled.value = String(Math.min(1, Number(travelled.value) + elapsed / 5));
			markersChanged = true;
			if (Number(travelled.value) >= 1) setPlaying(false);
		}
		if (raysChanged && crossings) {
			raysChanged = false;
			// The same sequence every time, so that moving the slider adds rays instead of changing them all.
			rays = shootRays(crossings, box, count(rayCount), randomSequence(7));
			points = sampleRays(rays, count(pointCount));
			markersChanged = true;
		}
		if (markersChanged) {
			markersChanged = false;
			placeMarkers();
		}
		if (stage.changed) {
			stage.draw(pass => {
				markers.draw(pass);
				if (showMesh.checked) glass.draw(pass);
			});
		}
	});
}

function setPlaying(value: boolean): void {
	playing = value;
	play.textContent = value ? "Pause" : "Play";
}

start().catch((error: Error) => {
	status.textContent = error.message;
	document.body.classList.add("failed");
});

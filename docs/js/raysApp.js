import { Crossings } from "./crossings.js";
import { GlassMesh } from "./glassMesh.js";
import { Markers } from "./markers.js";
import { boundingBox, fillHoles, placeInUnitCube } from "./mesh.js";
import { ModelMenu } from "./modelMenu.js";
import { randomSequence } from "./random.js";
import { sampleRays, shootRays } from "./raySampler.js";
import { Stage } from "./stage.js";
const insideColour = [0.12, 0.47, 0.71];
const outsideColour = [0.95, 0.67, 0.44];
const pointColour = [0.03, 0.22, 0.42];
const element = (id) => document.getElementById(id);
const rayCount = element("rays");
const pointCount = element("points");
const travelled = element("travelled");
const play = element("play");
const turn = element("turn");
const showOutside = element("outside");
const showMesh = element("mesh");
const status = element("status");
const number = (value) => value.toLocaleString("en-GB");
const count = (slider) => Math.round(10 ** Number(slider.value));
let crossings;
let box = { low: [0, 0, 0], high: [1, 1, 1] };
let rays = [];
let points = [];
let playing = false;
let raysChanged = true;
let markersChanged = true;
async function start() {
    const stage = await Stage.create(element("view"), () => {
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
            const line = (from, to, size, colour) => {
                if (from > front)
                    markers.line({ x, y: from, z }, { x, y: Math.max(to, front), z }, size, colour);
            };
            let y = top;
            for (const segment of segments) {
                if (showOutside.checked)
                    line(y, segment.top, 0.0008, outsideColour);
                line(segment.top, segment.bottom, 0.0022, insideColour);
                y = segment.bottom;
                for (const crossing of [segment.top, segment.bottom]) {
                    if (crossing <= front || rays.length > 300)
                        continue;
                    markers.ring({ x, y: crossing, z }, 0.0065, insideColour);
                }
            }
            if (showOutside.checked)
                line(y, bottom, 0.0008, outsideColour);
        }
        let reached = 0;
        for (const point of points) {
            if (point.y <= front)
                continue;
            reached++;
            markers.dot(point, dotSize, pointColour);
        }
        markers.upload();
        const missed = rays.filter(ray => ray.segments.length === 0).length;
        const segments = rays.reduce((sum, ray) => sum + ray.segments.length, 0);
        status.textContent = `${number(rays.length)} rays, of which ${number(missed)} missed the object. `
            + `The others have ${number(segments)} segments inside, with ${number(reached)} points on them.`;
    };
    for (const slider of [rayCount, pointCount])
        slider.addEventListener("input", () => { raysChanged = true; });
    for (const box of [showOutside, showMesh])
        box.addEventListener("change", () => { markersChanged = true; });
    travelled.addEventListener("input", () => {
        setPlaying(false);
        markersChanged = true;
    });
    play.addEventListener("click", () => {
        if (!playing && Number(travelled.value) >= 1)
            travelled.value = "0";
        setPlaying(!playing);
    });
    const parameters = new URLSearchParams(location.search);
    for (const slider of [rayCount, pointCount]) {
        const value = Number(parameters.get(slider.id));
        if (value >= 1)
            slider.value = String(Math.log10(value));
    }
    turn.checked = parameters.has("turn") ? parameters.get("turn") === "1" : !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (turn.checked) {
        travelled.value = "0";
        setPlaying(true);
    }
    await menu.load(parameters.get("model") === "spot" ? "spot" : "bunny");
    stage.run(elapsed => {
        if (turn.checked)
            stage.turn(-0.3 * elapsed, 0);
        if (playing) {
            travelled.value = String(Math.min(1, Number(travelled.value) + elapsed / 5));
            markersChanged = true;
            if (Number(travelled.value) >= 1)
                setPlaying(false);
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
                if (showMesh.checked)
                    glass.draw(pass);
            });
        }
    });
}
function setPlaying(value) {
    playing = value;
    play.textContent = value ? "Pause" : "Play";
}
start().catch((error) => {
    status.textContent = error.message;
    document.body.classList.add("failed");
});

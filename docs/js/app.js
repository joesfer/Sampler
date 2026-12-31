import { Crossings } from "./crossings.js";
import { findHalfIn, sampleGrid } from "./gridSampler.js";
import { Markers } from "./markers.js";
import { fillHoles, fitInUnitCube, placeInUnitCube } from "./mesh.js";
import { ModelMenu } from "./modelMenu.js";
import { randomSequence } from "./random.js";
import { Stage } from "./stage.js";
import { Voxelizer } from "./voxelizer.js";
const maxPoints = 20_000;
const element = (id) => document.getElementById(id);
const steps = [...document.querySelectorAll('input[name="step"]')];
const resolution = element("resolution");
const cutaway = element("cutaway");
const drawn = element("drawn");
const drawnName = element("drawnName");
const play = element("play");
const turn = element("turn");
const close = element("fill");
const closeLabel = close.closest("label");
const rejected = element("rejected");
const rejectedLabel = rejected.closest("label");
const status = element("status");
const number = (value) => value.toLocaleString("en-GB");
const percent = (part, whole) => `${Math.round(100 * part / Math.max(1, whole))}%`;
let original;
let mesh;
let holes = 0;
let angle = 0;
let playing = false;
let gridChanged = true;
let markersChanged = true;
let counting = false;
let preparing = 0;
let attempts = [];
// The slider keeps its place in each step.
const progress = { fill: 1, sample: 0.5 };
const sampling = () => steps.find(step => step.checked).value === "sample";
async function start() {
    const stage = await Stage.create(element("view"), () => {
        status.textContent = "The browser stopped the GPU. Reload the page to start again.";
    });
    const voxelizer = new Voxelizer(stage);
    const markers = new Markers(stage);
    const useMesh = () => {
        const filled = fillHoles(original);
        holes = filled.holes;
        // Sampling needs a closed mesh.
        mesh = close.checked || sampling() ? filled.mesh : original;
        close.disabled = holes === 0;
        voxelizer.setMesh(mesh);
        gridChanged = true;
    };
    const useStep = () => {
        closeLabel.hidden = sampling();
        rejectedLabel.hidden = !sampling();
        drawnName.textContent = sampling() ? "Points" : "Triangles drawn";
        drawn.value = String(sampling() ? progress.sample : progress.fill);
        setPlaying(false);
        if (original)
            useMesh();
    };
    const menu = new ModelMenu(loaded => {
        original = loaded;
        useMesh();
    }, error => { status.textContent = error.message; });
    for (const step of steps)
        step.addEventListener("change", useStep);
    close.addEventListener("change", useMesh);
    resolution.addEventListener("change", () => { gridChanged = true; });
    const refresh = () => {
        progress[sampling() ? "sample" : "fill"] = Number(drawn.value);
        if (sampling())
            markersChanged = true;
        else
            gridChanged = true;
    };
    cutaway.addEventListener("input", () => { stage.changed = markersChanged = true; });
    rejected.addEventListener("change", () => { markersChanged = true; });
    drawn.addEventListener("input", () => { setPlaying(false); refresh(); });
    play.addEventListener("click", () => {
        if (!playing && Number(drawn.value) >= 1)
            drawn.value = "0";
        setPlaying(!playing);
    });
    const size = () => Number(resolution.value);
    const cut = () => Math.round(Number(cutaway.value) * size());
    const triangleCount = () => Math.round(Number(drawn.value) * mesh.triangles.length / 3);
    const count = async () => {
        if (counting)
            return;
        counting = true;
        const triangles = triangleCount();
        const { words, size } = await voxelizer.read();
        counting = false;
        if (sampling())
            return;
        let filled = 0;
        for (let bits of words) {
            bits -= (bits >>> 1) & 0x55555555;
            bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
            filled += Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
        }
        status.textContent = `${number(triangles)} triangles in one drawing pass. ${number(filled)} voxels filled out of ${number(size ** 3)}.`
            + (holes > 0 && !close.checked ? ` The mesh is open in ${holes === 1 ? "one place" : `${holes} places`}, so some rows are wrong.` : "");
    };
    /** Finds the state of every voxel, and draws enough points for the whole slider. */
    const prepareSamples = async () => {
        const turnNumber = ++preparing;
        attempts = [];
        const placed = placeInUnitCube(mesh, angle);
        const inside = await voxelizer.read();
        if (turnNumber !== preparing)
            return; // something changed in the meantime
        const halfIn = findHalfIn(placed, inside.size);
        voxelizer.setHalfIn(halfIn);
        attempts = sampleGrid(inside, halfIn, new Crossings(placed), maxPoints, randomSequence(1));
        markersChanged = true;
    };
    const placeMarkers = () => {
        const wanted = Math.round(maxPoints * Number(drawn.value) ** 2);
        const visibleFrom = cut() / size();
        let [kept, tested, tried] = [0, 0, 0];
        markers.clear();
        for (const attempt of attempts) {
            if (kept >= wanted)
                break;
            tried++;
            if (attempt.tested)
                tested++;
            if (attempt.kept)
                kept++;
            if (attempt.x < visibleFrom)
                continue; // hidden among the voxels
            if (attempt.kept)
                markers.dot(attempt, 0.0042, [0.1, 0.4, 0.66]);
            else if (rejected.checked)
                markers.cross(attempt, 0.0062, [0.85, 0.37, 0.01]);
        }
        markers.upload();
        if (attempts.length > 0) {
            status.textContent = kept === 0 ? "No points yet."
                : `${number(kept)} points inside. ${number(tried - kept)} landed outside and were thrown away (${percent(tried - kept, tried)}). `
                    + `Only the points in half-in voxels needed a ray (${percent(tested, tried)}).`;
        }
    };
    const parameters = new URLSearchParams(location.search);
    if (parameters.get("step") === "sample")
        steps.forEach(step => { step.checked = step.value === "sample"; });
    if ([...resolution.options].some(option => option.value === parameters.get("size")))
        resolution.value = parameters.get("size");
    if (parameters.has("cut"))
        cutaway.value = parameters.get("cut");
    turn.checked = parameters.has("turn") ? parameters.get("turn") === "1" : !matchMedia("(prefers-reduced-motion: reduce)").matches;
    close.checked = parameters.get("fill") !== "0";
    useStep();
    await menu.load(parameters.get("model") === "spot" ? "spot" : "bunny");
    Object.assign(window, { demo: { voxelizer, mesh: () => mesh, angle: () => angle } }); // for the tests
    stage.run(elapsed => {
        if (turn.checked && sampling()) {
            stage.turn(-0.35 * elapsed, 0); // the points belong to this grid, so everything turns together
        }
        else if (turn.checked) {
            angle += 0.5 * elapsed;
            gridChanged = true;
        }
        if (playing) {
            drawn.value = String(Math.min(1, Number(drawn.value) + elapsed / 8));
            refresh();
            if (Number(drawn.value) >= 1)
                setPlaying(false);
        }
        if (gridChanged) {
            gridChanged = false;
            stage.changed = true;
            voxelizer.voxelize(size(), fitInUnitCube(mesh, angle), sampling() ? mesh.triangles.length / 3 : triangleCount());
            voxelizer.setHalfIn(undefined);
            if (sampling())
                prepareSamples();
            else
                count();
        }
        if (markersChanged && sampling()) {
            markersChanged = false;
            placeMarkers();
        }
        if (stage.changed) {
            stage.draw(pass => {
                voxelizer.draw(pass, cut());
                if (sampling())
                    markers.draw(pass);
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

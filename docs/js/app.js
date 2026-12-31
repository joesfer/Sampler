import { fillHoles, fitInUnitCube, parseObj } from "./mesh.js";
import { Voxelizer } from "./voxelizer.js";
const element = (id) => document.getElementById(id);
const canvas = element("view");
const modelSelect = element("model");
const modelFile = element("modelFile");
const resolution = element("resolution");
const cutaway = element("cutaway");
const drawn = element("drawn");
const play = element("play");
const turn = element("turn");
const fill = element("fill");
const status = element("status");
const camera = { yaw: 0.65, pitch: 0.35 };
let original;
let mesh;
let holes = 0;
let modelName = "bunny";
let angle = 0;
let playing = false;
let visible = true;
let gridChanged = true;
let viewChanged = true;
let counting = false;
let gpuBusy = false;
let lastFrame = 0;
async function start() {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter)
        throw new Error("This demo needs WebGPU, and this browser doesn't offer it.");
    const device = await adapter.requestDevice();
    const voxelizer = new Voxelizer(device, canvas);
    device.lost.then(info => {
        if (info.reason !== "destroyed")
            status.textContent = "The browser stopped the GPU. Reload the page to start again.";
    });
    const useMesh = () => {
        const filled = fillHoles(original);
        holes = filled.holes;
        mesh = fill.checked ? filled.mesh : original;
        fill.disabled = holes === 0;
        voxelizer.setMesh(mesh);
        gridChanged = true;
    };
    const load = async (name) => {
        const response = await fetch(`models/${name}.obj`);
        if (!response.ok)
            throw new Error(`The model didn't load (${response.status}).`);
        original = parseObj(await response.text());
        modelName = name;
        useMesh();
    };
    const attempt = (work) => work.catch((error) => {
        status.textContent = error.message;
        modelSelect.value = modelName;
    });
    modelSelect.addEventListener("change", () => {
        if (modelSelect.value === "open") {
            modelSelect.value = modelName;
            modelFile.click();
        }
        else {
            attempt(load(modelSelect.value));
        }
    });
    modelFile.addEventListener("change", () => {
        const file = modelFile.files?.[0];
        modelFile.value = "";
        if (!file)
            return;
        attempt(file.text().then(text => {
            original = parseObj(text);
            if (!modelSelect.querySelector('[value="file"]'))
                modelSelect.add(new Option("", "file"), modelSelect.options.length - 1);
            modelSelect.querySelector('[value="file"]').textContent = file.name;
            modelSelect.value = modelName = "file";
            useMesh();
        }));
    });
    fill.addEventListener("change", useMesh);
    resolution.addEventListener("change", () => { gridChanged = true; });
    cutaway.addEventListener("input", () => { viewChanged = true; });
    drawn.addEventListener("input", () => { setPlaying(false); gridChanged = true; });
    play.addEventListener("click", () => {
        if (!playing && Number(drawn.value) >= 1)
            drawn.value = "0";
        setPlaying(!playing);
    });
    const count = async () => {
        if (counting)
            return;
        counting = true;
        const size = Number(resolution.value);
        const triangles = triangleCount();
        const rows = await voxelizer.readRows();
        let filled = 0;
        for (let bits of rows) {
            bits -= (bits >>> 1) & 0x55555555;
            bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
            filled += Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
        }
        const number = (value) => value.toLocaleString("en-GB");
        status.textContent = `${number(triangles)} triangles in one drawing pass. ${number(filled)} voxels filled out of ${number(size ** 3)}.`
            + (holes > 0 && !fill.checked ? ` The mesh is open in ${holes === 1 ? "one place" : `${holes} places`}, so some rows are wrong.` : "");
        counting = false;
    };
    const triangleCount = () => Math.round(Number(drawn.value) * mesh.triangles.length / 3);
    const frame = (time) => {
        requestAnimationFrame(frame);
        const elapsed = Math.min(0.1, (time - lastFrame) / 1000);
        lastFrame = time;
        if (!visible || !mesh || gpuBusy)
            return;
        if (turn.checked) {
            angle += 0.5 * elapsed;
            gridChanged = true;
        }
        if (playing) {
            drawn.value = String(Math.min(1, Number(drawn.value) + elapsed / 8));
            gridChanged = true;
            if (Number(drawn.value) >= 1)
                setPlaying(false);
        }
        const size = Number(resolution.value);
        if (gridChanged) {
            voxelizer.voxelize(size, fitInUnitCube(mesh, angle), triangleCount());
            count();
        }
        if (gridChanged || viewChanged)
            voxelizer.draw(camera, Math.max(1, Math.round(Number(cutaway.value) * size)));
        if (gridChanged || viewChanged) {
            // Don't queue up work faster than the GPU finishes it.
            gpuBusy = true;
            device.queue.onSubmittedWorkDone().then(() => { gpuBusy = false; });
        }
        gridChanged = viewChanged = false;
    };
    new ResizeObserver(() => {
        const scale = Math.min(devicePixelRatio, 2);
        canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
        canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
        viewChanged = true;
    }).observe(canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
    const parameters = new URLSearchParams(location.search);
    if (["bunny", "spot"].includes(parameters.get("model") ?? ""))
        modelSelect.value = parameters.get("model");
    if ([...resolution.options].some(option => option.value === parameters.get("size")))
        resolution.value = parameters.get("size");
    if (parameters.has("cut"))
        cutaway.value = parameters.get("cut");
    turn.checked = parameters.has("turn") ? parameters.get("turn") === "1" : !matchMedia("(prefers-reduced-motion: reduce)").matches;
    fill.checked = parameters.get("fill") !== "0";
    await load(modelSelect.value);
    Object.assign(window, { demo: { voxelizer, mesh: () => mesh, angle: () => angle } }); // for the tests
    requestAnimationFrame(frame);
}
function setPlaying(value) {
    playing = value;
    play.textContent = value ? "Pause" : "Play";
}
function rotate(x, y) {
    camera.yaw -= x;
    camera.pitch = Math.max(-1.5, Math.min(1.5, camera.pitch + y));
    viewChanged = true;
}
canvas.addEventListener("pointerdown", event => canvas.setPointerCapture(event.pointerId));
canvas.addEventListener("pointermove", event => {
    if (canvas.hasPointerCapture(event.pointerId) && event.isPrimary)
        rotate(event.movementX * 0.008, event.movementY * 0.008);
});
canvas.addEventListener("keydown", event => {
    const step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[event.key];
    if (!step)
        return;
    event.preventDefault();
    rotate(...step);
});
start().catch((error) => {
    status.textContent = error.message;
    document.body.classList.add("failed");
});

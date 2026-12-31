const eyeDistance = 3.2;
/** Shared by all the shaders that draw to the screen. */
export const cameraShader = /* wgsl */ `
struct Camera {
  right: vec4f,   // right.w and up.w: half the width and height of the picture
  up: vec4f,
  forward: vec4f, // forward.w: width of a pixel at distance 1
}
const eyeDistance = ${eyeDistance};

fn eyePosition(camera: Camera) -> vec3f { return vec3f(0.5) - eyeDistance * camera.forward.xyz; }

// Maps the distance along the view direction to the depth buffer.
fn toDepth(distance: f32) -> f32 { return (distance - eyeDistance + 2) / 4; }

fn project(camera: Camera, p: vec3f) -> vec4f {
  let v = p - eyePosition(camera);
  let distance = dot(v, camera.forward.xyz);
  let screen = vec2f(dot(v, camera.right.xyz) / camera.right.w, dot(v, camera.up.xyz) / camera.up.w);
  return vec4f(screen * eyeDistance, toDepth(distance) * distance, distance);
}
`;
/** The canvas, and a camera around the unit cube that turns when the canvas is dragged. */
export class Stage {
    device;
    format = navigator.gpu.getPreferredCanvasFormat();
    camera;
    yaw = 0.65;
    pitch = 0.35;
    /** Set when the picture has to be drawn again. */
    changed = true;
    canvas;
    context;
    depth;
    visible = true;
    busy = false;
    constructor(device, canvas) {
        this.device = device;
        this.canvas = canvas;
        this.context = canvas.getContext("webgpu");
        this.context.configure({ device, format: this.format });
        this.camera = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        new ResizeObserver(() => {
            const scale = Math.min(devicePixelRatio, 2);
            canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
            canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
            this.changed = true;
        }).observe(canvas);
        new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; }).observe(canvas);
        canvas.addEventListener("pointerdown", event => canvas.setPointerCapture(event.pointerId));
        canvas.addEventListener("pointermove", event => {
            if (canvas.hasPointerCapture(event.pointerId) && event.isPrimary)
                this.turn(-event.movementX * 0.008, event.movementY * 0.008);
        });
        canvas.addEventListener("keydown", event => {
            const steps = { ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
            const step = steps[event.key];
            if (!step)
                return;
            event.preventDefault();
            this.turn(...step);
        });
    }
    static async create(canvas, onLost) {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter)
            throw new Error("This demo needs WebGPU, and this browser doesn't offer it.");
        const device = await adapter.requestDevice();
        device.lost.then(onLost);
        return new Stage(device, canvas);
    }
    turn(yaw, pitch) {
        this.yaw += yaw;
        this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + pitch));
        this.changed = true;
    }
    /** Calls `update` before each frame, while the canvas is on screen and the GPU keeps up. */
    run(update) {
        let last = 0;
        const frame = (time) => {
            requestAnimationFrame(frame);
            const elapsed = Math.min(0.1, (time - last) / 1000);
            last = time;
            if (!this.visible || this.busy)
                return;
            update(elapsed);
            this.busy = true;
            this.device.queue.onSubmittedWorkDone().then(() => { this.busy = false; });
        };
        requestAnimationFrame(frame);
    }
    /** Draws one picture, with depth. */
    draw(contents) {
        const target = this.context.getCurrentTexture();
        const { width, height } = target;
        if (this.depth?.width !== width || this.depth.height !== height) {
            this.depth?.destroy();
            this.depth = this.device.createTexture({ size: [width, height], format: "depth24plus", usage: GPUTextureUsage.RENDER_ATTACHMENT });
        }
        const [sy, cy, sp, cp] = [Math.sin(this.yaw), Math.cos(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch)];
        const halfHeight = 0.66 * Math.max(1, height / width);
        this.device.queue.writeBuffer(this.camera, 0, new Float32Array([
            cy, 0, -sy, halfHeight * width / height,
            -sy * sp, cp, -cy * sp, halfHeight,
            -sy * cp, -sp, -cy * cp, 2 * halfHeight / (eyeDistance * height),
        ]));
        const encoder = this.device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: target.createView(), clearValue: [0.93, 0.93, 0.92, 1], loadOp: "clear", storeOp: "store" }],
            depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard" },
        });
        contents(pass);
        pass.end();
        this.device.queue.submit([encoder.finish()]);
        this.changed = false;
    }
}

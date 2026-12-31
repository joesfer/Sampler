import { cameraShader } from "./stage.js";
const shader = cameraShader + /* wgsl */ `
@group(0) @binding(0) var<uniform> camera: Camera;

struct Marker {
  @location(0) start: vec3f,
  @location(1) size: f32,  // half the width
  @location(2) end: vec3f, // only for lines
  @location(3) colour: vec3f,
  @location(4) shape: f32, // 0: line, 1: dot, 2: cross, 3: ring
}
struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) colour: vec3f,
  @location(2) @interpolate(flat) shape: f32,
}

@vertex fn vertexMain(@builtin(vertex_index) i: u32, marker: Marker) -> Fragment {
  let uv = vec2f(f32(i & 1), f32(i >> 1)) * 2 - 1;
  let size = max(marker.size, 0.5 * eyeDistance * camera.forward.w); // at least a pixel wide
  var p: vec3f;
  if (marker.shape > 0) {
    p = marker.start + size * (uv.x * camera.right.xyz + uv.y * camera.up.xyz);
  } else {
    // A flat ribbon that faces the camera.
    let middle = select(marker.start, marker.end, uv.y > 0);
    let across = cross(marker.end - marker.start, middle - eyePosition(camera));
    p = middle + size * uv.x * across / max(length(across), 1e-9);
  }
  return Fragment(project(camera, p), uv, marker.colour, marker.shape);
}

@fragment fn fragmentMain(in: Fragment) -> @location(0) vec4f {
  var shade = 1.0;
  if (in.shape == 1) {
    let r = dot(in.uv, in.uv);
    if (r > 1) { discard; }
    shade = 0.72 + 0.28 * sqrt(1 - r); // a hint of a sphere
  }
  if (in.shape == 2 && abs(abs(in.uv.x) - abs(in.uv.y)) > 0.38) { discard; }
  if (in.shape == 3) {
    let r = dot(in.uv, in.uv);
    if (r > 1) { discard; }
    if (r < 0.36) { return vec4f(1); }
  }
  return vec4f(in.colour * shade, 1);
}
`;
const floatsPerMarker = 11;
/** A list of lines and points. */
export class Markers {
    stage;
    pipeline;
    bindings;
    buffer;
    data = [];
    constructor(stage) {
        this.stage = stage;
        const module = stage.device.createShaderModule({ code: shader });
        this.pipeline = stage.device.createRenderPipeline({
            layout: "auto",
            vertex: {
                module,
                buffers: [{
                        arrayStride: 4 * floatsPerMarker,
                        stepMode: "instance",
                        attributes: [
                            { shaderLocation: 0, offset: 0, format: "float32x3" },
                            { shaderLocation: 1, offset: 12, format: "float32" },
                            { shaderLocation: 2, offset: 16, format: "float32x3" },
                            { shaderLocation: 3, offset: 28, format: "float32x3" },
                            { shaderLocation: 4, offset: 40, format: "float32" },
                        ],
                    }],
            },
            fragment: { module, targets: [{ format: stage.format }] },
            primitive: { topology: "triangle-strip" },
            depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
        });
        this.bindings = stage.device.createBindGroup({
            layout: this.pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: stage.camera } }],
        });
    }
    clear() {
        this.data = [];
    }
    line(from, to, size, colour) {
        this.data.push(from.x, from.y, from.z, size, to.x, to.y, to.z, ...colour, 0);
    }
    dot(p, size, colour) {
        this.point(p, size, colour, 1);
    }
    cross(p, size, colour) {
        this.point(p, size, colour, 2);
    }
    ring(p, size, colour) {
        this.point(p, size, colour, 3);
    }
    point(p, size, colour, shape) {
        this.data.push(p.x, p.y, p.z, size, 0, 0, 0, ...colour, shape);
    }
    /** Sends the list to the GPU. */
    upload() {
        const data = new Float32Array(this.data);
        if (!this.buffer || this.buffer.size < data.byteLength) {
            this.buffer?.destroy();
            this.buffer = this.stage.device.createBuffer({
                size: Math.max(4 * floatsPerMarker, 2 * data.byteLength),
                usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
            });
        }
        this.stage.device.queue.writeBuffer(this.buffer, 0, data);
        this.stage.changed = true;
    }
    draw(pass) {
        if (!this.buffer || this.data.length === 0)
            return;
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindings);
        pass.setVertexBuffer(0, this.buffer);
        pass.draw(4, this.data.length / floatsPerMarker);
    }
}

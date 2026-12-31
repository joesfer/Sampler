import { cameraShader } from "./stage.js";
const shader = cameraShader + /* wgsl */ `
@group(0) @binding(0) var<uniform> camera: Camera;

struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
}

@vertex fn vertexMain(@location(0) p: vec3f) -> Fragment { return Fragment(project(camera, p), p); }

// Clear when seen face on, and darker towards the outline.
@fragment fn fragmentMain(in: Fragment) -> @location(0) vec4f {
  let normal = normalize(cross(dpdx(in.world), dpdy(in.world)));
  let facing = abs(dot(normal, normalize(in.world - eyePosition(camera))));
  return vec4f(0.28, 0.38, 0.47, 0.06 + 0.4 * pow(1 - facing, 2.5));
}
`;
/** Draws a mesh as if it was made of glass. */
export class GlassMesh {
    stage;
    pipeline;
    bindings;
    vertices;
    indices;
    constructor(stage) {
        this.stage = stage;
        const module = stage.device.createShaderModule({ code: shader });
        this.pipeline = stage.device.createRenderPipeline({
            layout: "auto",
            vertex: { module, buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] }] },
            fragment: {
                module,
                targets: [{
                        format: stage.format,
                        blend: {
                            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
                            alpha: { srcFactor: "zero", dstFactor: "one" },
                        },
                    }],
            },
            depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less" },
        });
        this.bindings = stage.device.createBindGroup({
            layout: this.pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: stage.camera } }],
        });
    }
    setMesh(mesh) {
        this.vertices?.destroy();
        this.indices?.destroy();
        this.vertices = createBuffer(this.stage.device, mesh.positions, GPUBufferUsage.VERTEX);
        this.indices = createBuffer(this.stage.device, mesh.triangles, GPUBufferUsage.INDEX);
        this.stage.changed = true;
    }
    draw(pass) {
        if (!this.vertices || !this.indices)
            return;
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindings);
        pass.setVertexBuffer(0, this.vertices);
        pass.setIndexBuffer(this.indices, "uint32");
        pass.drawIndexed(this.indices.size / 4);
    }
}
export function createBuffer(device, data, usage) {
    const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
}

import { drawShader, voxelizeShader } from "./shaders.js";
const maxSize = 256;
/** Voxelizes a mesh on the GPU and draws the resulting grid. */
export class Voxelizer {
    voxelizePipeline;
    drawPipeline;
    rows;
    gridUniforms;
    viewUniforms;
    voxelizeBindings;
    drawBindings;
    target;
    vertices;
    indices;
    size = 0;
    device;
    context;
    constructor(device, canvas) {
        this.device = device;
        this.context = canvas.getContext("webgpu");
        const format = navigator.gpu.getPreferredCanvasFormat();
        this.context.configure({ device, format });
        const voxelizeModule = device.createShaderModule({ code: voxelizeShader });
        this.voxelizePipeline = device.createRenderPipeline({
            layout: "auto",
            vertex: {
                module: voxelizeModule,
                buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] }],
            },
            // A pass needs a target, but nothing is written to it: the result goes to the buffer.
            fragment: { module: voxelizeModule, targets: [{ format: "r8unorm", writeMask: 0 }] },
            // Every surface has to count, so back faces are kept and there is no depth test.
            primitive: { topology: "triangle-list", cullMode: "none" },
        });
        const drawModule = device.createShaderModule({ code: drawShader });
        this.drawPipeline = device.createRenderPipeline({
            layout: "auto",
            vertex: { module: drawModule },
            fragment: { module: drawModule, targets: [{ format }] },
        });
        this.rows = device.createBuffer({
            size: maxSize ** 3 / 8,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        });
        const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
        this.gridUniforms = device.createBuffer({ size: 80, usage: uniform });
        this.viewUniforms = device.createBuffer({ size: 64, usage: uniform });
        const bind = (pipeline, uniforms) => device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: uniforms } }, { binding: 1, resource: { buffer: this.rows } }],
        });
        this.voxelizeBindings = bind(this.voxelizePipeline, this.gridUniforms);
        this.drawBindings = bind(this.drawPipeline, this.viewUniforms);
    }
    setMesh(mesh) {
        const upload = (data, usage) => {
            const buffer = this.device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
            this.device.queue.writeBuffer(buffer, 0, data);
            return buffer;
        };
        this.vertices?.destroy();
        this.indices?.destroy();
        this.vertices = upload(mesh.positions, GPUBufferUsage.VERTEX);
        this.indices = upload(mesh.triangles, GPUBufferUsage.INDEX);
    }
    get wordsPerRow() {
        return Math.ceil(this.size / 32);
    }
    /** Fills the grid from the first `triangleCount` triangles. */
    voxelize(size, toUnitCube, triangleCount) {
        if (size !== this.size) {
            this.size = size;
            this.target?.destroy();
            this.target = this.device.createTexture({
                size: [size, size],
                format: "r8unorm",
                usage: GPUTextureUsage.RENDER_ATTACHMENT,
            });
        }
        this.device.queue.writeBuffer(this.gridUniforms, 0, toUnitCube);
        this.device.queue.writeBuffer(this.gridUniforms, 64, new Uint32Array([size, this.wordsPerRow]));
        const encoder = this.device.createCommandEncoder();
        encoder.clearBuffer(this.rows);
        const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: this.target.createView(), loadOp: "clear", storeOp: "discard" }],
        });
        pass.setPipeline(this.voxelizePipeline);
        pass.setBindGroup(0, this.voxelizeBindings);
        pass.setVertexBuffer(0, this.vertices);
        pass.setIndexBuffer(this.indices, "uint32");
        pass.drawIndexed(3 * triangleCount);
        pass.end();
        this.device.queue.submit([encoder.finish()]);
    }
    /** Draws the grid, leaving out the voxels from `cut` onwards along x. */
    draw(camera, cut, target = this.context.getCurrentTexture()) {
        const { width, height } = target;
        const [sy, cy, sp, cp] = [Math.sin(camera.yaw), Math.cos(camera.yaw), Math.sin(camera.pitch), Math.cos(camera.pitch)];
        const half = 0.62;
        const halfHeight = half * Math.max(1, height / width);
        const data = new ArrayBuffer(64);
        new Float32Array(data).set([
            cy, 0, -sy, halfHeight * width / height,
            -sy * sp, cp, -cy * sp, halfHeight,
            -sy * cp, -sp, -cy * cp, 2 * halfHeight / (3.2 * height),
        ]);
        new Uint32Array(data, 48).set([this.size, this.wordsPerRow, cut]);
        this.device.queue.writeBuffer(this.viewUniforms, 0, data);
        const encoder = this.device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store" }],
        });
        pass.setPipeline(this.drawPipeline);
        pass.setBindGroup(0, this.drawBindings);
        pass.draw(3);
        pass.end();
        this.device.queue.submit([encoder.finish()]);
    }
    /** Copies the grid back from the GPU: one bit per voxel, going up, for each pixel from the top left. */
    async readRows() {
        const bytes = this.size ** 2 * this.wordsPerRow * 4;
        const copy = this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        const encoder = this.device.createCommandEncoder();
        encoder.copyBufferToBuffer(this.rows, 0, copy, 0, bytes);
        this.device.queue.submit([encoder.finish()]);
        await copy.mapAsync(GPUMapMode.READ);
        const rows = new Uint32Array(copy.getMappedRange().slice(0));
        copy.destroy();
        // The last word of each row has unused bits if the grid is smaller than 32.
        return this.size < 32 ? rows.map(word => word & (2 ** this.size - 1)) : rows;
    }
}

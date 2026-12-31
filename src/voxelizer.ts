import { createBuffer } from "./glassMesh.ts";
import { VoxelSet } from "./gridSampler.ts";
import type { Mesh } from "./mesh.ts";
import { drawShader, voxelizeShader } from "./shaders.ts";
import type { Stage } from "./stage.ts";

const maxSize = 256;

/** Voxelizes a mesh on the GPU and draws the resulting grid. */
export class Voxelizer {
	private readonly voxelizePipeline: GPURenderPipeline;
	private readonly drawPipeline: GPURenderPipeline;
	private readonly rows: GPUBuffer;
	private readonly halfInRows: GPUBuffer;
	private readonly gridUniforms: GPUBuffer;
	private readonly viewUniforms: GPUBuffer;
	private readonly voxelizeBindings: GPUBindGroup;
	private readonly drawBindings: GPUBindGroup;
	private target: GPUTexture | undefined;
	private vertices: GPUBuffer | undefined;
	private indices: GPUBuffer | undefined;
	private size = 0;
	private showHalfIn = false;
	private readonly device: GPUDevice;

	constructor(stage: Stage) {
		const { device } = stage;
		this.device = device;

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
			fragment: { module: drawModule, targets: [{ format: stage.format }] },
			depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
		});

		const buffer = (size: number, usage: number) => device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
		this.rows = buffer(maxSize ** 3 / 8, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
		this.halfInRows = buffer(maxSize ** 3 / 8, GPUBufferUsage.STORAGE);
		this.gridUniforms = buffer(80, GPUBufferUsage.UNIFORM);
		this.viewUniforms = buffer(16, GPUBufferUsage.UNIFORM);
		const bind = (pipeline: GPURenderPipeline, buffers: GPUBuffer[]) => device.createBindGroup({
			layout: pipeline.getBindGroupLayout(0),
			entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
		});
		this.voxelizeBindings = bind(this.voxelizePipeline, [this.gridUniforms, this.rows]);
		this.drawBindings = bind(this.drawPipeline, [stage.camera, this.viewUniforms, this.rows, this.halfInRows]);
	}

	setMesh(mesh: Mesh): void {
		this.vertices?.destroy();
		this.indices?.destroy();
		this.vertices = createBuffer(this.device, mesh.positions, GPUBufferUsage.VERTEX);
		this.indices = createBuffer(this.device, mesh.triangles, GPUBufferUsage.INDEX);
	}

	private get wordsPerRow(): number {
		return Math.ceil(this.size / 32);
	}

	/** Fills the grid from the first `triangleCount` triangles. */
	voxelize(size: number, toUnitCube: Float32Array<ArrayBuffer>, triangleCount: number): void {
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
			colorAttachments: [{ view: this.target!.createView(), loadOp: "clear", storeOp: "discard" }],
		});
		pass.setPipeline(this.voxelizePipeline);
		pass.setBindGroup(0, this.voxelizeBindings);
		pass.setVertexBuffer(0, this.vertices!);
		pass.setIndexBuffer(this.indices!, "uint32");
		pass.drawIndexed(3 * triangleCount);
		pass.end();
		this.device.queue.submit([encoder.finish()]);
	}

	/** Chooses which voxels are drawn as half-in, or none. */
	setHalfIn(halfIn: VoxelSet | undefined): void {
		this.showHalfIn = halfIn !== undefined;
		if (halfIn) this.device.queue.writeBuffer(this.halfInRows, 0, halfIn.words);
	}

	/** Draws the grid, leaving out the voxels from `cut` onwards along x. */
	draw(pass: GPURenderPassEncoder, cut: number): void {
		if (cut === 0) return;
		this.device.queue.writeBuffer(this.viewUniforms, 0, new Uint32Array([this.size, this.wordsPerRow, cut, Number(this.showHalfIn)]));
		pass.setPipeline(this.drawPipeline);
		pass.setBindGroup(0, this.drawBindings);
		pass.draw(3);
	}

	/** Copies the grid back from the GPU: one bit per voxel. */
	async read(): Promise<VoxelSet> {
		const { size } = this;
		const bytes = this.size ** 2 * this.wordsPerRow * 4;
		const copy = this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
		const encoder = this.device.createCommandEncoder();
		encoder.copyBufferToBuffer(this.rows, 0, copy, 0, bytes);
		this.device.queue.submit([encoder.finish()]);
		await copy.mapAsync(GPUMapMode.READ);
		const rows = new Uint32Array(copy.getMappedRange().slice(0));
		copy.destroy();
		// The last word of each row has unused bits if the grid is smaller than 32.
		return new VoxelSet(size, size < 32 ? rows.map(word => word & (2 ** size - 1)) : rows);
	}
}

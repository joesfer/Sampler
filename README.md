# Sampling the volume of a mesh

Two WebGPU demos that place points evenly inside a triangle mesh:

- [Voxels](https://joesfer.github.io/Sampler/): fills a grid by drawing the mesh once. Every pixel is a row of voxels, with one bit per voxel, and every triangle flips the bits of all the voxels behind it. The bits that end up set are inside the mesh. Then it picks voxels at random, places a point in each, and throws away the points that fall outside.
- [Rays](https://joesfer.github.io/Sampler/rays.html): shoots parallel rays through the mesh, and places points on the parts of each ray that are inside.

Both are explained in [Sampling the Volume of a Mesh](https://publish.obsidian.md/joesfer/sampling-the-volume-of-a-mesh). The drawing pass is by Elmar Eisemann and Xavier Décoret, [*Single-Pass GPU Solid Voxelization for Real-Time Applications*](https://publications.graphics.tudelft.nl/papers/617) (2008).

## Running it

`npm install`, `npm run build`, then `npm start` and open http://localhost:8000. It needs a browser with WebGPU.

The sampling, which doesn't depend on the browser:

- `src/crossings.ts`: where a ray crosses the mesh, and whether a point is inside.
- `src/raySampler.ts`: parallel rays, and the points on their segments.
- `src/gridSampler.ts`: the voxels that the surface goes through, and the points in the grid.
- `src/mesh.ts`: reads OBJ files, closes open meshes and places the mesh in the grid.

The GPU and the pages:

- `src/shaders.ts`: the voxelization shader, and the one that draws the grid.
- `src/voxelizer.ts`: buffers, pipelines and passes for the grid.
- `src/stage.ts`, `src/markers.ts`, `src/glassMesh.ts`: the camera, the points and lines, and the see-through mesh.
- `src/app.ts`, `src/raysApp.ts`, `src/modelMenu.ts`: the pages.

`npm test` checks that the points are inside and evenly spread. `test/check.py` compares the GPU grid with a CPU version, in headless Chrome.

## Embedding it

```html
<iframe src="https://joesfer.github.io/Sampler/?size=64" width="100%" height="680"
	sandbox="allow-scripts allow-same-origin allow-forms"></iframe>
```

Parameters: `step=fill|sample`, `model=bunny|spot`, `size=16|32|64|128|256`, `cut=0..1`, `turn=0|1`, `fill=0|1`.

`rays.html` takes `model`, `turn`, `rays` (up to 2,500) and `points` (up to 15,000).

## License

[MIT](LICENSE.txt). Copyright (c) 2012, Jose Esteve.

The models in `docs/models/` have their own terms:

- `bunny.obj` is the Stanford Bunny, simplified, from the [Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/). It is free to use for research and to redistribute, with credit to the Stanford Computer Graphics Laboratory, but not for commercial purposes without their permission.
- `spot.obj` is [Spot](https://www.cs.cmu.edu/~kmcrane/Projects/ModelRepository/), by Keenan Crane, in the public domain (CC0).

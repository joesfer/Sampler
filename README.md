# Solid voxelization on the GPU

Fills a closed triangle mesh with voxels by drawing it once with WebGPU. Every pixel is a row of voxels, with one bit per voxel, and every triangle flips the bits of all the voxels behind it. The bits that end up set are inside the mesh. The method is by Elmar Eisemann and Xavier Décoret, [*Single-Pass GPU Solid Voxelization for Real-Time Applications*](https://publications.graphics.tudelft.nl/papers/617) (2008).

It's explained in [Sampling the Volume of a Mesh](https://publish.obsidian.md/joesfer/sampling-the-volume-of-a-mesh).

## Running it

`npm install`, `npm run build`, then `npm start` and open http://localhost:8000. It needs a browser with WebGPU.

- `src/shaders.ts`: the voxelization shader, and the one that draws the grid.
- `src/voxelizer.ts`: buffers, pipelines and passes.
- `src/mesh.ts`: reads OBJ files, closes open meshes and places the mesh in the grid.
- `src/app.ts`: the page.
- `test/check.py`: compares the grid with a CPU version, in headless Chrome.

## Embedding it

```html
<iframe src="https://joesfer.github.io/Sampler/?size=64" width="100%" height="680"
	sandbox="allow-scripts allow-same-origin allow-forms"></iframe>
```

Parameters: `model=bunny|spot`, `size=16|32|64|128|256`, `cut=0..1`, `turn=0|1`, `fill=0|1`.

## License

[MIT](LICENSE.txt). Copyright (c) 2012, Jose Esteve.

The models in `docs/models/` have their own terms:

- `bunny.obj` is the Stanford Bunny, simplified, from the [Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/). It is free to use for research and to redistribute, with credit to the Stanford Computer Graphics Laboratory, but not for commercial purposes without their permission.
- `spot.obj` is [Spot](https://www.cs.cmu.edu/~kmcrane/Projects/ModelRepository/), by Keenan Crane, in the public domain (CC0).

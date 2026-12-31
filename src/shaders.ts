import { cameraShader } from "./stage.ts";

/**
 * Fills the grid by drawing the mesh once.
 * Every pixel is a row of voxels, stored as one bit per voxel. Each triangle flips
 * the bits of all the voxels behind it, so the bits that end up set are inside.
 */
export const voxelizeShader = /* wgsl */ `
struct Grid {
  toUnitCube: mat4x4f, // places the mesh in the unit cube, seen from below
  size: u32,           // voxels along each side
  wordsPerRow: u32,    // 32 voxels per word
}
@group(0) @binding(0) var<uniform> grid: Grid;
@group(0) @binding(1) var<storage, read_write> rows: array<atomic<u32>>;

struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) depth: f32, // in voxels from the front of the grid
}

@vertex fn vertexMain(@location(0) vertex: vec3f) -> Fragment {
  let p = (grid.toUnitCube * vec4f(vertex, 1)).xyz;
  return Fragment(vec4f(2 * p.xy - 1, p.z, 1), p.z * f32(grid.size));
}

@fragment fn fragmentMain(in: Fragment) -> @location(0) vec4f {
  let pixel = vec2u(in.position.xy);
  let row = (pixel.y * grid.size + pixel.x) * grid.wordsPerRow;
  // The first voxel in this row whose centre lies behind the surface.
  let first = i32(ceil(in.depth - 0.5));
  for (var word = 0; word < i32(grid.wordsPerRow); word++) {
    let skip = clamp(first - 32 * word, 0, 32); // bits in front of it
    if (skip < 32) {
      atomicXor(&rows[row + u32(word)], 0xffffffffu << u32(skip));
    }
  }
  return vec4f();
}
`;

/** Draws the grid by walking a ray through it, one voxel at a time. */
export const drawShader = cameraShader + /* wgsl */ `
struct View {
  size: u32,
  wordsPerRow: u32,
  cut: u32,        // voxels from this x onwards are hidden
  showHalfIn: u32, // 1: also draw the voxels that the surface goes through
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<uniform> view: View;
@group(0) @binding(2) var<storage, read> rows: array<u32>;
@group(0) @binding(3) var<storage, read> halfInRows: array<u32>;

struct Fragment {
  @builtin(position) position: vec4f,
  @location(0) screen: vec2f,
}

@vertex fn vertexMain(@builtin(vertex_index) i: u32) -> Fragment {
  let p = vec2f(f32(i & 1) * 4 - 1, f32(i >> 1) * 4 - 1); // one triangle over the whole picture
  return Fragment(vec4f(p, 0, 1), p);
}

struct Voxel { filled: bool, halfIn: bool }

fn getVoxel(v: vec3i) -> Voxel {
  let n = i32(view.size);
  if (any(v < vec3i(0)) || any(v >= vec3i(i32(view.cut), n, n))) { return Voxel(false, false); }
  let row = u32((n - 1 - v.z) * n + v.x) * view.wordsPerRow; // pixels count from the top
  let word = row + u32(v.y >> 5);
  let bit = u32(v.y & 31);
  let halfIn = view.showHalfIn == 1 && ((halfInRows[word] >> bit) & 1) == 1;
  return Voxel(halfIn || ((rows[word] >> bit) & 1) == 1, halfIn);
}

fn isFilled(v: vec3i) -> bool { return getVoxel(v).filled; }

// How open the corner of a face is, from the three voxels that touch it.
fn openness(v: vec3i, a: vec3i, b: vec3i) -> f32 {
  let sideA = isFilled(v + a);
  let sideB = isFilled(v + b);
  if (sideA && sideB) { return 0; }
  return 1 - (f32(sideA) + f32(sideB) + f32(isFilled(v + a + b))) / 3;
}

struct Output {
  @location(0) colour: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment fn fragmentMain(in: Fragment) -> Output {
  let n = f32(view.size);
  let eye = eyePosition(camera) * n;
  var ray = normalize(camera.forward.xyz * eyeDistance + in.screen.x * camera.right.w * camera.right.xyz + in.screen.y * camera.up.w * camera.up.xyz);
  ray = select(ray, vec3f(1e-6), abs(ray) < vec3f(1e-6));

  // Where the ray enters and leaves the visible part of the grid.
  let t0 = -eye / ray;
  let t1 = (vec3f(f32(view.cut), n, n) - eye) / ray;
  let near = min(t0, t1);
  let far = max(t0, t1);
  let enter = max(near.x, max(near.y, near.z));
  if (enter >= min(far.x, min(far.y, far.z))) { discard; }

  let direction = vec3i(sign(ray));
  var voxel = clamp(vec3i(floor(eye + ray * enter)), vec3i(0), vec3i(i32(view.cut), i32(n), i32(n)) - 1);
  var axis = select(select(2, 1, near.y == enter), 0, near.x == enter);
  var t = enter;
  var next = (vec3f(voxel) + max(sign(ray), vec3f(0)) - eye) / ray;
  let stride = abs(1 / ray);
  for (var i = 0u; i < 3 * view.size; i++) {
    let hit = getVoxel(voxel);
    if (hit.filled) {
      var normal = vec3i(0);
      normal[axis] = -direction[axis];
      let isCut = axis == 0 && normal.x > 0 && voxel.x == i32(view.cut) - 1 && view.cut < view.size;

      // Darken the corners that other voxels close in.
      var a = vec3i(0);
      var b = vec3i(0);
      a[(axis + 1) % 3] = 1;
      b[(axis + 2) % 3] = 1;
      let p = eye + ray * t - vec3f(voxel);
      let uv = clamp(vec2f(p[(axis + 1) % 3], p[(axis + 2) % 3]), vec2f(0), vec2f(1));
      let front = voxel + normal;
      let open = mix(
        mix(openness(front, -a, -b), openness(front, a, -b), uv.x),
        mix(openness(front, -a, b), openness(front, a, b), uv.x), uv.y);

      // Voxel edges fade out when they would be thinner than a pixel.
      let pixel = t * camera.forward.w; // width of a pixel, in voxels
      let border = min(min(uv.x, 1 - uv.x), min(uv.y, 1 - uv.y));
      let line = (1 - smoothstep(0.03, 0.03 + pixel, border)) * clamp(1.2 - 4 * pixel, 0, 1);

      let light = 0.62 + 0.38 * dot(vec3f(normal), normalize(vec3f(0.35, 0.9, 0.55)));
      var colour = select(vec3f(0.42, 0.67, 0.86), vec3f(0.95, 0.55, 0.25), isCut);
      if (view.showHalfIn == 1) { colour = select(vec3f(0.66, 0.82, 0.93), vec3f(0.98, 0.80, 0.66), hit.halfIn); }
      colour *= select(light, 0.95, isCut) * mix(0.6, 1, open) * (1 - 0.3 * line);
      return Output(vec4f(colour, 1), toDepth(t / n * dot(ray, camera.forward.xyz)));
    }
    axis = select(select(2, 1, next.y <= next.z), 0, next.x <= min(next.y, next.z));
    t = next[axis];
    next[axis] += stride[axis];
    voxel[axis] += direction[axis];
    if (voxel[axis] < 0 || voxel[axis] >= select(i32(n), i32(view.cut), axis == 0)) { break; }
  }
  discard;
  return Output();
}
`;

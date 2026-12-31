import { randomSequence } from "./random.js";
/** Parallel rays going down, from uniformly random positions on the top of the box around the mesh. */
export function shootRays(crossings, box, count, random) {
    return Array.from({ length: count }, () => {
        const x = box.low[0] + random() * (box.high[0] - box.low[0]);
        const z = box.low[2] + random() * (box.high[2] - box.low[2]);
        const heights = crossings.at(x, z).reverse();
        const segments = [];
        // The ray enters at each odd crossing and leaves at the next one.
        for (let i = 0; i + 1 < heights.length; i += 2)
            segments.push({ top: heights[i], bottom: heights[i + 1] });
        return { x, z, segments };
    });
}
/** Gives each segment a number of points in proportion to its length, about `count` in total. */
export function sampleRays(rays, count) {
    let total = 0;
    for (const ray of rays)
        for (const { top, bottom } of ray.segments)
            total += top - bottom;
    if (total === 0)
        return [];
    const density = count / total;
    return rays.flatMap((ray, index) => {
        const random = randomSequence(index + 1);
        return ray.segments.flatMap(({ top, bottom }) => {
            // Rounding at random keeps the average right, so short segments aren't favoured.
            const points = Math.floor(density * (top - bottom) + random());
            return Array.from({ length: points }, () => ({ x: ray.x, y: bottom + random() * (top - bottom), z: ray.z }));
        });
    });
}

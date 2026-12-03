struct Chunk {
  offset: vec4f, // the chunk's origin minus the eye
}

struct Palette {
  ground: array<vec4f, 5>, // by biome (core GROUND_COLOURS)
}

@group(0) @binding(1) var<uniform> palette: Palette;
@group(1) @binding(0) var<uniform> chunk: Chunk;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) depth: f32,
}

@vertex
fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) attributes: vec4u, // biome, second biome, share, depth
) -> VertexOut {
  var out: VertexOut;
  out.rel = position + chunk.offset.xyz;
  out.clip = frame.viewProj * vec4f(out.rel, 1.0);
  out.normal = normal;
  let share = f32(attributes.z) / 255.0;
  out.colour = mix(
    palette.ground[attributes.y].rgb,
    palette.ground[attributes.x].rgb,
    share,
  );
  out.depth = f32(attributes.w);
  return out;
}

const ROCK = vec3f(0.47, 0.45, 0.42);
const CAVE_ROCK = vec3f(0.34, 0.31, 0.29);

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  var colour = mix(ROCK, in.colour, smoothstep(0.55, 0.8, n.y));
  colour = mix(colour, CAVE_ROCK, smoothstep(2.0, 8.0, in.depth));

  // detail: projected on the three planes, blended by the normal
  let world = in.rel + frame.camera.xyz;
  let w = abs(n) / (abs(n.x) + abs(n.y) + abs(n.z));
  let detail =
    hash3(floor(world.yzx * 2.0)) * w.x +
    hash3(floor(world.xzy * 2.0)) * w.y +
    hash3(floor(world.xyz * 2.0)) * w.z;
  colour *= 0.97 + 0.06 * detail;

  let underground = smoothstep(8.0, 24.0, in.depth);
  let lit = colour * lightAt(in.rel, n, underground);
  return vec4f(fogged(lit, in.rel), 1.0);
}

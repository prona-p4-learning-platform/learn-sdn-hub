// The item in the player's own hand (Stage 3 Task 10, held.ts): one model,
// placed by a matrix instead of an instance, lit like everything else.
// Appended to frame.wgsl.

// The player's own light sits at the eye and would bleach what is an arm's
// length away: the hand is lit as if it were this many times as far.
const LIT_FROM = 6.0;

struct Held {
  model: mat4x4f, // to world axes, the eye at the origin
  place: vec4f, // x: underground, 0-1
}

@group(1) @binding(0) var<uniform> held: Held;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) @interpolate(flat) surface: f32,
}

@vertex
fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) surface: f32,
) -> VertexOut {
  var out: VertexOut;
  out.rel = (held.model * vec4f(position, 1.0)).xyz;
  out.clip = frame.viewProj * vec4f(out.rel, 1.0);
  out.normal = (held.model * vec4f(normal, 0.0)).xyz;
  out.colour = colour;
  out.surface = surface;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let light = lightAt(in.rel * LIT_FROM, normalize(in.normal), held.place.x);
  return vec4f(in.colour * select(light, vec3f(1.0), in.surface > 1.5), 1.0);
}

struct Anchor {
  offset: vec4f, // the instances' anchor minus the eye
}

@group(1) @binding(0) var<uniform> anchor: Anchor;

// the rotation that turns up (+y) onto the unit vector n (Rodrigues);
// the identity for n = up
fn turnUpTo(p: vec3f, n: vec3f) -> vec3f {
  let axis = vec3f(n.z, 0.0, -n.x); // up x n
  return p * n.y + cross(axis, p) + axis * (dot(axis, p) / (1.0 + n.y));
}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) underground: f32,
  @location(4) @interpolate(flat) surface: f32,
}

@vertex
fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) surface: f32, // placeholders.ts SURFACE: 1 tinted, 2 glowing
  @location(4) place: vec4f, // x, y, z from the anchor, yaw (compass)
  @location(5) look: vec4f, // rgb tint colour, scale
  @location(6) flags: vec4f, // x: underground; y, z: the ground's normal
) -> VertexOut {
  // compass yaw: clockwise seen from above (north -z, east +x)
  let c = cos(place.w);
  let s = sin(place.w);
  let turned = vec3f(
    position.x * c - position.z * s,
    position.y,
    position.x * s + position.z * c,
  ) * look.w;
  let n = vec3f(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c);
  // lying objects turn onto the ground's normal (0, 1, 0 for the rest)
  let up = vec3f(flags.y, sqrt(max(0.0, 1.0 - flags.y * flags.y - flags.z * flags.z)), flags.z);
  var out: VertexOut;
  out.rel = turnUpTo(turned, up) + place.xyz + anchor.offset.xyz;
  out.clip = frame.viewProj * vec4f(out.rel, 1.0);
  out.normal = turnUpTo(n, up);
  out.colour = colour * select(vec3f(1.0), look.rgb, surface == 1.0);
  out.underground = flags.x;
  out.surface = surface;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let light = lightAt(in.rel, n, in.underground);
  let lit = in.colour * select(light, vec3f(1.0), in.surface > 1.5);
  return vec4f(fogged(lit, in.rel), 1.0);
}

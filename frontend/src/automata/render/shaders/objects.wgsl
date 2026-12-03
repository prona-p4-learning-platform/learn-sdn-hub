struct Anchor {
  offset: vec4f, // the instances' anchor minus the eye
}

@group(1) @binding(0) var<uniform> anchor: Anchor;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) underground: f32,
}

@vertex
fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) colour: vec3f,
  @location(3) tint: f32,
  @location(4) place: vec4f, // x, y, z from the anchor, yaw (compass)
  @location(5) look: vec4f, // rgb tint colour, scale
  @location(6) flags: vec4f, // x: underground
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
  var out: VertexOut;
  out.rel = turned + place.xyz + anchor.offset.xyz;
  out.clip = frame.viewProj * vec4f(out.rel, 1.0);
  out.normal = n;
  out.colour = mix(colour, look.rgb, tint);
  out.underground = flags.x;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let lit = in.colour * lightAt(in.rel, n, in.underground);
  return vec4f(fogged(lit, in.rel), 1.0);
}

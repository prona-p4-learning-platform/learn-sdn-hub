struct Chunk {
  offset: vec4f,
}

@group(1) @binding(0) var<uniform> chunk: Chunk;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) rel: vec3f,
}

@vertex
fn vs_main(@location(0) position: vec3f) -> VertexOut {
  var out: VertexOut;
  out.rel = position + chunk.offset.xyz;
  out.clip = frame.viewProj * vec4f(out.rel, 1.0);
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let world = in.rel + frame.camera.xyz;
  let ripple = hash3(floor(vec3f(world.x, 0.0, world.z) * 0.5)) * 0.05;
  let colour = vec3f(0.16, 0.38, 0.52) + ripple;
  let lit = colour * lightAt(in.rel, vec3f(0.0, 1.0, 0.0), 0.0);
  return vec4f(fogged(lit, in.rel), 0.72);
}

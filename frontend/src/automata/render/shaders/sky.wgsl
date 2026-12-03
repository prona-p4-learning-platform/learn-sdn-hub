struct Sky {
  inverse: mat4x4f, // of the view-projection (rotation and projection)
}

@group(1) @binding(0) var<uniform> sky: Sky;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
}

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  // one triangle over the whole screen
  let corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var out: VertexOut;
  out.clip = vec4f(corners[index], 1.0, 1.0);
  out.ndc = corners[index];
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let far = sky.inverse * vec4f(in.ndc, 1.0, 1.0);
  let near = sky.inverse * vec4f(in.ndc, 0.0, 1.0);
  let direction = normalize(far.xyz / far.w - near.xyz / near.w);
  let up = clamp(direction.y, 0.0, 1.0);
  var colour = mix(frame.fog.rgb, frame.skyTop.rgb, sqrt(up));
  if (direction.y < 0.0) {
    colour = frame.fog.rgb * (1.0 + direction.y * 0.4);
  }
  let toSun = dot(direction, frame.sunDirection.xyz);
  let disc = smoothstep(0.9993, 0.9997, toSun) * frame.sunDirection.w;
  let glow = pow(max(toSun, 0.0), 64.0) * 0.25 * frame.sunDirection.w;
  colour += vec3f(1.0, 0.95, 0.8) * (disc + glow);
  return vec4f(colour, 1.0);
}

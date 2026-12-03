// The flat placeholder plane of Stage 1 at world y = 0: a square around the
// camera with a 1 m and an 8 m grid, fading into the sky colour. The grid
// is computed from the camera position modulo 64 m, so it stays exact far
// from the origin (#91).

struct Frame {
  viewProj: mat4x4f,
  // xy: camera x and z modulo 64 m; z: eye height above the plane;
  // w: half the size of the square
  camera: vec4f,
  sky: vec4f,
}

@group(0) @binding(0) var<uniform> frame: Frame;

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) offset: vec2f, // from the camera, in metres
}

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  var corners = array<vec2f, 4>(
    vec2f(-1.0, -1.0),
    vec2f(1.0, -1.0),
    vec2f(-1.0, 1.0),
    vec2f(1.0, 1.0),
  );
  let offset = corners[index] * frame.camera.w;
  var out: VertexOut;
  out.position = frame.viewProj * vec4f(offset.x, -frame.camera.z, offset.y, 1.0);
  out.offset = offset;
  return out;
}

// 1 on a grid line, 0 between lines, about one pixel wide at any distance
fn grid(world: vec2f, spacing: f32) -> f32 {
  let cell = world / spacing;
  let distance = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
  return 1.0 - min(min(distance.x, distance.y), 1.0);
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let world = in.offset + frame.camera.xy;
  let fine = grid(world, 1.0);
  let coarse = grid(world, 8.0);
  let distance = length(in.offset);
  let radius = frame.camera.w;
  let lines = 1.0 - smoothstep(radius * 0.25, radius * 0.6, distance);

  var color = vec3f(0.33, 0.45, 0.27);
  color = mix(color, vec3f(0.26, 0.36, 0.21), fine * 0.6 * lines);
  color = mix(color, vec3f(0.18, 0.26, 0.15), coarse * 0.8 * lines);
  color = mix(color, frame.sky.rgb, smoothstep(radius * 0.5, radius, distance));
  return vec4f(color, 1.0);
}

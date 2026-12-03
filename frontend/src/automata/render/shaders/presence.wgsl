// One box per other player (Stage 1 presence), instanced: 0.6 x 1.8 x 0.6 m
// standing on the player's feet, turned to their heading. The face looking
// ahead is darker, so the heading shows.

struct Frame {
  viewProj: mat4x4f,
}

@group(0) @binding(0) var<uniform> frame: Frame;

struct VertexIn {
  @location(0) position: vec3f, // unit cube, -0.5..0.5
  @location(1) normal: vec3f,
  @location(2) offset: vec4f, // xyz: feet relative to the camera; w: yaw
  @location(3) color: vec4f,
}

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) color: vec3f,
}

const SIZE = vec3f(0.6, 1.8, 0.6);
const SUN = vec3f(0.36, 0.86, 0.36); // normalised in shade()

// local north (-z) turns to the compass heading yaw
fn turn(v: vec3f, yaw: f32) -> vec3f {
  let c = cos(yaw);
  let s = sin(yaw);
  return vec3f(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
}

@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let local = (in.position + vec3f(0.0, 0.5, 0.0)) * SIZE;
  let world = turn(local, in.offset.w) + in.offset.xyz;
  let normal = turn(in.normal, in.offset.w);
  let light = 0.45 + 0.55 * max(dot(normal, normalize(SUN)), 0.0);
  let front = select(1.0, 0.45, in.normal.z < -0.5);

  var out: VertexOut;
  out.position = frame.viewProj * vec4f(world, 1.0);
  out.color = in.color.rgb * light * front;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  return vec4f(in.color, 1.0);
}

// shared by the world layers; prepended to each layer's shader
struct Frame {
  viewProj: mat4x4f,
  sunDirection: vec4f, // xyz towards the sun, w daylight 0-1
  sun: vec4f, // rgb
  ambient: vec4f, // rgb
  fog: vec4f, // rgb the horizon, w the view distance
  camera: vec4f, // xyz the eye modulo 1024 m, w the player's light radius
  skyTop: vec4f, // rgb
}

@group(0) @binding(0) var<uniform> frame: Frame;

// light at a point relative to the eye: sun, ambient and the player's
// light; underground (0-1) dims sun and ambient (caves, #136, #100)
fn lightAt(rel: vec3f, n: vec3f, underground: f32) -> vec3f {
  let sunlit = max(dot(n, frame.sunDirection.xyz), 0.0) * (1.0 - underground);
  let sky = frame.ambient.rgb * mix(1.0, 0.05, underground) * (0.65 + 0.35 * n.y);
  let distance = max(length(rel), 0.001);
  let reach = 1.0 - smoothstep(0.0, frame.camera.w, distance);
  let facing = max(dot(n, -rel / distance), 0.25);
  let lamp = vec3f(1.0, 0.86, 0.62) * reach * reach * facing * 0.9;
  return frame.sun.rgb * sunlit + sky + lamp;
}

fn fogged(colour: vec3f, rel: vec3f) -> vec3f {
  let distance = length(rel);
  let amount = smoothstep(frame.fog.w * 0.55, frame.fog.w, distance);
  return mix(colour, frame.fog.rgb, amount);
}

// a cheap value noise for surface detail, from world metres
fn hash3(p: vec3f) -> f32 {
  let q = fract(p * 0.1031);
  let r = q + dot(q, q.yzx + 33.33);
  return fract((r.x + r.y) * r.z);
}

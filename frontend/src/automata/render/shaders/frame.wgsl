// shared by the world layers; prepended to each layer's shader
const MAX_LANTERNS = 32; // as lights.ts
const LANTERN_RADIUS = 14.0;
const LANTERN_COLOUR = vec3f(1.0, 0.8, 0.5);

struct Frame {
  viewProj: mat4x4f,
  sunDirection: vec4f, // xyz towards the sun, w daylight 0-1
  sun: vec4f, // rgb
  ambient: vec4f, // rgb
  fog: vec4f, // rgb the horizon, w the view distance
  camera: vec4f, // xyz the eye modulo 1024 m, w the player's light radius
  skyTop: vec4f, // rgb, w how many lanterns
  lanterns: array<vec4f, MAX_LANTERNS>, // xyz relative to the eye, w strength
}

@group(0) @binding(0) var<uniform> frame: Frame;

// how much a lamp shows: little in daylight, fully at night and in caves
fn lampShare(underground: f32) -> f32 {
  return 1.0 - 0.8 * frame.sunDirection.w * (1.0 - underground);
}

// the light of the lanterns around (#136)
fn lanternLight(rel: vec3f, n: vec3f) -> vec3f {
  var sum = 0.0;
  for (var i = 0; i < i32(frame.skyTop.w); i++) {
    let to = frame.lanterns[i].xyz - rel;
    let distance = max(length(to), 0.001);
    if (distance >= LANTERN_RADIUS) {
      continue;
    }
    let reach = 1.0 - smoothstep(0.0, LANTERN_RADIUS, distance);
    // wrapped round: a lantern hangs low, and the ground around it would
    // hardly be lit
    let facing = max((dot(n, to / distance) + 0.6) / 1.6, 0.0);
    sum += frame.lanterns[i].w * reach * reach * facing;
  }
  return LANTERN_COLOUR * min(sum * 1.2, 1.3);
}

// light at a point relative to the eye: sun, ambient, the player's light
// and the lanterns; underground (0-1) dims sun and ambient (caves, #136,
// #100)
fn lightAt(rel: vec3f, n: vec3f, underground: f32) -> vec3f {
  let sunlit = max(dot(n, frame.sunDirection.xyz), 0.0) * (1.0 - underground);
  let sky = frame.ambient.rgb * mix(1.0, 0.05, underground) * (0.65 + 0.35 * n.y);
  let distance = max(length(rel), 0.001);
  let reach = 1.0 - smoothstep(0.0, frame.camera.w, distance);
  let facing = max(dot(n, -rel / distance), 0.25);
  let lamp = vec3f(1.0, 0.86, 0.62) * reach * reach * facing * 0.9;
  let lamps = (lamp + lanternLight(rel, n)) * lampShare(underground);
  return frame.sun.rgb * sunlit + sky + lamps;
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

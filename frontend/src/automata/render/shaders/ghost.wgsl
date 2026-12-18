// The ghost of the build mode (Stage 3 Task 4): objects.wgsl's vertices,
// tinted green or red per instance, drawn see-through and half lit, so it
// shows at night and inside buildings. Appended to frame.wgsl and
// objects.wgsl.

const GHOST_ALPHA: f32 = 0.45;

@fragment
fn fs_ghost(in: VertexOut) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let lit = in.colour * lightAt(in.rel, n, in.underground);
  return vec4f(mix(lit, in.colour, 0.5), GHOST_ALPHA);
}

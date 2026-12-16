// Tea spilt on the parchment: a pool that runs on from the cup's mouth, painted into the page's own
// material. One copy of this text serves the app (src/stain.ts) and the art preview
// (tools/placeholder-art/preview.html), so the preview shows the app's stain.
uniform vec4 uStain; // where the tea starts (world x, z) and which way it runs (unit x, z)
uniform vec2 uStainNow; // x: how far it has run, 0..1. y: how wet the page still is, 0..1
varying vec2 vStainAt; // world x, z of this point of the page

const float STAIN_REACH = 0.34; // metres from the mouth to the far end of the pool

float stainHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float stainNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(stainHash(i), stainHash(i + vec2(1.0, 0.0)), f.x), mix(stainHash(i + vec2(0.0, 1.0)), stainHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float stainFbm(vec2 p) {
  return 0.5 * stainNoise(p) + 0.3 * stainNoise(p * 2.3 + 7.0) + 0.2 * stainNoise(p * 5.1 + 3.0);
}

// x: how much tea lies on this point, 0..1. y: the darker rim where the pool ends.
vec2 teaStain() {
  if (uStainNow.y <= 0.0) return vec2(0.0); // a dry page pays for no noise
  float reach = STAIN_REACH * uStainNow.x;
  if (reach <= 0.0) return vec2(0.0);
  vec2 q = vStainAt - uStain.xy;
  float along = dot(q, uStain.zw);
  float across = dot(q, vec2(-uStain.w, uStain.z));
  // the pool's middle moves away from the mouth as it grows, and its edge is ragged
  vec2 p = vec2(across * 1.35, along - 0.42 * reach);
  float ragged = 1.0 + 0.55 * (stainFbm(vStainAt * 34.0) - 0.5) + 0.2 * (stainFbm(vStainAt * 120.0) - 0.5);
  float d = length(p) / (0.5 * reach * ragged);
  float cover = 1.0 - smoothstep(0.88, 1.0, d);
  return vec2(cover, cover * smoothstep(0.6, 0.9, d));
}

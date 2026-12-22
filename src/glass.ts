// The lamp's chimney and the reading lens: glass is drawn by its edges, with the window as one glint on it.
import * as THREE from 'three';

const vertexShader = /* glsl */ `
varying vec3 vN;
varying vec3 vEye;
varying float vUp;

void main() {
  vN = normalMatrix * normal;
  vUp = position.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEye = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform float uLip;
varying vec3 vN;
varying vec3 vEye;
varying float vUp;

void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vEye);
  float edge = 1.0 - abs(dot(N, V));
  float alpha = smoothstep(0.62, 0.86, edge) * 0.62 + 0.05;
  vec3 color = vec3(0.75, 0.9, 1.0);
  if (gl_FrontFacing) {
    vec3 R = (vec4(reflect(-V, N), 0.0) * viewMatrix).xyz;
    vec3 at = normalize(vec3(0.55, 0.62, 0.35)), across = normalize(cross(vec3(0.0, 1.0, 0.0), at)), up = cross(at, across);
    vec2 q = abs(vec2(dot(R, across), dot(R, up)) / max(dot(R, at), 0.05));
    float glint = step(0.0, dot(R, at)) * step(q.x, 0.22) * step(q.y, 0.5) * smoothstep(0.02, 0.035, q.x) * smoothstep(0.02, 0.035, abs(q.y - 0.2));
    color = mix(color, vec3(0.85, 0.97, 1.0), glint);
    alpha = max(alpha, glint * 0.8);
  }
  alpha += smoothstep(uLip - 0.0025, uLip, vUp) * 0.35;
  gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.85));
  #include <colorspace_fragment>
}
`;

/** The rim of a standing glass is drawn too: `shape` gives its height. A flat lens has none. */
export function createGlassMaterial(shape: THREE.BufferGeometry): THREE.ShaderMaterial {
  shape.computeBoundingBox();
  const { min, max } = shape.boundingBox!;
  const lip = max.y - min.y > 0.01 ? max.y - 0.0025 : max.y + 1;
  return new THREE.ShaderMaterial({
    uniforms: { uLip: { value: lip } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

// The flames of the lamp and the candle: a blue root, an orange body, a pale core that leans and breathes.
// Unlit and never tone mapped.
import * as THREE from 'three';
import { clock } from './look';

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uHeight;
varying float vUp;
varying vec3 vN;
varying vec3 vEye;

void main() {
  vUp = position.y / uHeight;
  vec3 p = position;
  // the tip is loose and the root is held by the wick; a slow lean under a quick lick
  float loose = vUp * vUp * uHeight;
  p.x += loose * (0.05 * sin(uTime * 1.7) + 0.07 * sin(uTime * 5.1 + vUp * 4.0));
  p.z += loose * 0.05 * sin(uTime * 6.7 + vUp * 3.0 + 1.0);
  p.xz *= 1.0 + 0.06 * sin(uTime * 8.3 - vUp * 7.0) * vUp;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vEye = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
varying float vUp;
varying vec3 vN;
varying vec3 vEye;

void main() {
  float deep = clamp(dot(normalize(vN), normalize(vEye)), 0.0, 1.0);
  float core = smoothstep(0.52, 0.6, deep - abs(vUp - 0.34) * 0.55 + 0.03 * sin(uTime * 7.0));
  vec3 c = mix(vec3(1.4, 0.32, 0.08), vec3(1.6, 0.62, 0.12), smoothstep(0.28, 0.42, deep));
  c = mix(c, vec3(1.0, 0.9, 0.55), core);
  c = mix(vec3(0.25, 0.4, 1.0), c, smoothstep(0.03, 0.2, vUp + 0.1 * deep));
  gl_FragColor = vec4(min(c, 1.0), 1.0);
  #include <colorspace_fragment>
}
`;

/** `shape` stands on its own origin, the tip of the wick. */
export function createFlameMaterial(shape: THREE.BufferGeometry): THREE.ShaderMaterial {
  shape.computeBoundingBox();
  return new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uHeight: { value: shape.boundingBox!.max.y } },
    vertexShader,
    fragmentShader,
    toneMapped: false,
  });
}

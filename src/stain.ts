// Tea on the parchment: painted into the page's own material, so it costs no draw call and the lamp
// lights it as it lights the page. The text layer lies above it, so ink stays ink.
import * as THREE from 'three';
import { dress } from './look';
import glsl from './stain.glsl?raw';

export interface Stain {
  /** `run`: how far the tea has run from the mouth, 0..1. `wet`: how much of it still shows, 0..1. */
  readonly set: (run: number, wet: number) => void;
}

/** The tea's colour on the page at its deepest, as a tint of the parchment, and how smooth a wet page is. */
const TEA = 'vec3(0.66, 0.46, 0.24)';
const WET_ROUGHNESS = 0.22;

/** `from` is where the cup's mouth meets the desk; the tea runs from there toward `toward`. Both in world metres. */
export function createStain(sheet: THREE.Mesh, from: THREE.Vector3, toward: THREE.Vector3): Stain {
  const run = new THREE.Vector2(toward.x - from.x, toward.z - from.z).normalize();
  const uniforms = {
    uStain: { value: new THREE.Vector4(from.x, from.z, run.x, run.y) },
    uStainNow: { value: new THREE.Vector2(0, 0) },
  };
  const material = sheet.material as THREE.Material;
  dress(material, 'page', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStainAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStainAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${glsl}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
vec2 tea = teaStain();
float teaWet = tea.x * uStainNow.y;
diffuseColor.rgb *= mix(vec3(1.0), ${TEA}, teaWet * (0.72 + 0.28 * tea.y));`,
      )
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${WET_ROUGHNESS}, teaWet);`);
  });
  material.customProgramCacheKey = () => 'tea-stain';
  material.needsUpdate = true;
  return { set: (ran, wet) => uniforms.uStainNow.value.set(ran, wet) };
}

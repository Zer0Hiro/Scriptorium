// Puts the desk's own painting (src/look.glsl) in place of three's physically based shading, in every
// MeshStandardMaterial. It patches the shader text before any material compiles, so a material keeps its maps, its
// alpha test, its shadows and whatever else is hooked into it. Every such material must be dressed: `dress` gives
// it the uniforms the painting reads.
import * as THREE from 'three';
import grade from './grade.glsl?raw';
import glsl from './look.glsl?raw';

/** `page` is calm, for reading: no rain, hardly any brushwork. `wood` is the desk itself. */
export type Surface = 'thing' | 'page' | 'wood';
const SURFACE: Record<Surface, readonly [number, number]> = { thing: [0, 0], page: [1, 0], wood: [0, 1] };

/** The outline's width in metres, before it swells and thins along the way as a pen line does. */
const LINE = 0.0011;

const shared = {
  uBrush: { value: null as THREE.Texture | null },
  /** Seconds. Everything that runs by itself runs on this: rain, coals, flames. */
  uTime: { value: 0 },
};
/** For the materials outside the look that move with it: the flames. */
export const clock: Readonly<{ value: number }> = shared.uTime;

/** `brush` is public/textures/brush.png. */
export function setBrush(brush: THREE.Texture): void {
  brush.wrapS = brush.wrapT = THREE.RepeatWrapping;
  brush.anisotropy = 8;
  shared.uBrush.value = brush;
}
/** Moves the rain, the coals and the flames on. Not called with reduced motion: they stand still. */
export const passTime = (seconds: number): void => {
  shared.uTime.value += seconds;
};

type Hook = (shader: THREE.WebGLProgramParametersWithUniforms) => void;
/** Gives a material the look's uniforms, and `extra` its own turn at the shader. A clone must be dressed again. */
export function dress(material: THREE.Material, surface: Surface, extra?: Hook): void {
  const uSurface = { value: new THREE.Vector2(...SURFACE[surface]) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uSurface });
    extra?.(shader);
  };
}

/** The unit vector toward the moon. The window's image on the desk is thrown along it. */
export const MOON_FROM = new THREE.Vector3(0.42, 0.66, -0.62).normalize();

/** Replaces the text from `from` to the end of `to`, or fails at boot: a new three has moved it. */
function swap(source: string, from: string, to: string, put: string): string {
  const a = source.indexOf(from);
  const b = source.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`three's shader no longer has "${from}"`);
  return source.slice(0, a) + put + source.slice(b + to.length);
}
const after = (source: string, line: string, put: string) => swap(source, line, line, `${line}\n${put}`);
const before = (source: string, line: string, put: string) => swap(source, line, line, `${put}\n${line}`);

function install(): void {
  const lit = THREE.ShaderLib.physical; // what MeshStandardMaterial compiles from
  let vertex = after(lit.vertexShader, '#include <common>', 'attribute vec3 _mat;\nattribute float _hull;\nvarying vec3 vObj;\nvarying vec3 vObjN;\nvarying vec3 vAt;\nvarying vec4 vMat;');
  vertex = before(
    vertex,
    '#include <project_vertex>',
    `vObj = position;
vObjN = normal;
vMat = vec4(_mat, _hull);
if (_hull > 0.0) transformed += normal * _hull * ${LINE} * (0.85 + 0.375 * sin(position.x * 190.0 + position.y * 260.0 + position.z * 230.0));
vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
  );
  lit.vertexShader = vertex;

  let fragment = swap(
    lit.fragmentShader,
    '#include <lights_physical_fragment>',
    'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
    'vec3 outgoingLight = lookPaint(diffuseColor.rgb, normal, metalnessFactor, roughnessFactor, totalEmissiveRadiance);',
  );
  // the outline is the mesh again, swollen and inside out: a two-sided material must not show its near side
  fragment = after(fragment, '#include <clipping_planes_fragment>', 'if (vMat.w > 0.0 && !gl_FrontFacing) discard;');
  const moon = MOON_FROM.toArray().map((v) => v.toFixed(4)).join(', ');
  lit.fragmentShader = before(fragment, 'void main() {', `const vec3 MOON_FROM = vec3(${moon});\n${glsl}`);

  // and it casts no shadow: there it folds to a point
  for (const depth of [THREE.ShaderLib.depth, THREE.ShaderLib.distance]) {
    depth.vertexShader = before(
      after(depth.vertexShader, '#include <common>', 'attribute float _hull;'),
      '#include <project_vertex>',
      'if (_hull > 0.0) transformed *= 0.0;',
    );
  }
  const chunk = THREE.ShaderChunk as { tonemapping_pars_fragment: string };
  const empty = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
  chunk.tonemapping_pars_fragment = swap(chunk.tonemapping_pars_fragment, empty, empty, grade);
}
install();

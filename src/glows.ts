// The soft glows round the lamp flame, the candle flame and the coals: one mesh and one draw call for all
// of them. Each is a quad that the vertex shader turns to the camera, as a sprite is.
import * as THREE from 'three';

/** One glow. Change its fields at any time: `Glows.update` writes them to the mesh each frame. */
export interface Glow {
  readonly position: THREE.Vector3;
  readonly color: THREE.Color;
  /** Metres across. */
  size: number;
  /** 0 hides it. */
  opacity: number;
}

export interface Glows {
  readonly mesh: THREE.Mesh;
  readonly update: () => void;
}

const CORNERS = [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5] as const;

const vertexShader = /* glsl */ `
const float LIFT = 0.02;
attribute vec2 aCorner;
attribute vec4 aLook;
attribute float aSize;
varying vec2 vUv;
varying vec4 vLook;

void main() {
  vUv = aCorner + 0.5;
  vLook = aLook;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  mv.xy += aCorner * aSize;
  mv.z += LIFT; // toward the camera, so the hot middle lies over the flame it surrounds and not through it
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vLook;

void main() {
  vec4 t = texture2D(map, vUv);
  gl_FragColor = vec4(t.rgb * vLook.rgb, t.a * vLook.a);
  #include <colorspace_fragment>
}
`;

/** `map` is the radial falloff every glow shares. The glows are additive, unlit and never tone mapped. */
export function createGlows(map: THREE.Texture, glows: readonly Glow[]): Glows {
  const n = glows.length;
  const centre = new THREE.BufferAttribute(new Float32Array(n * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const look = new THREE.BufferAttribute(new Float32Array(n * 16), 4).setUsage(THREE.DynamicDrawUsage);
  const size = new THREE.BufferAttribute(new Float32Array(n * 4), 1).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', centre);
  geometry.setAttribute('aLook', look);
  geometry.setAttribute('aSize', size);
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(glows.flatMap(() => CORNERS), 2));
  geometry.setIndex(glows.flatMap((_, k) => [0, 1, 2, 0, 2, 3].map((i) => k * 4 + i)));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { map: { value: map } },
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  mesh.name = 'glows';
  // the quads are placed by the shader, so the buffer's own bounds say nothing
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // after the chimney glass, or the glass dulls the flame's own glow

  const update = () => {
    glows.forEach((glow, k) => {
      for (let v = k * 4; v < k * 4 + 4; v++) {
        centre.setXYZ(v, glow.position.x, glow.position.y, glow.position.z);
        look.setXYZW(v, glow.color.r, glow.color.g, glow.color.b, glow.opacity);
        size.setX(v, glow.opacity > 0 ? glow.size : 0);
      }
    });
    centre.needsUpdate = look.needsUpdate = size.needsUpdate = true;
  };
  update();
  return { mesh, update };
}

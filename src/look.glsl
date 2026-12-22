// How every lit thing on the desk is painted: gouache, not physics. One copy of this text serves the app
// and the art preview (tools/placeholder-art/preview.html), both through src/look.ts.
//
// The lamp's light falls in steps, and a brush texture moves the edge of each step, so it lies like a stroke.
// Shade is the night's violet, never black. Brass is four flat paints, glaze takes one dab for the lamp and one
// for the window. The moon comes through a leaded window with rain running down it.
//
// _mat, a vertex attribute: x gloss (0 matt .. 1 glaze), y metal (0 or 1), z glow: 0 none, 0.3 light goes a
// little way in (sealing wax, a feather), 0.6 candle wax, 1 live coals.
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vAt; // world position
varying vec4 vMat; // _mat, and in w the outline's width: above 0 on the shell that draws it
uniform sampler2D uBrush; // r: one value a stroke, g: bristles, b: broad strokes
uniform float uTime; // seconds. Rain, coals and flames run on it. It stands still with reduced motion
uniform vec2 uSurface; // x: 1 on the page, which is kept calm for reading. y: 1 on the desk's wood
// MOON_FROM, toward the moon, is written in by src/look.ts, which places the light by it

float lookHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float lookNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lookHash(i), lookHash(i + vec2(1.0, 0.0)), f.x), mix(lookHash(i + vec2(0.0, 1.0)), lookHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float lookFbm(vec2 p) {
  return 0.5 * lookNoise(p) + 0.3 * lookNoise(p * 2.3 + 7.0) + 0.2 * lookNoise(p * 5.1 + 3.0);
}
// The brush is laid on along whichever side of the thing this is.
vec2 brushAt() {
  vec3 a = abs(vObjN);
  return a.y > max(a.x, a.z) ? vObj.xz : (a.x > a.z ? vObj.zy : vObj.xy);
}
// Light in steps: `id` moves the edge of a step from stroke to stroke.
float inSteps(float light, float id, float perStop) {
  float e = log2(max(light, 0.002)) * perStop + id;
  return exp2((floor(e) + smoothstep(0.36, 0.64, fract(e)) - id * 0.6) / perStop);
}

// Drops running down the window, as they show on the desk. x: light gathered (or, at a drop's rim, taken away),
// y: how far it bends what is behind it. `w` is the place on the window's image, in metres: x across, y up.
vec2 rainOn(vec2 w) {
  vec2 sum = vec2(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float l = float(layer), across = layer == 0 ? 52.0 : 88.0, run = layer == 0 ? 0.19 : 0.11; // lanes a metre, metres a drop
    float x = w.x * across + l * 17.3, lane = floor(x), r = lookHash(vec2(lane, 3.0 + l));
    float y = (w.y + uTime * (0.03 + 0.06 * r)) / run + r * 9.0, drop = floor(y);
    if (lookHash(vec2(lane * 7.0 + drop, 11.0 + l)) < 0.34) continue;
    float side = fract(x) - 0.5 - 0.2 * sin(w.y * 62.0 + r * 40.0) * (0.4 + r);
    float behind = fract(y) - 0.12; // the drop is at 0, its wet track above it
    float away = length(vec2(side, behind * run * across * 0.42));
    float body = smoothstep(0.27, 0.16, away), rim = smoothstep(0.46, 0.3, away) - body;
    float track = step(0.0, behind) * exp(-behind * 2.6) * smoothstep(0.13, 0.05, abs(side)) * smoothstep(0.86, 0.6, behind);
    sum += vec2(body + 0.6 * track * (1.0 - body) - 0.3 * rim, (body + track) * side) * (layer == 0 ? 1.0 : 0.6);
  }
  return sum;
}
// Moonlight through a leaded window, as it falls on this point: two lancets of diamond panes. `wet` lets the rain show.
float windowLight(vec3 p, float wet) {
  vec2 ax = normalize(MOON_FROM.xz);
  vec2 g = p.xz - MOON_FROM.xz * (p.y / MOON_FROM.y) - vec2(0.40, 0.03);
  vec2 w = vec2(dot(g, vec2(-ax.y, ax.x)), dot(g, -ax));
  vec2 rain = wet > 0.0 && abs(w.x) < 0.2 && abs(w.y) < 0.4 ? rainOn(w) * wet : vec2(0.0);
  float open = 0.0;
  for (int i = 0; i < 2; i++) {
    const float HALF = 0.084, TOP = 0.13;
    vec2 q = w - vec2(i == 0 ? -0.094 : 0.094, 0.0);
    float edge = q.y > TOP ? max(length(vec2(abs(q.x) + HALF, q.y - TOP)) - 2.0 * HALF, -1.0) : abs(q.x) - HALF;
    edge = max(edge, -0.36 - q.y);
    open = max(open, 1.0 - smoothstep(-0.006, 0.006, edge));
  }
  // the lead between the panes is far from the desk, so its shadow is soft and thin
  vec2 d = vec2((w.x + rain.y * 0.02) * 1.35 + w.y, (w.x + rain.y * 0.02) * 1.35 - w.y) / 0.105;
  vec2 l = abs(fract(d) - 0.5);
  float lead = smoothstep(0.438, 0.468, max(l.x, l.y));
  return open * (1.0 - 0.5 * lead) * (0.82 + 0.2 * lookHash(floor(d))) * (1.0 - 0.12 * wet) + open * rain.x * 0.6;
}

vec3 lookPaint(vec3 albedo, vec3 N, float metal, float roughness, vec3 emitted) {
  vec3 V = normalize(vViewPosition), Nw = inverseTransformDirection(N, viewMatrix);
  float calm = uSurface.x, wood = uSurface.y;
  vec3 brush = texture2D(uBrush, brushAt() * mix(12.0, 3.4, wood)).rgb - 0.5;
  float id = brush.r, bristle = brush.g;
  float gloss = max(vMat.x, smoothstep(0.6, 0.25, roughness)); // a wet page is glossy too
  float glow = vMat.z;
  metal = max(metal, vMat.y);

  // ---- what light arrives
  vec3 lampFrom = vec3(0.0), lampColor = vec3(0.0), others = vec3(0.0);
  float lamp = 0.0, moon = 0.0;
  IncidentLight arriving;
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    getPointLightInfo(pointLights[i], -vViewPosition, arriving);
    #if UNROLLED_LOOP_INDEX == 0
    {
      float lit = receiveShadow ? getPointShadow(pointShadowMap[i], pointLightShadows[i].shadowMapSize, pointLightShadows[i].shadowIntensity, pointLightShadows[i].shadowBias, pointLightShadows[i].shadowRadius, vPointShadowCoord[i], pointLightShadows[i].shadowCameraNear, pointLightShadows[i].shadowCameraFar) : 1.0;
      lit = mix(lit, 1.0, 0.42 * calm); // what stands over the page may not hide the words
      float facing = dot(N, arriving.direction);
      facing = mix(facing, 0.5 * facing + 0.5, 0.25 + 0.5 * glow);
      float strength = max(arriving.color.r, 1e-4);
      lampFrom = arriving.direction;
      lampColor = arriving.color / strength;
      lamp = max(facing, 0.0) * strength * lit / PI;
      lamp = min(lamp, 1.5 + 0.12 * lamp + 9.0 * max(calm, wood)); // paint a hand's width from the flame does not burn out
    }
    #else
    others += arriving.color * max(dot(N, arriving.direction) * 0.8 + 0.2, 0.0);
    #endif
  }
  #pragma unroll_loop_end
  #if NUM_DIR_LIGHTS > 0
  {
    float lit = receiveShadow ? getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, 1.0, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]) : 1.0;
    float facing = clamp(dot(N, directionalLights[0].direction) * 1.15 + id * 0.35 * (1.0 - calm), 0.0, 1.0);
    moon = smoothstep(0.05, 0.8, facing) * lit * directionalLights[0].color.b;
    if (moon > 0.0) moon *= windowLight(vAt, 1.0 - calm);
  }
  #endif

  // ---- the paint
  float steps = mix(inSteps(lamp, id * 0.9 + bristle * 0.35 + brush.b * 0.5, 1.15), lamp, mix(0.3, 0.9, calm));
  vec3 shade = mix(vec3(0.17, 0.115, 0.25), vec3(0.29, 0.215, 0.25), calm) * (0.75 + 0.5 * (Nw.y * 0.5 + 0.5)) * (1.0 + 0.35 * bristle);
  float turning = smoothstep(0.02, 0.16, steps) * (1.0 - smoothstep(0.2, 0.62, steps)); // where light turns to shade it is warm
  vec3 light = shade + lampColor * steps * mix(vec3(1.04, 0.97, 0.92), vec3(1.12, 1.15, 1.2), calm) + vec3(0.16, 0.02, 0.015) * turning * (1.0 - calm);
  light += vec3(0.16, 0.5, 0.78) * moon * mix(1.0, 0.42, calm) * (1.0 + 0.5 * id) + others * 0.32;
  vec3 color = albedo * light + vec3(0.022, 0.085, 0.16) * moon * mix(1.0, 0.25, calm);
  color = mix(vec3(dot(color, vec3(0.3, 0.6, 0.1))), color, 1.12);

  vec3 bounce = reflect(-V, N), Rw = inverseTransformDirection(bounce, viewMatrix);
  float toEye = clamp(dot(N, V), 0.0, 1.0);
  if (metal > 0.01) {
    // brass: four paints, turned by what it would mirror: the dark room, the lit desk, the lamp, the window
    float f = Rw.y * 0.35 - Rw.x * 0.7 + 0.2 * sin(Rw.z * 6.0 + 1.0) + id * 0.09 + bristle * 0.05;
    vec3 brass = mix(albedo * vec3(0.2, 0.13, 0.3), albedo * vec3(0.62, 0.45, 0.42), smoothstep(-0.55, -0.28, f));
    brass = mix(brass, albedo * vec3(1.15, 1.05, 0.9), smoothstep(-0.02, 0.22, f));
    brass = mix(brass, mix(albedo * 2.0, vec3(1.5, 1.15, 0.55), 0.55), smoothstep(0.58, 0.7, f));
    brass *= 0.42 + 0.78 * clamp(lamp * 1.1, 0.0, 1.0);
    brass += vec3(0.042, 0.182, 0.294) * smoothstep(0.9, 0.98, dot(Rw, normalize(vec3(0.85, 0.35, -0.3))) + id * 0.12);
    brass += albedo * others * 0.07;
    color = mix(color, brass, metal);
  }
  if (gloss > 0.4) {
    float dab = smoothstep(0.945, 0.955, dot(bounce, lampFrom) + id * 0.02) * smoothstep(0.02, 0.2, lamp);
    vec3 at = normalize(vec3(0.5, 0.72, -0.28)), across = normalize(cross(vec3(0.0, 0.0, 1.0), at)), up = cross(at, across);
    vec2 q = abs(vec2(dot(Rw, across), dot(Rw, up)) / max(dot(Rw, at), 0.05));
    float pane = step(0.0, dot(Rw, at)) * (1.0 - smoothstep(0.24, 0.27, q.x)) * (1.0 - smoothstep(0.36, 0.39, q.y)) * smoothstep(0.03, 0.05, q.x) * smoothstep(0.03, 0.05, abs(q.y - 0.12) + step(0.2, q.y));
    color += (vec3(1.25, 1.0, 0.66) * dab + vec3(0.31, 0.54, 0.68) * pane * (1.0 - metal)) * smoothstep(0.4, 0.8, gloss) * (glow > 0.05 ? 0.4 : 1.0);
  }
  // the night along each edge that is turned to the window
  color += vec3(0.1, 0.3, 0.42) * smoothstep(0.62, 0.7, 1.0 - toEye + id * 0.25) * clamp(dot(Nw, normalize(vec3(0.7, 0.35, -0.6))), 0.0, 1.0) * (1.0 - calm) * (1.0 - wood);

  if (glow > 0.9) {
    // coals: the heat lives in the gaps between them and wanders. `emitted` is how hard they are blown
    float gap = smoothstep(0.042, 0.031, vObj.y) * 0.9 + smoothstep(0.62, 0.1, Nw.y) * 0.75;
    float wander = lookFbm(vObj.xz * 70.0 + vec2(uTime * 0.06, -uTime * 0.04));
    float heat = clamp(gap * (0.35 + 1.25 * wander) + 0.06 + 0.5 * wander * wander + bristle * 0.3, 0.0, 1.4);
    heat = floor(heat * 5.0 + id * 0.7) / 5.0;
    vec3 ember = mix(vec3(0.55, 0.03, 0.06), vec3(1.5, 0.32, 0.04), smoothstep(0.15, 0.6, heat));
    ember = mix(ember, vec3(1.9, 1.05, 0.3), smoothstep(0.7, 1.1, heat));
    float live = smoothstep(0.1, 0.3, heat);
    color = mix(color * vec3(0.55, 0.38, 0.5) + vec3(0.03, 0.01, 0.02), ember * pow(emitted.rrr, vec3(1.0, 0.8, 0.4)), live); // blown on, they go orange before they go white
  } else {
    if (glow > 0.45) color += albedo * vec3(0.22, 0.144, 0.048) * smoothstep(0.02, 0.09, vObj.y);
    else if (glow > 0.05) color += albedo * vec3(0.175, 0.05, 0.025) * (1.0 - toEye);
    color += emitted;
  }

  if (vMat.w > 0.0) {
    // the outline: a darker cousin of the paint it goes round
    vec3 line = mix(vec3(0.075, 0.02, 0.075), albedo * albedo * vec3(0.5, 0.3, 0.4), 0.55);
    color = line * (0.5 + 0.9 * clamp(lamp, 0.0, 1.0)) + vec3(0.02, 0.07, 0.11) * moon;
  }
  return color;
}

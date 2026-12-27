import type { Look } from '../state/ui'

/**
 * What each theme draws behind the frame, on the graphics card. Every scene is a function from a place on
 * the screen to a colour. Places are in CSS pixels from the top left.
 */

export const COMMON = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec2 pointer; uniform float near; uniform float time; uniform float pulse; uniform float px; uniform float light;
uniform vec2 open; uniform float words; uniform float ground;
uniform vec3 trail[12];
uniform vec3 sky; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; uniform vec3 c4; uniform vec3 rim;
out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }
// How much of this pixel is inside a shape, from the distance to its edge.
float cover(float d) { return clamp(.5 - d * px, 0., 1.); }
vec3 outlined(vec3 c, float d, vec3 fill, float w) { c = mix(c, rim, cover(d - w)); return mix(c, fill, cover(d)); }
// Whether there is a sky to speak of. On most screens there is only the bar.
float tall() { return smoothstep(120., 200., ground); }
vec3 draw(vec2 at);
void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y * px - gl_FragCoord.y) / px;
  vec3 c = draw(at);
  // The bar has controls all along it, and on the home screen there are words on the left of the sky.
  float calm = mix(.3, 1., smoothstep(46., 104., at.y)) * mix(.26, 1., max(smoothstep(words, words + 220., at.x), smoothstep(ground - 30., ground + 50., at.y)));
  // Without a hard edge, because nothing else marks where the column begins.
  float within = open.y > open.x ? smoothstep(open.x - 30., open.x + 30., at.x) * smoothstep(open.y + 30., open.y - 30., at.x) : 0.;
  c = mix(sky, c, mix(1., calm, within));
  color = vec4(c + (hash(gl_FragCoord.xy + time) - .5) / 255., 1.);
}
`

/** The simple themes have none. */
export const SCENES: Partial<Record<Look, string>> = {
  // Liquid chrome that a finger could dent.
  obsidian: `
float soft(vec2 p) { return .56 * noise(p) + .29 * noise(p * 2.1 + 9.) + .15 * noise(p * 4.3 + 3.); }
float flow(vec2 p) { float t = time * .045; vec2 w = vec2(soft(p + t), soft(p + vec2(5.2, 1.3) - t)); return soft(p * .8 + w * 2.4 + t * .4); }
vec3 draw(vec2 at) {
  vec2 q = at / vec2(760., 520.); vec2 m = pointer / vec2(760., 520.);
  float d = length(q - m);
  q += (q - m) * exp(-d * d * 5.) * near * .5 + normalize(q - m + .0001) * sin(d * 22. - pulse * 16.) * pulse * .05;
  float e = .018, h = flow(q);
  vec3 n = normalize(vec3(h - flow(q + vec2(e, 0)), h - flow(q + vec2(0, e)), .021));
  float r = n.y * .7 + n.x * .45 + h * .55;
  float band = .5 + .5 * sin(r * 9. + time * .1);
  float edge = pow(band, 5.), gold = pow(.5 + .5 * sin(r * 9. + 1.1 + time * .1), 26.);
  vec3 c = mix(sky, c3, .5 * band + .3 * (1. - n.z));
  c = mix(c, c1, edge * mix(.4, .95, light));
  return mix(c, c2, gold * .85);
}`,
  // A sun with a face, which watches where you go.
  toon: `
float cloud(vec2 p) {
  float d = length(p) - 25.;
  d = min(d, length(p - vec2(-30, 9)) - 17.); d = min(d, length(p - vec2(29, 7)) - 19.); d = min(d, length(p - vec2(12, -13)) - 18.);
  return max(d, p.y - 19.);
}
vec3 draw(vec2 at) {
  vec2 s = vec2(open.y - 190., min(ground * .56, 170.) + sin(time * .8) * 4. - pulse * 26.);
  vec2 p = at - s;
  float a = atan(p.y, p.x) + time * .06;
  vec3 c = mix(sky, c3, smoothstep(-.03, .03, sin(a * 11.)) * smoothstep(760., 120., length(p)) * .9);
  for (float i = 0.; i < 34.; i++) {
    vec2 o = vec2(hash(vec2(i, 1.)) * size.x, hash(vec2(i, 5.)) * size.y);
    vec2 k = abs(at - o); float r = (2. + 3.5 * hash(vec2(i, 9.))) * (.7 + .3 * sin(time * 2. + i * 3.));
    c = mix(c, mix(c2, vec3(1.), .4), cover(k.x * .8 + k.y * .8 + k.x * k.y * .35 - r) * (1. - light));
  }
  float hill = ground - 26. - 15. * sin(at.x * .0075 + 1.) - 8. * sin(at.x * .017);
  float hill2 = ground - 42. - 20. * sin(at.x * .006 + 3.4);
  if (ground > 150.) { c = outlined(c, hill2 - at.y, mix(c4, sky, .42), 3.); }
  // On the bar alone it would only be in the way.
  if (ground < 150.) return c;
  float big = 54. + pulse * 12.;
  // Rays of its own, turning the other way.
  float star = length(p) - big - 13. - 7. * cos(atan(p.y, p.x) * 12. - time * .5);
  if (light > .5) c = outlined(c, star, mix(c2, vec3(1., .45, .1), .45), 3.);
  c = outlined(c, length(p) - big, c2, 3.);
  if (length(p) < big) {
    if (light < .5) for (float i = 0.; i < 3.; i++) c = mix(c, c2 * .86, cover(length(p - vec2(-30. + i * 33., 27. - i * 26. + i * i * 11.)) - 7. + i));
    vec2 look = normalize(pointer - s + .001) * min(6., length(pointer - s) * .05) * near;
    float blink = smoothstep(.0, .05, abs(fract(time * .23) - .5) - .012);
    for (float side = -1.; side < 2.; side += 2.) {
      vec2 eye = p - vec2(side * 17., -9.);
      c = outlined(c, length(eye / vec2(1., mix(.12, 1.25, blink))) - 10.5, vec3(1.), 2.4);
      c = mix(c, rim, cover(length(eye - look) - 5.2) * blink);
      c = mix(c, vec3(1.), cover(length(eye - look - vec2(-1.8, -2.)) - 1.6) * blink);
      c = mix(c, mix(c2, vec3(1., .35, .4), .6), cover(length((p - vec2(side * 33., 9.)) / vec2(1.4, 1.)) - 5.));
    }
    vec2 g = p - vec2(0, 11.);
    float smile = abs(length(g) - 13. - pulse * 3.) - 1.7;
    c = mix(c, rim, cover(smile) * step(3., g.y));
    if (pulse > .05) c = outlined(c, max(length(g) - 14., 2. - g.y), vec3(.85, .2, .3), 2.4);
  }
  for (float i = 0.; i < 4.; i++) {
    float w = size.x + 260.;
    vec2 o = vec2(mod(hash(vec2(i, 3.)) * w + time * (5. + 4. * i), w) - 130., 62. + hash(vec2(i, 8.)) * max(40., min(ground, 260.) - 130.));
    // Clouds drift out of the way.
    vec2 away = o - pointer; o += normalize(away + .01) * 30. * exp(-dot(away, away) / 14000.) * near;
    c = outlined(c, cloud((at - o) / (1. + .25 * sin(i * 4.))), c1, 3.);
  }
  if (ground > 150.) c = outlined(c, hill - at.y, c4, 3.);
  return c;
}`,
  // Soft balls of clay that run together and get out of your way.
  clay: `
vec3 draw(vec2 at) {
  vec3 c = sky;
  float w = open.y - open.x, field = 0., weight = 0., under = 0.; vec2 slope = vec2(0); vec3 dye = vec3(0);
  for (int i = 0; i < 8; i++) {
    float f = float(i), h = hash(vec2(f, 2.));
    vec2 o = vec2(open.x + w * (.46 + .1 * f) + sin(time * (.18 + .07 * h) + f * 2.) * 46., (i % 2 == 0 ? 96. : min(ground, 260.) - 34.) + cos(time * (.22 + .06 * h) + f) * 22.);
    if (i > 5) o = vec2(size.x * (i == 6 ? .02 : .55) + sin(time * .1 + f) * 50., size.y * (i == 6 ? .97 : 1.) + cos(time * .13) * 20.);
    vec2 away = o - pointer; o += normalize(away + .01) * 70. * exp(-dot(away, away) / 22000.) * near;
    float r = (32. + 30. * h) * (1. + pulse * .4 * sin(pulse * 9. + f));
    vec2 v = at - o; float k = r * r / (dot(v, v) + 30.);
    field += k; weight += k * k * k; slope += -2. * v * k / (dot(v, v) + 30.);
    vec2 u = v - vec2(10., 24.); under += r * r / (dot(u, u) + 60.);
    dye += k * k * k * (i % 4 == 0 ? c1 : i % 4 == 1 ? c2 : i % 4 == 2 ? c3 : c4);
  }
  dye /= max(weight, .0001);
  c *= 1. - smoothstep(.55, 1.4, under) * .2;
  float inside = smoothstep(1., 1. + 1.4 * length(slope) / px, field);
  // As round as a ball near the edge, and flat on top.
  float height = 1. - 1. / max(field, 1.);
  vec3 n = normalize(vec3(-normalize(slope + .00001) * pow(1. - height, .8), .25 + height));
  float shine = dot(n, normalize(vec3(-.5, -.75, .75)));
  vec3 body = dye * (.68 + .42 * shine) + pow(max(shine, 0.), 18.) * .38 + .025 * (noise(at * .35) - .5);
  body = mix(body, dye * 1.08, .25 * smoothstep(.5, 0., height) * max(n.y, 0.));
  return mix(c, body, inside * mix(1., tall(), step(open.x, at.x) * step(at.x, open.y) * step(at.y, 120.)));
}`,
  // An invader patrols the edge of the page, hurries after the pointer, and jumps for joy.
  arcade: `
const int A[8] = int[8](260, 136, 508, 886, 2047, 1533, 1285, 216);
const int B[8] = int[8](260, 1161, 1533, 1911, 2047, 1022, 260, 514);
vec3 draw(vec2 at) {
  float u = 4.; vec2 p = floor(at / u) * u; float g = floor(ground / u) * u;
  float dither = mod(p.x / u + p.y / u, 2.) * .5;
  float up = clamp(p.y / max(g, 90.), 0., 1.);
  vec3 c = mix(sky, c3, floor((up * up * 1.1 + dither * .13) * 6.) / 6.);
  if (light < .5) {
    vec2 id = floor(p / 28.); float h = hash(id + 3.);
    vec2 o = floor(vec2(hash(id), hash(id + 8.)) * 6.) * u;
    vec2 q = p - id * 28. - o;
    float on = step(.62, h) * step(.35, fract(time * (.15 + h * .3) + h * 9.));
    if (abs(q.x) < 1. && abs(q.y) < 1.) c = mix(c, h > .92 ? c2 : vec3(1.), on * .85);
  } else for (float i = 0.; i < 4.; i++) {
    vec2 o = vec2(floor(mod(hash(vec2(i, 3.)) * size.x + time * (8. + 5. * i), size.x + 200.) / u) * u - 100., 72. + floor(hash(vec2(i, 4.)) * 18.) * u * tall());
    vec2 q = abs(p - o); if ((q.x < 44. && q.y < 6.) || (q.x < 30. && p.y - o.y > -14. && p.y < o.y) || (q.x < 14. && p.y - o.y > -22. && p.y < o.y)) c = c1;
  }
  if (ground > 150.) {
    vec2 s = floor(vec2(open.y - 170., g - 110. - pulse * 20.) / u) * u;
    float d = length(p - s);
    if (d < 46.) c = mix(c2, c1, light > .5 ? 0. : step(18., p.y - s.y) * step(8., mod(p.y - s.y, 16.)));
    float far = g - 26. - floor(fbm(vec2(floor((p.x + time * 6. + pointer.x * .03) / 8.) * .07, 1.)) * 17.) * u;
    float close = g - 8. - floor(noise(vec2(floor((p.x + time * 14. + pointer.x * .07) / 12.) * .24, 7.)) * 11.) * u;
    if (p.y > far) c = mix(c3, sky, light > .5 ? .2 : .25);
    if (p.y > close) c = mix(c4, sky, light > .5 ? .12 : .62);
    if (p.y > close && p.y < close + u * 1.5) c = c4;
    // It walks by itself until there is something to follow.
    float from = max(words + 40., open.x + 40.), to = open.y - 60.;
    float x = near > .3 ? clamp(pointer.x, from, to) : mix(from, to, .5 + .5 * sin(time * .12));
    float jump = abs(sin((1. - pulse) * 9.42)) * pulse * 90.;
    vec2 q = floor((at - vec2(floor((x - 16.) / u) * u, g - 36. - floor(jump / u) * u)) / 3.);
    if (q.x >= 0. && q.x < 11. && q.y >= 0. && q.y < 8.) {
      int row = fract(time * 1.2) > .5 || pulse > .05 ? B[int(q.y)] : A[int(q.y)];
      if (((row >> int(q.x)) & 1) == 1) c = light > .5 ? vec3(.83, .07, .23) : c1;
    }
  }
  return light > .5 ? c : c * (.94 + .06 * step(2., mod(at.y, 4.)));
}`,
  // Doodles that will not sit still, and a pencil where the pointer has been.
  sketch: `
float line(vec2 p, vec2 a, vec2 b) { vec2 v = b - a; return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0., 1.)); }
float ring(vec2 p, vec2 r) { return abs(length(p / r) - 1.) * min(r.x, r.y); }
vec3 draw(vec2 at) {
  // Redrawn by hand, a few times a second.
  float beat = floor(time * 3.5);
  vec2 p = at + (vec2(noise(at * .045 + beat * 7.), noise(at * .045 + beat * 3. + 40.)) - .5) * 4.5;
  float grain = noise(at * vec2(.9, .8)) * .6 + noise(at * 2.7) * .4;
  vec3 c = sky * (light > .5 ? .955 + .09 * noise(at * vec2(.02, .5)) : 1.);
  if (light < .5) c += .035 * smoothstep(.4, .9, fbm(at * vec2(.006, .014)));
  float d = 1e3;
  vec2 o = vec2(open.y - 200., min(ground * .58, 180.));
  if (ground > 150.) {
    vec2 q = p - o; float s = .32, k = .947; vec2 t = vec2(q.x * k + q.y * s, q.y * k - q.x * s);
    d = min(d, ring(q, vec2(40.)));
    d = min(d, max(ring(t, vec2(74., 17.)), length(q) < 41. && t.y < 0. ? 9. : 0.));
    for (float i = 0.; i < 5.; i++) d = min(d, max(line(q, vec2(-14. + i * 9., 34. - i * 2.), vec2(8. + i * 7., 12. - i * 3.)), length(q) - 38.));
    float a = time * .35; vec2 moon = vec2(cos(a) * 118., sin(a) * 52.);
    d = min(d, ring(q - moon, vec2(9.)));
    float dash = step(.5, fract(atan(q.y / 52., q.x / 118.) * 8.));
    d = min(d, ring(q, vec2(118., 52.)) + dash * 9.);
    for (float i = 0.; i < 7.; i++) {
      vec2 v = p - vec2(mix(max(words + 60., open.x + 80.), open.y - 40., hash(vec2(i, 2.))), 60. + hash(vec2(i, 7.)) * (ground - 100.));
      if (length(v + p * 0.) < 20. && length(q) > 150.) { d = min(d, line(v, vec2(-6, 0), vec2(6, 0))); d = min(d, line(v, vec2(0, -7), vec2(0, 7))); d = min(d, line(v, vec2(-3.5, -3.5), vec2(3.5, 3.5))); }
    }
    // A paper plane, off somewhere.
    vec2 v = p - vec2(mod(time * 26., size.x + 500.) - 60., 92. + sin(time * .7) * 22.);
    d = min(d, min(min(line(v, vec2(-26, -9), vec2(20, 0)), line(v, vec2(20, 0), vec2(-20, 13))), min(line(v, vec2(-26, -9), vec2(-14, 3)), min(line(v, vec2(-14, 3), vec2(20, 0)), line(v, vec2(-14, 3), vec2(-20, 13))))));
    for (float i = 1.; i < 5.; i++) d = min(d, line(v, vec2(-34. - i * 15., 5. + sin(i + time) * 4.), vec2(-41. - i * 15., 5. + sin(i + .4 + time) * 4.)));
  }
  float press = smoothstep(.16, .5, grain + .12);
  c = mix(c, c1, cover(d - 1.1) * press * .82);
  float mark = 0.;
  for (int i = 0; i < 11; i++) if (trail[i].z > 0. && trail[i + 1].z > 0.) mark = max(mark, cover(line(p, trail[i].xy, trail[i + 1].xy) - 1.4) * trail[i + 1].z);
  c = mix(c, c2, mark * press);
  if (pulse > 0. && ground > 150.) { vec2 q = p - o; float a = atan(q.y, q.x) * 12. / 6.2832; float r = length(q); float burst = abs(fract(a) - .5) * r * .5; c = mix(c, c2, cover(burst - 1.4) * step(90. + (1. - pulse) * 60., r) * step(r, 118. + (1. - pulse) * 90.) * pulse); }
  return c;
}`,
  // The wallpaper everybody had.
  desktop: `
float bayer(vec2 p) { ivec2 i = ivec2(mod(p, 4.)); int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(m[i.y * 4 + i.x]) + .5) / 16.; }
vec3 draw(vec2 at) {
  if (at.x < open.x + 2. || at.x > open.y - 2. || at.y < 12.) return c3;
  vec2 p = floor(at / 2.) * 2.;
  vec2 q = vec2(p.x * .0052 + time * .012, p.y * .0098);
  float d = length(p - pointer);
  float puff = fbm(q + .55 * vec2(fbm(q * 1.7 + time * .008), fbm(q * 1.7 + 4.)));
  puff += .16 * exp(-d * d / 9000.) * near + pulse * .16;
  float level = smoothstep(.42, .74, puff);
  vec3 c = mix(c2, mix(c2, c1, .3), p.y / max(ground, 200.) * .6);
  return mix(c, c1, floor(level * 4. + bayer(at / 2.)) / 4.);
}`,
  // The road, the grid and the sun at the end of it.
  neon: `
vec3 draw(vec2 at) {
  float home = tall(), hy = mix(size.y * 2., ground - 58., home);
  float cx = mix(max(words, open.x), open.y, .6) - (pointer.x - size.x * .5) * .025 * near;
  float up = clamp(at.y / max(hy, 1.), 0., 1.);
  vec3 c = mix(sky, c4, up * up * mix(.4, .95, home));
  vec2 id = floor(at / 34.); float h = hash(id);
  vec2 o = (id + .15 + .7 * vec2(hash(id + 4.), hash(id + 9.))) * 34.;
  c += (1. - light) * vec3(.9, .8, 1.) * step(.7, h) * cover(length(at - o) - .7) * (.35 + .65 * pow(.5 + .5 * sin(time * (1. + h) + h * 40.), 2.)) * (1. - up * .6);
  float r = 104. + pulse * 14.; vec2 s = at - vec2(cx, hy - 46.);
  float k = s.y / r * .5 + .5;
  c += mix(1., .35, light) * c1 * exp(-max(length(s) - r, 0.) / 60.) * .42 * home;
  float gap = step(mix(1.2, .1, k) , fract((s.y - time * 4.) / 17.) + step(k, .38) * 2.);
  if (at.y < hy) c = mix(c, mix(c2, c1, smoothstep(.05, .8, k)), cover(length(s) - r) * gap * home);
  // Hills, drawn with a ruler.
  float x = (at.x - cx) / 70., cell = floor(x), f = fract(x);
  float rise = smoothstep(1.4, 5., abs(x)) * 62.;
  float ridge = mix(hash(vec2(cell, 2.)), hash(vec2(cell + 1., 2.)), f) * rise;
  if (at.y < hy && at.y > hy - ridge) {
    float edge = min(abs(at.y - hy + ridge), abs(f - .5) < .49 ? 9. : 0.);
    c = mix(mix(sky, c4, .4), c3, cover(edge - .7) * .8);
  }
  if (at.y >= hy && home > 0.) {
    float z = 1. / ((at.y - hy) / 58. + .035);
    float gx = abs(fract((at.x - cx) * z / 190. + .5) - .5) / (z / 190.), gy = abs(fract(z * .9 + time * (.35 + pulse * 2.)) - .5) / (z * z * .9 / 58.);
    vec3 floor_ = mix(sky, c4, .55);
    float wire = max(cover(gx - .7), cover(gy - .7)) + .3 * exp(-min(gx, gy) * .22);
    c = mix(floor_, c3 * mix(1., .85, light), min(wire, 1.) * (.5 + .5 * smoothstep(0., 30., at.y - hy)));
    c = mix(c, c1, exp(-(at.y - hy) * .16));
  }
  return c;
}`,
  // Mountains in the mist. The pointer leaves drops on wet paper.
  ink: `
vec3 draw(vec2 at) {
  float fibre = noise(at * vec2(.012, .6)) * .5 + noise(at * vec2(.5, .02) + 9.) * .3 + noise(at * 1.3) * .2;
  vec3 c = sky * (1. + (fibre - .5) * mix(.16, .05, light));
  if (ground > 150.) {
    vec2 s = vec2(open.y - 210., ground - 118. - pulse * 14.);
    float edge = length(at - s) - 46. - pulse * 6. + (fbm(at * .06) - .5) * 5.;
    c = mix(c, c2, cover(edge) * (.86 - .22 * fbm(at * vec2(.02, .09))));
    for (float i = 0.; i < 3.; i++) {
      float x = at.x * (.0052 - i * .0009) + i * 13. + time * .0016 * (i + 1.) + pointer.x * .00006 * (i + 1.) * near;
      float peak = fbm(vec2(x, i)) ; peak = pow(peak, 1.6) * (210. - i * 42.) * smoothstep(open.x + 60., open.x + (open.y - open.x) * (.75 - i * .1), at.x);
      float d = at.y - (ground - peak - 6. + (noise(vec2(at.x * .09, i)) - .5) * 5.);
      // Wet at the ridge, dry in the mist below it.
      float wash = smoothstep(-1.5, 1.5, d) * exp(-max(d, 0.) / (26. + 24. * noise(at * vec2(.02, .01) + i))) * (.34 + .17 * i);
      wash *= .75 + .5 * fbm(at * vec2(.03, .012) + i * 3.);
      c = mix(c, mix(c3, c1, .35 + .3 * i), clamp(wash, 0., 1.));
    }
    // Two birds.
    for (float i = 0.; i < 2.; i++) {
      vec2 b = at - vec2(open.y - 380. - i * 42. + sin(time * .2 + i) * 26., 96. + i * 17. + cos(time * .27 + i * 2.) * 9.);
      float flap = 4. + 3.5 * sin(time * 3.2 + i * 2.);
      c = mix(c, c1, cover(abs(b.y + abs(b.x) * flap * .09 - flap * .35 + b.x * b.x * .03) - 1.1 + abs(b.x) * .075) * step(abs(b.x), 11.) * .8);
    }
  }
  float blot = 0.;
  for (int i = 0; i < 12; i++) { float age = 1. - trail[i].z; vec2 v = at - trail[i].xy; float r = 5. + 34. * sqrt(age); blot += trail[i].z * exp(-dot(v, v) / (r * r)) * step(.001, trail[i].z); }
  blot *= .7 + .9 * fbm(at * .05);
  return mix(c, c1, smoothstep(.12, 1.5, blot) * .5);
}`,
}

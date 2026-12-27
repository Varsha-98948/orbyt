import { useEffect, useRef } from 'react'
import { useStore } from '../state/feedback'
import { lookStore, pulseStore, themeStore, type Look } from '../state/ui'
import { still } from './motion'

/**
 * What moves behind the frame. Each look draws one small picture on the graphics card. It answers the
 * pointer and finished tasks, rests when nobody is doing anything, and is only ever decoration: without
 * WebGL, or with reduced motion, the frame is a plain or motionless one.
 */

const COMMON = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec2 pointer; uniform float near; uniform float time; uniform float pulse; uniform float px; uniform float sunX; uniform float frame; uniform float words;
uniform vec3 sky; uniform vec3 deep; uniform vec3 air; uniform vec3 sun;
out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m);
void main() {
  // From the top left, in CSS pixels.
  vec2 at = vec2(gl_FragCoord.x, size.y * px - gl_FragCoord.y) / px;
  vec3 c = draw(at, at / size, at / size.y, pointer / size.y);
  // The sidebar holds words, so it stays calmer than the open sky.
  float calm = mix(.42, 1., smoothstep(frame * .8, frame * 1.25, at.x));
  calm *= mix(1., .55, smoothstep(.0, .6, at.y / size.y) * step(at.x, frame));
  // The bar has controls all along it, and on the home screen there are words on the left of the sky.
  float open = step(frame, at.x);
  calm *= mix(1., mix(.3, 1., smoothstep(44., 120., at.y)), open);
  calm *= mix(1., mix(.3, 1., smoothstep(words, words + 260., at.x)), open);
  c = mix(sky, c, calm);
  color = vec4(c + (hash(gl_FragCoord.xy + time) - .5) / 255., 1.);
}
`

const PICTURES: Partial<Record<Look, string>> = {
  aurora: `
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m) {
  float t = time * .05;
  vec3 c = mix(deep, sky, smoothstep(0., .5, uv.y));
  float pull = exp(-dot(q - m, q - m) * 9.) * near;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float x = q.x * (1.1 + f * .35) + f * 3.1;
    float fold = fbm(vec2(x + t * (1. + f * .4), t * .8 + f * 5.));
    float hem = .1 + f * .075 + (fold - .5) * .34 + pull * .07;
    float d = hem - q.y;
    float curtain = smoothstep(-.012, .03, d) * exp(-max(d, 0.) * (5. - f));
    float rays = .35 + .65 * noise(vec2(x * 14. + fold * 9., t * 3. + f));
    vec3 ink = mix(air, sun, clamp(.15 + f * .25 + fold * .5, 0., 1.));
    c += ink * curtain * rays * (.5 - f * .1) * (1. + pull * .8 + pulse * 1.2);
  }
  float s = hash(floor(at / 3.));
  c += vec3(.8) * step(.9975, s) * (.25 + .3 * sin(time * (1. + s * 3.) + s * 90.)) * smoothstep(.3, .0, uv.y);
  return c;
}`,
  deep: `
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m) {
  float t = time * .1;
  float shaft = fbm(vec2(q.x * 3. + q.y * 1.4 + t * .5, t * .6));
  vec3 c = mix(mix(sky, air, .26 * shaft + .05), deep, smoothstep(0., .8, uv.y));
  float close = exp(-dot(q - m, q - m) * 26.) * near;
  c += sun * close * .1;
  for (int i = 0; i < 3; i++) {
    float f = float(i), cell = 22. + f * 15.;
    vec2 p = at + vec2(sin(t + f) * 26., time * (3. + f * 2.) + sin(t * 1.3 + at.x * .01) * 12.);
    // Water parts around the pointer.
    p -= normalize(q - m + .0001) * close * 14.;
    vec2 id = floor(p / cell), g = fract(p / cell) - .5;
    float h = hash(id + f * 31.);
    vec2 o = (vec2(hash(id + 7.), hash(id + 19.)) - .5) * .7;
    float d = length(g - o) * cell;
    float on = step(.62, h) * (.2 + .8 * pow(.5 + .5 * sin(time * (.4 + h) + h * 60.), 3.));
    float spark = (exp(-d * d * .5) + exp(-d * .42) * .28) * on;
    c += mix(air, sun, h) * spark * (.34 + close * 2.6 + pulse * 2.2);
  }
  return c;
}`,
  contour: `
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m) {
  float t = time * .02;
  float d = length(q - m);
  float h = fbm(q * 2.1 + vec2(t, -t * .7)) + .5 * fbm(q * .9 - t);
  h += .26 * exp(-d * d * 22.) * near;
  h += .1 * sin(d * 30. - pulse * 14.) * pulse * exp(-d * 1.4);
  float lines = h * 26.;
  float w = fwidth(lines);
  float a = abs(fract(lines - .5) - .5) / w;
  float line = 1. - smoothstep(.35, 1.25, a);
  float major = step(.5, 1. - abs(mod(floor(lines + .5), 5.)));
  vec3 land = mix(sky, mix(sky, air, .3), smoothstep(.35, 1.05, h));
  vec3 ink = mix(air, sun, clamp(major * .75 + exp(-d * d * 22.) * near * .6 + pulse * .6, 0., 1.));
  return mix(land, ink, line * (.2 + .34 * major + .3 * exp(-d * d * 16.) * near));
}`,
  phosphor: `
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m) {
  float cell = 9.;
  vec2 id = floor(at / cell), g = fract(at / cell) - .5;
  vec2 c0 = id * cell / size.y;
  float d = length(c0 - m);
  float wave = fbm(c0 * vec2(3.2, 5.) + vec2(time * .09, -time * .05));
  float level = smoothstep(.42, .8, wave) * .75;
  level += .9 * exp(-d * d * 60.) * near;
  level += pulse * exp(-pow((d - (1. - pulse) * 1.4) * 9., 2.));
  // Now and then a column prints something.
  float col = hash(vec2(id.x, 3.)), fall = fract(time * (.05 + col * .08) + col * 9.);
  level += step(.93, col) * smoothstep(.16, 0., fall * 1.3 - uv.y) * step(uv.y, fall * 1.3) * .8;
  level = floor(clamp(level, 0., 1.) * 5.) / 5.;
  float r = .1 + .27 * level;
  float dot = 1. - smoothstep(r, r + 1.2 / (cell * px), max(abs(g.x), abs(g.y)));
  vec3 c = sky + mix(air, sun, level) * dot * (.1 + level * .62);
  return c * (.93 + .07 * sin(at.y * 3.14159 / 1.5));
}`,
  press: `
float screen(vec2 at, float a, float cell, float amount) {
  float s = sin(a), k = cos(a);
  vec2 g = fract(mat2(k, -s, s, k) * at / cell) - .5;
  float r = sqrt(clamp(amount, 0., 1.)) * .62;
  return 1. - smoothstep(r - .7 / (cell * px), r + .7 / (cell * px), length(g));
}
vec3 draw(vec2 at, vec2 uv, vec2 q, vec2 m) {
  float ratio = size.x / size.y;
  // A printed sun, where the real one is in the day. It leans towards the pointer.
  vec2 s = vec2(mix(frame / size.y, ratio, .6 + .3 * sunX), .2) + (m - vec2(ratio * .6, .3)) * .05 * near;
  float d = length(q - s);
  float disc = smoothstep(.235, .225, d);
  float shade = smoothstep(.9, .1, d) * .34 + .1 * fbm(q * 3. + time * .02) + pulse * .3 * smoothstep(1.2, .2, abs(d - (1. - pulse) * 1.2) * 4.);
  shade += .22 * exp(-dot(q - m, q - m) * 26.) * near;
  vec3 c = mix(sky, deep, .25);
  c = mix(c, mix(sky, air, .72), screen(at, .26, 7., shade));
  c = mix(c, sun, screen(at + 2.5, 1.31, 7., disc * (.74 - .7 * smoothstep(.0, .42, q.y))) * .88);
  float grain = hash(floor(at * px)) - .5;
  return c + grain * .035;
}`,
}

const UNIFORMS = ['size', 'pointer', 'near', 'time', 'pulse', 'px', 'sunX', 'frame', 'words', 'sky', 'deep', 'air', 'sun'] as const

/** Reads a colour token as three numbers, whatever it is mixed from. */
function readColor(probe: CanvasRenderingContext2D, el: HTMLElement, token: string): [number, number, number] {
  el.style.color = `var(${token})`
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = getComputedStyle(el).color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

function start(canvas: HTMLCanvasElement, picture: string, { small, sunX }: { small: boolean; sunX: number }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' })
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!gl || !probe) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0, 1); }'], [gl.FRAGMENT_SHADER, COMMON + picture]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('The backdrop could not be drawn.', gl.getShaderInfoLog(shader))
      return null
    }
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  const at = Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(program, u)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>

  let frame = 0
  let last = 0
  let clock = 40 // Some way in, so that nothing starts from an empty picture.
  let busyUntil = 0
  let pulse = 0
  let near = 0
  const target = { x: -999, y: -999, near: 0 }
  const pointer = { x: -999, y: -999 }
  const calm = still()
  const color = document.createElement('i')
  color.hidden = true
  canvas.parentElement!.append(color)
  let colors: Record<'sky' | 'deep' | 'air' | 'sun', [number, number, number]>

  const paint = () => {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const scale = small ? 1 : Math.min(devicePixelRatio, 1.5)
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    gl.uniform2f(at.size, width, height)
    gl.uniform1f(at.px, scale)
    gl.uniform2f(at.pointer, pointer.x, pointer.y)
    gl.uniform1f(at.near, near)
    gl.uniform1f(at.time, clock)
    gl.uniform1f(at.pulse, pulse)
    gl.uniform1f(at.sunX, sunX)
    gl.uniform1f(at.frame, document.querySelector<HTMLElement>('aside.sidebar')?.offsetWidth ?? 0)
    // Far off the left edge when there are none.
    gl.uniform1f(at.words, document.querySelector('.today > div')?.getBoundingClientRect().right ?? -999)
    for (const name of ['sky', 'deep', 'air', 'sun'] as const) gl.uniform3f(at[name], ...colors[name])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const read = () => {
    colors = { sky: readColor(probe, color, '--sky'), deep: readColor(probe, color, '--sky-deep'), air: readColor(probe, color, '--air'), sun: readColor(probe, color, '--sun') }
  }
  const tick = (now: number) => {
    frame = 0
    // Thirty pictures a second are plenty for something this slow.
    if (now - last < 30) return void (frame = requestAnimationFrame(tick))
    const step = Math.min(0.1, (now - last) / 1000)
    last = now
    // It slows to a halt when nobody is doing anything, and so does the graphics card.
    const pace = Math.min(1, Math.max(0, (busyUntil - now) / 4000))
    clock += step * pace
    pulse = Math.max(0, pulse - step * 0.8)
    if (pointer.x < -900) Object.assign(pointer, { x: target.x, y: target.y })
    pointer.x += (target.x - pointer.x) * Math.min(1, step * 9)
    pointer.y += (target.y - pointer.y) * Math.min(1, step * 9)
    near += (target.near - near) * Math.min(1, step * 5)
    paint()
    if ((pace > 0 || pulse > 0) && document.visibilityState === 'visible') frame = requestAnimationFrame(tick)
  }
  const wake = (ms = 20_000) => {
    busyUntil = Math.max(busyUntil, performance.now() + ms)
    if (!calm && !frame && document.visibilityState === 'visible') {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    Object.assign(target, { x: e.clientX, y: e.clientY, near: 1 })
    wake()
  }
  const onLeave = () => { target.near = 0; wake(3000) }
  const onWake = () => wake()
  const recolor = () => { read(); paint(); wake(3000) }
  read()
  paint()
  wake()
  window.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('pointerleave', onLeave)
  window.addEventListener('keydown', onWake)
  document.addEventListener('visibilitychange', onWake)
  const resized = new ResizeObserver(paint)
  resized.observe(canvas)
  // The colours change with the mode.
  const recolored = new MutationObserver(recolor)
  recolored.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tone', 'data-look', 'data-theme'] })
  return {
    pulse(strength: number) {
      if (calm) return
      pulse = strength
      wake()
    },
    stop() {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('keydown', onWake)
      document.removeEventListener('visibilitychange', onWake)
      resized.disconnect()
      recolored.disconnect()
      color.remove()
    },
  }
}

export function Backdrop({ sunX = 0.3 }: { sunX?: number }) {
  const look = useStore(lookStore)
  useStore(themeStore)
  return PICTURES[look] ? <Picture key={look} picture={PICTURES[look]} small={look === 'aurora' || look === 'deep'} sunX={sunX} /> : null
}

function Picture({ picture, small, sunX }: { picture: string; small: boolean; sunX: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const running = start(ref.current!, picture, { small, sunX })
    if (!running) return
    let seen = pulseStore.get().count
    const stop = pulseStore.subscribe(() => {
      const { count, clear } = pulseStore.get()
      if (count !== seen) running.pulse(clear ? 1 : 0.55)
      seen = count
    })
    return () => { stop(); running.stop() }
  }, [picture, small, sunX])
  return <div className="backdrop" aria-hidden><canvas ref={ref} /></div>
}

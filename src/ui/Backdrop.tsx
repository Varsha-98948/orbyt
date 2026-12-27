import { useEffect, useRef } from 'react'
import { useStore } from '../state/feedback'
import { styleStore } from '../state/style'
import { lookStore, pulseStore, type Look } from '../state/ui'
import { still } from './motion'
import { COMMON, SCENES } from './scenes'

/**
 * What moves behind the frame. Each theme draws its own scene on the graphics card. It answers the
 * pointer and finished tasks, rests when nobody is doing anything, and is only ever decoration: without
 * WebGL, or with reduced motion, the frame is a plain or motionless one. It also holds still where there
 * is no graphics card, because the processor would have to draw every picture.
 */

const COLORS = { sky: '--f-bg', c1: '--c1', c2: '--c2', c3: '--c3', c4: '--c4', rim: '--rim' } as const
type ColorName = keyof typeof COLORS
const UNIFORMS = ['size', 'pointer', 'near', 'time', 'pulse', 'px', 'light', 'open', 'words', 'ground', 'trail', 'sky', 'c1', 'c2', 'c3', 'c4', 'rim'] as const
const TRAIL = 12
/** Drawn at one pixel per CSS pixel: these are soft, or made of squares anyway. */
const COARSE: ReadonlySet<Look> = new Set(['obsidian', 'clay', 'arcade', 'desktop', 'ink'])

/** Drivers that draw on the processor. Some browsers call them fast all the same. */
const ON_PROCESSOR = /swiftshader|llvmpipe|softpipe|software|basic render/i
const drawnByProcessor = (gl: WebGL2RenderingContext) => {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return ON_PROCESSOR.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}

/** Reads a colour token as three numbers, whatever it is mixed from. */
function readColor(probe: CanvasRenderingContext2D, el: HTMLElement, token: string): [number, number, number] {
  el.style.color = `var(${token})`
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = getComputedStyle(el).color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

function start(canvas: HTMLCanvasElement, scene: string, { small }: { small: boolean }) {
  const wanted: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }
  const quick = canvas.getContext('webgl2', { ...wanted, failIfMajorPerformanceCaveat: true })
  const gl = quick ?? canvas.getContext('webgl2', wanted)
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!gl || !probe) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0, 1); }'], [gl.FRAGMENT_SHADER, COMMON + scene]] as const) {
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
  const calm = !quick || drawnByProcessor(quick) || still() || styleStore.get().motion !== undefined
  const color = document.createElement('i')
  color.hidden = true
  canvas.parentElement!.append(color)
  let colors: Record<ColorName, [number, number, number]>
  let light = 0
  // Where the pointer has been, newest first, each with what is left of its life.
  const trail = new Float32Array(TRAIL * 3)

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
    gl.uniform1f(at.light, light)
    const from = canvas.getBoundingClientRect()
    const column = (canvas.closest('.shell')?.querySelector('.column') ?? canvas).getBoundingClientRect()
    gl.uniform2f(at.open, column.left - from.left, column.right - from.left)
    // Far off the left edge when there are none.
    gl.uniform1f(at.words, (document.querySelector('.shell .today > div')?.getBoundingClientRect().right ?? -999) - from.left)
    // The scene stands on the edge of the page.
    const edge = document.querySelector('.shell .home-board, .auth-edge')?.getBoundingClientRect().top ?? document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? height
    gl.uniform1f(at.ground, edge - from.top)
    gl.uniform3fv(at.trail, trail)
    for (const name of Object.keys(COLORS) as ColorName[]) gl.uniform3f(at[name], ...colors[name])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  const read = () => {
    colors = Object.fromEntries(Object.entries(COLORS).map(([name, token]) => [name, readColor(probe, color, token)])) as typeof colors
    light = document.documentElement.dataset.theme === 'light' ? 1 : 0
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
    for (let i = 2; i < trail.length; i += 3) trail[i] = Math.max(0, trail[i] - step * 0.55)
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
    const { left, top } = canvas.getBoundingClientRect()
    Object.assign(target, { x: e.clientX - left, y: e.clientY - top, near: 1 })
    if (!trail[2] || Math.hypot(trail[0] - target.x, trail[1] - target.y) > 16) {
      trail.copyWithin(3, 0)
      trail.set([target.x, target.y, 1])
    }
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
  // The scene stands on the edge of the page, which moves when it is scrolled.
  const onScroll = () => wake(1500)
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('visibilitychange', onWake)
  const resized = new ResizeObserver(paint)
  resized.observe(canvas)
  // The colours change with the brightness.
  const recolored = new MutationObserver(recolor)
  recolored.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look', 'data-theme', 'style'] })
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
      window.removeEventListener('scroll', onScroll, { capture: true })
      document.removeEventListener('visibilitychange', onWake)
      resized.disconnect()
      recolored.disconnect()
      color.remove()
    },
  }
}

export function Backdrop() {
  const look = useStore(lookStore)
  const { scene, motion } = useStore(styleStore)
  if (!SCENES[look] || scene === 'off') return null
  return <Scene key={`${look} ${motion}`} look={look} soft={scene !== 'full'} />
}

function Scene({ look, soft }: { look: Look; soft: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const running = start(ref.current!, SCENES[look]!, { small: COARSE.has(look) })
    if (!running) return
    let seen = pulseStore.get().count
    const stop = pulseStore.subscribe(() => {
      const { count, clear } = pulseStore.get()
      if (count !== seen) running.pulse(clear ? 1 : 0.6)
      seen = count
    })
    return () => { stop(); running.stop() }
  }, [look])
  return <div className={`backdrop${soft ? ' is-soft' : ''}`} aria-hidden><canvas ref={ref} /></div>
}

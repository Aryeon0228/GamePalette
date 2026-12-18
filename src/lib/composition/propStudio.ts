import type { PropId } from "./props"
import { readMesh, measureProp, TILT_COS, TILT_SIN, type Pose } from "./propMesh"
import { vertexSource, fragmentSource } from "./studioShaders"

export type Model = {
  pose: (turn: number) => Pose
  paint: (pose: Pose, color: HTMLCanvasElement, contact: HTMLCanvasElement) => void
}

const SIZE = 640
const SHADOW = 192
// Only small adjustments to the studio exposure. Grayscale is derived from
// the final color view, with exactly the same lighting, scale and placement.
const EXPOSURE: Partial<Record<PropId, number>> = {
  box: 0.854, cup: 0.87, pencil: 0.815, flower: 1.08, bunny: 1.013,
}

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) throw new Error("WebGL program unavailable")
  for (const [stage, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(stage)
    if (!shader) throw new Error("WebGL shader unavailable")
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(message ?? "Could not link composition shaders")
  }
  return program
}

/** Share a single on-demand renderer across every prop. Dragging, zooming,
 *  and changing the value study reuse the painted layers without a render loop. */
export function createStudio(onLost: () => void, onRestored: () => void) {
  if (!("DecompressionStream" in window)) return null
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = SIZE
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" })
  if (!gl) return null
  const program = compile(gl)
  const u = (name: string) => gl.getUniformLocation(program, name)
  const spin = u("spin"), side = u("side"), center = u("center"), shadow = u("shadow"), gain = u("gain")
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  gl.uniform2f(u("tilt"), TILT_SIN, TILT_COS)
  gl.clearColor(0, 0, 0, 0)
  const buffers: WebGLBuffer[] = []
  const arrays: WebGLVertexArrayObject[] = []
  const lost = (event: Event) => { event.preventDefault(); onLost() }
  canvas.addEventListener("webglcontextlost", lost)
  canvas.addEventListener("webglcontextrestored", onRestored)
  const controller = new AbortController()

  const buffer = (target: number, data: Uint8Array | Uint16Array) => {
    const b = gl.createBuffer()
    if (!b) throw new Error("Mesh buffer unavailable")
    buffers.push(b)
    gl.bindBuffer(target, b)
    gl.bufferData(target, data, gl.STATIC_DRAW)
  }

  const load = async (id: PropId): Promise<Model> => {
    const { vertices, indices } = await readMesh(id, controller.signal)
    if (controller.signal.aborted || gl.isContextLost()) throw new Error("Renderer inactive")
    const array = gl.createVertexArray()
    if (!array) throw new Error("Mesh unavailable")
    arrays.push(array)
    gl.bindVertexArray(array)
    buffer(gl.ARRAY_BUFFER, vertices)
    buffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    const field = (index: number, size: number, type: number, normalized: boolean, offset: number) => {
      gl.enableVertexAttribArray(index)
      gl.vertexAttribPointer(index, size, type, normalized, 16, offset)
    }
    field(0, 3, gl.SHORT, false, 0)
    field(1, 3, gl.BYTE, true, 6)
    field(2, 1, gl.UNSIGNED_BYTE, true, 9)
    field(3, 3, gl.UNSIGNED_BYTE, true, 10)
    field(4, 3, gl.UNSIGNED_BYTE, true, 13)
    const count = indices.length

    return {
      pose: measureProp(id, vertices),
      paint: (pose, color, contact) => {
        if (gl.isContextLost()) return
        gl.bindVertexArray(array)
        gl.uniform2f(spin, pose.cos, pose.sin)
        gl.uniform2f(center, pose.centerX, pose.centerY)
        gl.uniform1f(side, pose.side)
        gl.uniform1f(gain, EXPOSURE[id] ?? 0.96)
        for (const layer of [color, contact]) {
          const size = layer === color ? SIZE : SHADOW
          if (layer.width !== size) layer.width = layer.height = size
          const ctx = layer.getContext("2d")
          if (!ctx) continue
          gl.viewport(0, 0, size, size)
          gl.uniform1i(shadow, layer === contact ? 1 : 0)
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0)
          ctx.clearRect(0, 0, size, size)
          ctx.drawImage(canvas, 0, SIZE - size, size, size, 0, 0, size, size)
        }
      },
    }
  }

  return {
    load,
    dispose() {
      controller.abort()
      canvas.removeEventListener("webglcontextlost", lost)
      canvas.removeEventListener("webglcontextrestored", onRestored)
      arrays.forEach(array => gl.deleteVertexArray(array))
      buffers.forEach(b => gl.deleteBuffer(b))
      gl.deleteProgram(program)
      canvas.width = canvas.height = 1
    },
  }
}

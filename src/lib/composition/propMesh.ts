import { PROPS, propAsset, propSize, type PropId } from "./props"

export const MARGIN = 1.36
const tilt = 31 * Math.PI / 180
export const TILT_SIN = Math.sin(tilt)
export const TILT_COS = Math.cos(tilt)

export type Pose = {
  sin: number
  cos: number
  centerX: number
  centerY: number
  width: number
  height: number
  side: number
}

// A little-endian count, then 16-byte interleaved vertices and uint16 triangles.
// A vertex stores xyz (1/8192 cm), signed normals, visibility, RGB and finish.
// Adjacent vertices often have identical channels. Delta coding each byte
// column before gzip keeps the first five meshes under 170 kB in total.
export function unpackMesh(source: Uint8Array) {
  const count = new DataView(source.buffer, source.byteOffset, source.length).getUint32(0, true)
  const indexStart = 4 + count * 16
  if (count < 3 || count > 65535 || source.length <= indexStart || (source.length - indexStart) % 6)
    throw new Error("Invalid composition mesh")

  const decode = (offset: number, length: number, stride: number) => {
    const target = new Uint8Array(length)
    for (let channel = 0; channel < stride; channel++) {
      let value = 0
      for (let i = channel; i < length; i += stride) target[i] = value += source[offset++]
    }
    return target
  }
  const vertices = decode(4, count * 16, 16)
  const indices = new Uint16Array(decode(indexStart, source.length - indexStart, 2).buffer)
  return { vertices, indices }
}

export async function readMesh(id: PropId, signal: AbortSignal) {
  const response = await fetch(propAsset(id, "bin"), { signal })
  if (!response.ok || !response.body) throw new Error("Composition mesh unavailable")
  const bytes = response.body.pipeThrough(new DecompressionStream("gzip"))
  const source = new Uint8Array(await new Response(bytes).arrayBuffer())
  return unpackMesh(source)
}

// Measure the actual projected vertices. A mug viewed edge-on has a narrower
// outline than its front view, even though the orthographic scale stays fixed.
export function measureProp(id: PropId, data: Uint8Array) {
  const coords = new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2)
  const poses = new Map<number, Pose>()
  return (turn: number): Pose => {
    const cached = poses.get(turn)
    if (cached) return cached
    const yaw = (PROPS[id].yaw + turn) * Math.PI / 180
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity
    for (let i = 0; i < coords.length; i += 8) {
      const x = (cos * coords[i] - sin * coords[i + 1]) / 8192
      const y = (TILT_SIN * (sin * coords[i] + cos * coords[i + 1]) + TILT_COS * coords[i + 2]) / 8192
      xMin = Math.min(xMin, x)
      xMax = Math.max(xMax, x)
      yMin = Math.min(yMin, y)
      yMax = Math.max(yMax, y)
    }
    const pose = {
      cos, sin, centerX: (xMax + xMin) / 2, centerY: (yMax + yMin) / 2,
      width: xMax - xMin, height: yMax - yMin, side: propSize(id) * MARGIN,
    }
    poses.set(turn, pose)
    return pose
  }
}

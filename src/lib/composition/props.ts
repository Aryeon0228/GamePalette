/** Blender props, viewed 31° from above. Span is the unpadded long edge in cm. */
export const PROPS = {
  box:      { ko: "상자",     en: "Box",       yaw: -23, width: 3.554, height: 3.483 },
  diary:    { ko: "다이어리", en: "Diary",     yaw:  27, width: 3.937, height: 2.839 },
  computer: { ko: "컴퓨터",   en: "Computer",  yaw: -27, width: 3.568, height: 4.206 },
  cup:      { ko: "머그컵",     en: "Mug",       yaw:  -9, width: 3.048, height: 2.376 },
  lamp:     { ko: "버섯 조명",   en: "Lamp",      yaw:  14, width: 2.701, height: 3.113 },
  toast:    { ko: "토스터",   en: "Toaster",   yaw:  16, width: 3.343, height: 2.929 },
  pencil:   { ko: "연필",     en: "Pencil",    yaw: -11, width: 5.095, height: 1.138 },
  tulip:    { ko: "튤립",     en: "Tulip",     yaw:  28, width: 5.049, height: 2.711 },
  keyboard: { ko: "키보드",   en: "Keyboard",  yaw: -16, width: 5.138, height: 1.841 },
  flower:   { ko: "꽃 쿠션",  en: "Cushion",   yaw:   7, width: 3.390, height: 2.050 },
  macaron:  { ko: "마카롱",   en: "Macaron",   yaw:  12, width: 2.680, height: 2.139 },
  bunny:    { ko: "토끼",     en: "Bunny",     yaw: -18, width: 2.344, height: 2.711 },
}

export type PropId = keyof typeof PROPS
export const PROP_IDS = Object.keys(PROPS) as PropId[]
export const WIDTH = 700
export const HEIGHT = 430
export const SLOTS = ["box", "cup", "pencil", "flower", "bunny"] as const
export type ObjectId = typeof SLOTS[number]
export type ArrangementObject = {
  id: ObjectId
  prop: PropId
  x: number
  y: number
  scale: number
  angle: number
  turn: number
}

export const SPANS: Record<ObjectId, number> = { box: 144, cup: 150, pencil: 208, flower: 153, bunny: 141 }
export const propAsset = (id: PropId, kind: "webp" | "bin") => "/composition/" + id + "." + kind

export type Footprint = { width: number; height: number }
export function propSize(id: PropId) {
  const { width, height } = PROPS[id]
  return Math.max(width, height)
}

export function sizeInFrame(object: ArrangementObject, bounds: Footprint = PROPS[object.prop]) {
  const factor = object.scale * SPANS[object.id] / propSize(object.prop)
  return { width: bounds.width * factor, height: bounds.height * factor }
}

// A flat rotation and a turn around the vertical axis have different footprints.
// A large replacement or a diagonal orientation can also exceed the short side.
export function keepInFrame(object: ArrangementObject, bounds?: Footprint): ArrangementObject {
  const { width, height } = sizeInFrame({ ...object, scale: 1 }, bounds)
  const angle = object.angle * Math.PI / 180
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
  const w = width * cos + height * sin, h = width * sin + height * cos
  const margin = 11
  const scale = Math.min(object.scale, (WIDTH - 2 * margin) / w, (HEIGHT - 2 * margin) / h)
  const x = w * scale / 2 + margin, y = h * scale / 2 + margin
  return {
    ...object, scale,
    x: Math.max(x, Math.min(WIDTH - x, object.x)),
    y: Math.max(y, Math.min(HEIGHT - y, object.y)),
  }
}

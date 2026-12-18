import { useCallback, type Dispatch, type SetStateAction } from "react"
import { createStore, useStore } from "zustand"
import type { ArrangementObject, ObjectId } from "../lib/composition/props"

export type { ArrangementObject, ObjectId }
export type Lesson = "scale" | "space" | "direction"
export type Study = { objects: ArrangementObject[]; preset: 0 | 1 | null; savedObjects?: ArrangementObject[] }
export type Guide = "thirds" | "golden" | "diagonals" | "spiral"
export type ArrangementView = "color" | "gray" | "silhouette"
export type Backdrop = "rose" | "paper" | "plum"

export function initialStudy(lesson: Lesson, preset: 0 | 1 = 1): Study {
  const object = (id: ObjectId, x: number, y: number, scale = 1, angle = 0): ArrangementObject =>
    ({ id, prop: id, x, y, scale, angle, turn: 0 })
  if (lesson === "scale") return { preset, objects: [
    object("box", 163, 163, preset ? 1.61 : 1),
    object("cup", 387, 148, preset ? 1.1 : 1.04),
    object("bunny", 570, 164, preset ? 0.95 : 1.04),
    object("flower", 493, 317, preset ? 0.9 : 1.1),
    object("pencil", 237, 341, preset ? 1.16 : 1.53),
  ] }
  // Spacing changes position alone. Keep the masses fixed in the overlap
  // comparison as well, so scale never has to explain a change in grouping.
  if (lesson === "space") return { preset, objects: [
    object("box", preset ? 151 : 82, preset ? 164 : 215, 0.81),
    object("cup", preset ? 275 : 214, preset ? 171 : 215, 0.79),
    object("flower", preset ? 314 : 347, preset ? 269 : 215, 0.76),
    object("pencil", preset ? 166 : 491, preset ? 276 : 215, 0.7, -23),
    object("bunny", preset ? 568 : 626, 215, 0.9),
  ] }
  return { preset, objects: [
    object("box", preset ? 222 : 148, preset ? 170 : 148, 1.35),
    object("bunny", preset ? 525 : 568, preset ? 125 : 142, 1.1),
    object("flower", preset ? 263 : 493, preset ? 276 : 311, 1.08),
    object("cup", preset ? 380 : 361, preset ? 196 : 142, 1.14),
    object("pencil", preset ? 419 : 226, preset ? 276 : 326, 1.38, preset ? -31 : -6),
  ] }
}

type CompositionSession = {
  lesson: Lesson
  studies: Record<Lesson, Study>
  selectedId: ObjectId
  view: ArrangementView
  backdrop: Backdrop
  showSelection: boolean
  silhouetteMark: boolean
  lightShape: boolean
  imageUrl: string | null
  sampleFor: string | null
  ratio: string
  panX: number
  panY: number
  threshold: number
  inverted: boolean
  original: boolean
  guides: Guide[]
  opacity: number
  rotation: number
  flipped: boolean
  scale: number
  offsetX: number
  offsetY: number
}

// A module-scoped store survives client-side lab navigation in this tab.
// No persistence middleware: uploaded image bytes never enter browser storage.
// Zustand uses the initial snapshot for SSR and hydration, then the current
// client snapshot; a returning page cannot overwrite the session with defaults.
export const compositionSession = createStore<CompositionSession>(() => ({
  lesson: "scale",
  studies: { scale: initialStudy("scale"), space: initialStudy("space"), direction: initialStudy("direction") },
  selectedId: "cup",
  view: "color",
  backdrop: "rose",
  showSelection: true,
  silhouetteMark: false,
  lightShape: false,
  imageUrl: null,
  sampleFor: null,
  ratio: "original",
  panX: 0,
  panY: 0,
  threshold: 128,
  inverted: false,
  original: false,
  guides: ["thirds"],
  opacity: 85,
  rotation: 0,
  flipped: false,
  scale: 100,
  offsetX: 0,
  offsetY: 0,
}))

export function useCompositionState<K extends keyof CompositionSession>(key: K): [CompositionSession[K], Dispatch<SetStateAction<CompositionSession[K]>>] {
  const value = useStore(compositionSession, state => state[key])
  const setValue = useCallback((next: SetStateAction<CompositionSession[K]>) => {
    compositionSession.setState(state => ({
      ...state,
      [key]: typeof next === "function" ? (next as (previous: CompositionSession[K]) => CompositionSession[K])(state[key]) : next,
    }))
  }, [key])
  return [value, setValue]
}

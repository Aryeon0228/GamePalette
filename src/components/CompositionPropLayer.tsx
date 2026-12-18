"use client"

import { useEffect, useRef, useState } from "react"
import { HEIGHT, propAsset, SPANS, WIDTH, type ArrangementObject, type PropId } from "@/lib/composition/props"
import { analyzeImageValues } from "@/lib/imageValueStudy"
import { MARGIN } from "@/lib/composition/propMesh"
import type { Model, createStudio } from "@/lib/composition/propStudio"

type Models = Partial<Record<PropId, Model | null>>
type Studio = NonNullable<ReturnType<typeof createStudio>>

/** Keep a working Blender rendering on screen during loading and context loss. */
export function usePropStudio(objects: ArrangementObject[]) {
  const [models, setModels] = useState<Models>({})
  const [studio, setStudio] = useState<Studio | null>(null)
  const [fallback, setFallback] = useState(false)
  const [generation, setGeneration] = useState(0)
  const requested = useRef(new Set<PropId>())
  const keys = objects.map(o => o.prop).join(" ")

  useEffect(() => {
    let active = true
    let instance: Studio | null = null
    const fail = () => {
      if (!active) return
      requested.current = new Set()
      setStudio(null)
      setModels({})
      setFallback(true)
    }
    import("@/lib/composition/propStudio").then(({ createStudio }) => {
      if (!active) return
      instance = createStudio(fail, () => { if (active) setGeneration(n => n + 1) })
      if (!instance) return fail()
      requested.current = new Set()
      setFallback(false)
      setStudio(instance)
    }).catch(fail)
    return () => { active = false; requested.current = new Set(); instance?.dispose() }
  }, [generation])

  useEffect(() => {
    if (!studio) return
    const pending = requested.current
    for (const id of keys.split(" ") as PropId[]) {
      if (pending.has(id)) continue
      pending.add(id)
      studio.load(id).catch(() => null).then(model => {
        if (requested.current === pending) setModels(current => ({ ...current, [id]: model }))
      })
    }
  }, [keys, studio])

  return { models, fallback }
}

// Sample one isolated surface only when the grayscale readout is visible.
// This uses the same linear-light conversion as the image value study.
function meanValue(image: CanvasImageSource) {
  const sample = document.createElement("canvas")
  sample.width = sample.height = 128
  const ctx = sample.getContext("2d")
  if (!ctx) return null
  ctx.drawImage(image, 0, 0, sample.width, sample.height)
  const pixels = ctx.getImageData(0, 0, sample.width, sample.height)
  const { histogram, opaquePixelCount } = analyzeImageValues(pixels.data)
  const sum = histogram.reduce((total, count, tone) => total + count * tone, 0)
  return opaquePixelCount ? Math.round(sum / opaquePixelCount) : null
}

type LayerProps = {
  object: ArrangementObject
  model?: Model | null
  onValue?: (value: number | null) => void
}

export function CompositionPropLayer({ object, model, onValue }: LayerProps) {
  const surface = useRef<HTMLCanvasElement>(null)
  const contact = useRef<HTMLCanvasElement>(null)
  const pose = model?.pose(object.turn)
  const size = object.scale * SPANS[object.id] * MARGIN

  const [still, setStill] = useState(false)
  useEffect(() => {
    const a = surface.current, b = contact.current
    if (!a) return
    if (model && pose && b) {
      model.paint(pose, a, b)
      setStill(false)
      return
    }

    // Keep a sharp, pickable version at the same resolution without WebGL.
    const image = new Image()
    image.onload = () => {
      a.width = image.naturalWidth
      a.height = image.naturalHeight
      const ctx = a.getContext("2d")
      if (ctx) { ctx.drawImage(image, 0, 0); setStill(true) }
    }
    image.src = propAsset(object.prop, "webp")
    return () => { image.onload = null }
  }, [model, pose, object.prop])

  useEffect(() => {
    const canvas = surface.current
    if (!onValue || !canvas || (!model && !still)) return
    const timer = window.setTimeout(() => onValue(meanValue(canvas)), 65)
    return () => { window.clearTimeout(timer); onValue(null) }
  }, [onValue, pose, model, still])

  return <div className="cas-piece" data-slot={object.id} data-prop={object.prop} data-render={model ? "3d" : "poster"} style={{
    left: object.x / WIDTH * 100 + "%", top: object.y / HEIGHT * 100 + "%",
    width: size / WIDTH * 100 + "%", transform: "translate(-50%, -50%) rotate(" + object.angle + "deg)",
  }}>
    {model && <canvas className="cas-shadow" ref={contact} />}
    <canvas ref={surface} width={640} height={640} className={model ? "cas-model" : "cas-poster"} style={!model && !still ? {
      backgroundImage: "url(" + propAsset(object.prop, "webp") + ")",
    } : undefined} />
  </div>
}

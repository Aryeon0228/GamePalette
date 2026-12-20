"use client"

import { useId, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react"
import { useLocale } from "next-intl"
import chroma from "chroma-js"
import "./ColorPickerPad.css"

type HSV = { h: number; s: number; v: number }

function fromHex(hex: string, previous?: HSV) {
  const [h, s, v] = chroma(hex).hsv()
  // Gray has no hue, and black has no saturation. Preserve the user's axes
  // so dragging back from either edge restores the previous color family.
  return { hex, h: Number.isFinite(h) ? h : previous?.h ?? 0, s: v ? s * 100 : previous?.s ?? 0, v: v * 100 }
}

const clamp = (n: number) => Math.max(0, Math.min(100, n))
const hueTrack = "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"

export function ColorPickerPad({ hex, onSelect }: { hex: string; onSelect: (hex: string) => void }) {
  const ko = useLocale() === "ko"
  const id = useId()
  const source = hex.toUpperCase()
  const [color, setColor] = useState(() => fromHex(source))
  // Only decode external changes. Our own 8-bit HEX output loses precision.
  if (color.hex !== source) setColor(fromHex(source, color))

  const { h, s, v } = color
  const update = (changes: Partial<HSV>) => {
    const next = { ...color, ...changes }
    next.hex = chroma.hsv(next.h, next.s / 100, next.v / 100).hex().toUpperCase()
    setColor(next)
    if (next.hex !== source) onSelect(next.hex)
  }

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    update({
      s: clamp(100 * (event.clientX - box.left) / box.width),
      v: clamp(100 * (box.bottom - event.clientY) / box.height),
    })
  }

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const step = event.shiftKey ? 10 : 1
    switch (event.key) {
      case "ArrowLeft": update({ s: clamp(s - step) }); break
      case "ArrowRight": update({ s: clamp(s + step) }); break
      case "ArrowDown": update({ v: clamp(v - step) }); break
      case "ArrowUp": update({ v: clamp(v + step) }); break
      case "Home": update({ s: 0 }); break
      case "End": update({ s: 100 }); break
      default: return
    }
    event.preventDefault()
  }

  const hue = `hsl(${h} 100% 50%)`
  const axes = [
    { key: "h", name: ko ? "색상" : "Hue", max: 360, unit: "°", track: hueTrack, thumb: hue },
    { key: "s", name: ko ? "채도" : "Saturation", max: 100, unit: "%",
      track: `linear-gradient(to right, ${chroma.hsv(h, 0, v / 100).hex()}, ${chroma.hsv(h, 1, v / 100).hex()})`, thumb: source },
    { key: "v", name: ko ? "명도" : "Value", max: 100, unit: "%",
      track: `linear-gradient(to right, #000, ${chroma.hsv(h, s / 100, 1).hex()})`, thumb: source },
  ] as const

  return (
    <div className="cl-picker-pad">
      <div className="cl-picker-plane" role="slider" tabIndex={0} style={{ backgroundColor: hue }}
        aria-label={ko ? "채도와 명도" : "Saturation and value"} aria-describedby={id}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s)}
        aria-valuetext={`${axes[1].name} ${Math.round(s)}%, ${axes[2].name} ${Math.round(v)}%`}
        onKeyDown={move}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          pick(event)
        }}
        onPointerMove={event => {
          if (event.isPrimary && event.currentTarget.hasPointerCapture(event.pointerId)) pick(event)
        }}
      >
        <span aria-hidden="true" style={{ left: `${s}%`, top: `${100 - v}%`, backgroundColor: source }} />
      </div>
      <span className="sr-only" id={id}>{ko
        ? "좌우 방향키로 채도, 위아래 방향키로 명도를 조절하세요. Shift를 누르면 10씩 바뀝니다."
        : "Use left and right for saturation, up and down for value. Hold Shift for steps of ten."}</span>
      {axes.map(axis => (
        <label className="cl-picker-axis" key={axis.key}>
          <span>{axis.name}</span>
          <input type="range" aria-label={axis.name} min={0} max={axis.max} step={1}
            value={Math.round(color[axis.key])} aria-valuetext={`${Math.round(color[axis.key])}${axis.unit}`}
            style={{ "--axis-track": axis.track, "--axis-thumb": axis.thumb } as CSSProperties}
            onChange={event => update({ [axis.key]: event.target.valueAsNumber })} />
          <code aria-hidden="true">{Math.round(color[axis.key])}{axis.unit}</code>
        </label>
      ))}
    </div>
  )
}

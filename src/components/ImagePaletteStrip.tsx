"use client"

import { useEffect, useState } from "react"
import { useLocale } from "next-intl"
import { ArrowRight, Check } from "lucide-react"
import { bestTextColor } from "@/lib/colorAnalysis"
import { extractColorsWithArea } from "@/lib/colorExtractor"

export type ImagePalette = Awaited<ReturnType<typeof extractColorsWithArea>>
export const SAMPLE_IMAGE = "/color/crossing.webp"
export const formatArea = (percentage: number) => percentage > 0 && percentage < 0.1 ? "<0.1%" : `${percentage.toFixed(1)}%`

/** An immutable reading of the source, independent of edits to the working palette. */
export function ImagePaletteStrip({ result, activeHex, onSelect }: {
  result: ImagePalette
  activeHex?: string
  onSelect: (index: number) => void
}) {
  const ko = useLocale() === "ko"
  return (
    <div className="cl-strip" role="group" aria-label={ko ? "이미지의 주요 색과 면적" : "Image colors and area shares"}>
      {result.colors.map((color, i) => {
        const area = result.areaPercentages?.[i]
        const share = area === undefined ? "" : formatArea(area)
        const selected = activeHex?.toUpperCase() === color.hex.toUpperCase()
        return <button key={i} type="button" onClick={() => onSelect(i)} aria-pressed={activeHex ? selected : undefined}
          style={{ backgroundColor: color.hex, color: bestTextColor(color.hex) }}
          title={`${color.hex} · ${share}`}
          aria-label={`${ko ? "색 선택" : "Select color"} ${color.hex} ${share}`}>
          {selected && <Check size={16} strokeWidth={2.5} aria-hidden="true"/>}
          <code>{share}</code>
        </button>
      })}
    </div>
  )
}

/** The preview never touches the user's draft. Opening it reuses the very same analysis. */
export function ImageExample({ onOpen }: { onOpen: (result: ImagePalette, index: number) => void }) {
  const ko = useLocale() === "ko"
  const [result, setResult] = useState<ImagePalette | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    extractColorsWithArea(SAMPLE_IMAGE, 5, "kmeans").then(colors => {
      if (!cancelled) setResult(colors)
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [])
  const title = ko ? "저녁을 싣고 오는 기차" : "The Train That Brings the Evening"
  const action = ko ? "예시로 분석해 보기" : "Analyze this example"
  if (failed) return null
  return <div className="cl-example">
    <button type="button" className="cl-example-image" disabled={!result} onClick={() => result && onOpen(result, 0)} aria-label={action}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={SAMPLE_IMAGE} alt={title}/>
      <span>{ko ? "분석 예시" : "Example"}</span>
    </button>
    {result ? <ImagePaletteStrip result={result} onSelect={index => onOpen(result, index)}/> : <div className="cl-strip" aria-busy="true"/>}
    <div className="cl-example-foot">
      <span>{title}</span>
      <button type="button" disabled={!result} onClick={() => result && onOpen(result, 0)}>{action} <ArrowRight size={17} aria-hidden="true"/></button>
    </div>
  </div>
}

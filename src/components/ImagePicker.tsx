"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react"
import { useLocale } from "next-intl"
import { cn, rgbToHex } from "@/lib/utils"

interface ImagePickerProps {
  src: string
  onPick: (hex: string) => void
  activeHex?: string
  className?: string
}

type Pixel = { x: number; y: number; hex: string }

// Both the hit test and the marker use the centered, object-contain image.
function imageFrame(img: HTMLImageElement) {
  const { width, height } = img.getBoundingClientRect()
  if (!width || !height || !img.naturalWidth || !img.naturalHeight) return null
  const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight)
  return { scale, left: (width - img.naturalWidth * scale) / 2, top: (height - img.naturalHeight * scale) / 2 }
}

export function ImagePicker({ src, onPick, activeHex, className }: ImagePickerProps) {
  const ko = useLocale() === "ko"
  const hintId = useId()
  const imgRef = useRef<HTMLImageElement>(null)
  const context = useRef<CanvasRenderingContext2D | null>(null)
  const [frame, setFrame] = useState<ReturnType<typeof imageFrame>>(null)
  const [hoverHex, setHoverHex] = useState<string | null>(null)
  const [picked, setPicked] = useState<Pixel | null>(null)
  const [cursor, setCursor] = useState<Pixel | null>(null)
  const [pickable, setPickable] = useState(true)
  const selected = !activeHex || activeHex.toUpperCase() === picked?.hex ? picked : null
  const point = cursor ?? selected
  const left = frame && point ? frame.left + (point.x + 0.5) * frame.scale : 0
  const top = frame && point ? frame.top + (point.y + 0.5) * frame.scale : 0
  const preview = cursor?.hex ?? hoverHex

  useEffect(() => {
    const img = imgRef.current
    if (!img) return
    const observer = new ResizeObserver(() => setFrame(imageFrame(img)))
    observer.observe(img)
    return () => observer.disconnect()
  }, [])

  const readPixel = (x: number, y: number): Pixel | null => {
    const img = imgRef.current
    if (!pickable || !img?.naturalWidth || !img.naturalHeight) return null
    try {
      // Draw once per loaded source, even if it matches a new canvas's 300×150 default.
      if (!context.current) {
        const canvas = document.createElement("canvas")
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) return null
        ctx.drawImage(img, 0, 0)
        context.current = ctx
      }
      const data = context.current.getImageData(x, y, 1, 1).data
      return { x, y, hex: rgbToHex(data[0], data[1], data[2]) }
    } catch {
      setPickable(false)
      return null
    }
  }

  const sampleAt = (clientX: number, clientY: number) => {
    const img = imgRef.current
    if (!img || !frame) return null
    const rect = img.getBoundingClientRect()
    const x = Math.floor((clientX - rect.left - frame.left) / frame.scale)
    const y = Math.floor((clientY - rect.top - frame.top) / frame.scale)
    if (x < 0 || y < 0 || x >= img.naturalWidth || y >= img.naturalHeight) return null
    return readPixel(x, y)
  }

  const pick = (pixel: Pixel | null) => {
    if (!pixel) return
    setPicked(pixel)
    setCursor(null)
    onPick(pixel.hex)
  }

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const img = imgRef.current
    if (!img || !pickable || event.altKey || event.metaKey || event.ctrlKey) return
    const x = point?.x ?? Math.floor(img.naturalWidth / 2)
    const y = point?.y ?? Math.floor(img.naturalHeight / 2)
    const step = event.shiftKey ? 10 : 1
    if (event.key === "Escape") { setCursor(null); return }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      pick(readPixel(x, y))
      return
    }
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
    if (!dx && !dy) return
    event.preventDefault()
    setHoverHex(null)
    setCursor(readPixel(
      Math.max(0, Math.min(x + dx, img.naturalWidth - 1)),
      Math.max(0, Math.min(y + dy, img.naturalHeight - 1))
    ))
  }

  return (
    <div
      className={cn("relative overflow-hidden rounded-lg border border-border bg-muted", className)}
      role="button" tabIndex={pickable ? 0 : -1} aria-disabled={!pickable}
      aria-label={ko ? "이미지에서 색 선택" : "Pick a color from the image"}
      aria-describedby={hintId}
      onKeyDown={handleKey}
      onFocus={event => {
        const img = imgRef.current
        if (img && event.currentTarget.matches(":focus-visible")) {
          setHoverHex(null)
          setCursor(selected ?? readPixel(Math.floor(img.naturalWidth / 2), Math.floor(img.naturalHeight / 2)))
        }
      }}
      onBlur={() => setCursor(null)}
      onClick={event => pick(sampleAt(event.clientX, event.clientY))}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt=""
        crossOrigin="anonymous"
        draggable={false}
        onLoad={event => {
          context.current = null
          setFrame(imageFrame(event.currentTarget))
          setPicked(null)
          setCursor(null)
          setHoverHex(null)
          setPickable(true)
        }}
        onMouseMove={event => {
          setCursor(null)
          setHoverHex(sampleAt(event.clientX, event.clientY)?.hex ?? null)
        }}
        onMouseLeave={() => setHoverHex(null)}
        className={cn(
          "block w-full h-auto max-h-80 object-contain select-none",
          pickable ? "cursor-crosshair" : "cursor-not-allowed"
        )}
      />
      <span id={hintId} className="sr-only">
        {ko ? "방향키로 한 픽셀씩 이동하고 Enter로 색을 선택하세요. Shift를 누르면 열 픽셀씩 이동합니다." : "Move one pixel with the arrow keys, or ten with Shift. Press Enter to pick the color."}
      </span>
      <span className="sr-only" aria-live="polite">{point && `X ${point.x}, Y ${point.y}, ${point.hex}`}</span>
      {point && frame && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
          style={{ left, top, boxShadow: "0 0 0 1px #000, inset 0 0 0 1px #000" }}
        />
      )}
      {preview && (
        <div className={cn("pointer-events-none absolute top-2 z-10 flex items-center gap-1.5 rounded-md border border-border bg-card/95 px-1.5 py-1 shadow-sm backdrop-blur",
          point && left < 120 && top < 44 ? "right-2" : "left-2")}>
          <span className="h-4 w-4 rounded border border-border" style={{ backgroundColor: preview }} />
          <span className="font-mono text-xs font-medium">{preview}</span>
        </div>
      )}
    </div>
  )
}

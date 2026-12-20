"use client"

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { ArrowDownToLine, ArrowUp, Check, ChevronDown, Copy, Crop, Image as ImageIcon, Library, Pipette, Plus, Shuffle, Star, Upload } from "lucide-react"
import { ImageUploader } from "@/components/ImageUploader"
import { ImageSelector } from "@/components/ImageSelector"
import { ColorPickerPad } from "@/components/ColorPickerPad"
import { ImageExample, ImagePaletteStrip, SAMPLE_IMAGE, formatArea, type ImagePalette } from "@/components/ImagePaletteStrip"
import { ImagePicker } from "@/components/ImagePicker"
import { ColorLabTools } from "@/components/ColorLabTools"
import { PaletteEditor } from "@/components/PaletteEditor"
import { StyleFilter } from "@/components/StyleFilter"
import { ExportModal } from "@/components/ExportModal"
import { HistogramSection } from "@/components/HistogramSection"
import { ColorSphereStudy } from "@/components/ColorSphereStudy"
import { ColorAttributeStudy } from "@/components/ColorAttributeStudy"
import { ColorLightingStudy } from "@/components/ColorLightingStudy"
import { ImageValueStudy } from "@/components/ImageValueStudy"
import { AsciiStudy } from "@/components/AsciiStudy"
import { usePaletteStore } from "@/stores/paletteStore"
import { useSavedColors } from "@/stores/savedColorsStore"
import { useToast } from "@/components/ui/toast"
import { extractColorsWithArea, analyzeLuminosityHistogram, type LuminosityHistogram } from "@/lib/colorExtractor"
import { colorFromHex, colorTemperature, hueFamily } from "@/lib/colorAnalysis"
import { resizePaletteColors } from "@/lib/resizePalette"
import { copyToClipboard, generateId, getColorName, hexToRgb, rgbToHsl } from "@/lib/utils"
import type { Color } from "@/types"
import "@/app/color-lab.css"

type Mode = "image" | "manual"
const TOOLS = [
  { id: "color-image", ko: "명암 분포", en: "Values", imageOnly: true },
  { id: "color-edit", ko: "팔레트 편집", en: "Palette", imageOnly: false },
  { id: "color-compose", ko: "배색", en: "Combine", imageOnly: false },
  { id: "color-shade", ko: "명암 단계", en: "Shades", imageOnly: false },
  { id: "color-study", ko: "색 실험", en: "Studies", imageOnly: false },
  { id: "color-ascii", ko: "아스키 아트", en: "ASCII art", imageOnly: true },
] as const
type Tool = typeof TOOLS[number]["id"]
const LEGACY: Record<string, string> = {
  "color-value-study": "color-image", "color-composition": "color-image",
  "color-lighting-study": "color-study", "color-save": "color-edit",
}
const randomHex = () => `#${Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0").toUpperCase()}`
type AreaAnalysis = ImagePalette & { sourceImageUrl: string; isRegion: boolean }

type ColorOrigin = "random" | "selected" | "pixel" | "palette" | "source"
type Choice = { hex: string; origin: ColorOrigin }
type WorkspaceSession = {
  paletteId: string
  colors: Color[]
  sourceImageUrl: string | null
  activeHex: string
  selectedIndex: number
  colorOrigin: ColorOrigin
  mode: Mode
  otherChoice: Choice | null
  tool: Tool
  areaAnalysis: AreaAnalysis | null
  extractionSource: string | null
}

// Keep an in-tab workspace across lab navigation without storing uploaded images
// or transient selections on disk. Only client effects read/write this snapshot.
let workspaceSession: WorkspaceSession | null = null

function sameColors(a: Color[], b: Color[]) {
  return a.length === b.length && a.every((color, i) => color.hex.toUpperCase() === b[i].hex.toUpperCase())
}

function makeColor(hex: string): Color {
  const rgb = hexToRgb(hex)
  return { hex: hex.toUpperCase(), rgb, hsl: rgbToHsl(rgb.r, rgb.g, rgb.b), name: getColorName(hex) }
}

export function ColorLabWorkspace() {
  const ko = useLocale() === "ko"
  const label = (kr: string, en: string) => ko ? kr : en
  const ta = useTranslations("analyzer")
  const store = usePaletteStore()
  const savedColors = useSavedColors()
  const { addToast } = useToast()
  const [activeHex, setActiveHex] = useState("#808080")
  const [hexInput, setHexInput] = useState("#808080")
  const [hexError, setHexError] = useState(false)
  const [colorOrigin, setColorOrigin] = useState<ColorOrigin>("random")
  const [ready, setReady] = useState(false)
  const selectionRevision = useRef(0)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [copied, setCopied] = useState<string | null>(null)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<Mode>("image")
  const otherChoice = useRef<Choice | null>(null)
  const [tool, setTool] = useState<Tool>("color-image")
  const [cropping, setCropping] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The image stage grows with the viewport, like the stages of the other labs.
  const [stageHeight, setStageHeight] = useState(240)
  useEffect(() => {
    const measure = () => setStageHeight(window.innerWidth < 800 ? 232 : Math.round(Math.min(352, Math.max(230, window.innerHeight - 556))))
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [])
  const [histogram, setHistogram] = useState<LuminosityHistogram | null>(null)
  const [areaAnalysis, setAreaAnalysis] = useState<AreaAnalysis | null>(null)
  const [canEyedrop, setCanEyedrop] = useState(false)
  const extractionSource = useRef<string | null>(null)
  // One image, with at most 2 methods × 30 counts. Crops are never cached.
  const wholeImageResults = useRef(new Map<string, ImagePalette>())
  const sampleDraft = useRef<Color[] | null>(null)
  const paletteResize = useRef<{ paletteId: string; source: Color[]; lastOutput: Color[]; fallbackHex: string } | null>(null)
  const requestId = useRef(0)
  const initialized = useRef(false)
  const colors = store.currentPalette?.colors ?? []
  const palette = store.currentPalette
  const imageMode = mode === "image"
  const hasImage = Boolean(store.sourceImageUrl)
  const landing = imageMode && !hasImage
  const inPalette = colors.some(color => color.hex.toUpperCase() === activeHex)
  const availableTools = TOOLS.filter(item => imageMode || !item.imageOnly)
  const displayedCount = hasImage ? Math.max(3, Math.min(32, store.colorCount)) : colors.length
  const countLabel = hasImage ? label("추출할 색 수", "Colors to extract") : label("팔레트 색 수", "Palette colors")
  const current = useMemo(() => colorFromHex(activeHex), [activeHex])
  const kept = savedColors.colors.includes(activeHex.toUpperCase())
  // Area belongs to the extracted image colors, not subsequent palette edits.
  const currentArea = imageMode && hasImage
    && areaAnalysis && areaAnalysis.sourceImageUrl === store.sourceImageUrl
    ? areaAnalysis : null

  const editedPalette = !!currentArea && !sameColors(currentArea.colors, store.originalColors)
  const areaIndex = currentArea?.colors.findIndex(item => item.hex.toUpperCase() === activeHex) ?? -1
  const share = currentArea?.areaPercentages?.[areaIndex]

  useEffect(() => {
    setCanEyedrop("EyeDropper" in window)
    const hydrate = () => {
      if (initialized.current) return
      initialized.current = true
      const url = new URL(window.location.href)
      const isNew = url.searchParams.get("new") === "1"
      const state = usePaletteStore.getState()
      if (isNew) {
        workspaceSession = null
        state.resetCurrentPalette()
        url.searchParams.delete("new")
        window.history.replaceState(window.history.state, "", url.toString())
      }
      if (!state.currentPalette || isNew) {
        const now = new Date().toISOString()
        const initial: Color[] = []
        state.setCurrentPalette({ id: generateId(), name: "Untitled Palette", colors: initial, style: "original", tags: [], createdAt: now, updatedAt: now })
        state.updateColors(initial)
      }
      const current = usePaletteStore.getState()
      const currentPalette = current.currentPalette
      const restored = currentPalette && workspaceSession
        && workspaceSession.paletteId === currentPalette.id
        && workspaceSession.colors === currentPalette.colors
        && workspaceSession.sourceImageUrl === current.sourceImageUrl
        ? workspaceSession : null
      const existing = currentPalette?.colors[0]?.hex
      const first = (restored?.activeHex ?? existing ?? randomHex()).toUpperCase()
      setColorOrigin(restored?.colorOrigin ?? (existing ? "palette" : "random"))
      setSelectedIndex(restored?.selectedIndex ?? 0)
      const initialMode = restored?.mode ?? (existing && !current.sourceImageUrl && url.pathname === "/create" ? "manual" : "image")
      otherChoice.current = restored?.otherChoice ?? null
      setMode(initialMode)
      setTool(restored?.tool ?? (initialMode === "manual" ? "color-edit" : "color-image"))
      setAreaAnalysis(restored?.areaAnalysis ?? null)
      setReady(true)
      setActiveHex(first)
      setHexInput(first)
      extractionSource.current = restored ? restored.extractionSource : current.sourceImageUrl
    }
    if (usePaletteStore.persist.hasHydrated()) hydrate()
    const stop = usePaletteStore.persist.onFinishHydration(hydrate)
    const pendingRequest = requestId
    return () => { stop(); pendingRequest.current++ }
  }, [])

  useEffect(() => {
    // Before hydration the placeholder color must not replace a prior session,
    // including React Strict Mode's first effect setup/cleanup cycle.
    if (!ready || !palette) return
    workspaceSession = {
      paletteId: palette.id,
      colors: palette.colors,
      sourceImageUrl: store.sourceImageUrl,
      activeHex,
      selectedIndex,
      colorOrigin,
      mode, tool, otherChoice: otherChoice.current,
      areaAnalysis,
      extractionSource: extractionSource.current,
    }
  }, [ready, palette, store.sourceImageUrl, activeHex, selectedIndex, colorOrigin, mode, tool, areaAnalysis, busy])

  useEffect(() => {
    if (!store.sourceImageUrl) { setHistogram(null); return }
    let cancelled = false
    setHistogram(null)
    analyzeLuminosityHistogram(store.sourceImageUrl).then(result => { if (!cancelled) setHistogram(result) }).catch(() => { if (!cancelled) setHistogram(null) })
    return () => { cancelled = true }
  }, [store.sourceImageUrl])

  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current) }, [])

  // Reopening a library item must never replace its edited palette with an extraction.
  useEffect(() => {
    const src = store.sourceImageUrl
    if (!ready || !src || areaAnalysis || busy) return
    let cancelled = false
    extractColorsWithArea(src, Math.max(3, store.colorCount), store.extractionMethod, true)
      .then(result => {
        if (cancelled) return
        wholeImageResults.current.set(store.extractionMethod + store.colorCount, result)
        setAreaAnalysis({ ...result, sourceImageUrl: src, isRegion: false })
      })
      .catch(() => { if (!cancelled) addToast(ko ? "원본을 다시 열 수 없어요. 이미지를 다시 올려주세요." : "Could not reopen the source. Upload the image again.", "error") })
    return () => { cancelled = true }
  }, [ready, store.sourceImageUrl, store.colorCount, store.extractionMethod, busy, areaAnalysis, ko, addToast])

  const selectColor = (hex: string, index?: number, origin: ColorOrigin = index === undefined ? "selected" : "palette") => {
    selectionRevision.current++
    setColorOrigin(origin)
    setHexError(false)
    setHexInput(hex.toUpperCase())
    setActiveHex(hex.toUpperCase())
    if (index !== undefined) setSelectedIndex(index)
  }

  const switchMode = (next: Mode) => {
    if (mode === next || busy) return
    const previous = otherChoice.current
    otherChoice.current = { hex: activeHex, origin: colorOrigin }
    if (previous) {
      const index = colors.findIndex(color => color.hex.toUpperCase() === previous.hex)
      selectColor(previous.hex, index < 0 ? undefined : index, previous.origin)
    } else {
      setHexError(false)
      setHexInput(activeHex)
    }
    setMode(next)
    setCropping(false)
    setTool(next === "manual" ? "color-edit" : "color-image")
  }

  const goTo = (target: string) => {
    requestAnimationFrame(() => {
      const node = document.getElementById(target)
      node?.focus({ preventScroll: true })
      node?.scrollIntoView({ block: "start" })
    })
  }

  const openTool = (next: Tool) => {
    setTool(next)
    goTo("color-tools")
  }

  // Keep bookmarks to individual experiments and palette editing usable.
  useEffect(() => {
    if (!ready) return
    const openAnchor = () => {
      const hasImage = !!usePaletteStore.getState().sourceImageUrl
      const hash = window.location.hash.slice(1)
      const key = LEGACY[hash] ?? hash
      const item = TOOLS.find(entry => entry.id === key)
      const source = item?.imageOnly || key === "color-import"
      const needsColor = item || key === "color-explore" || key === "color-analyze"
      if (source) setMode("image")
      else if (key === "color-explore" || (!hasImage && needsColor)) setMode("manual")
      if (item) setTool(item.id)
      else if (source) setTool("color-image")
      else if (key === "color-explore" || (!hasImage && needsColor)) setTool("color-edit")
      if (source && !hasImage) goTo("color-import")
      else if (item || needsColor || source || key === "color-workspace") goTo(hash)
    }
    openAnchor()
    window.addEventListener("hashchange", openAnchor)
    return () => window.removeEventListener("hashchange", openAnchor)
  }, [ready])

  const changeColors = (next: Color[], index: number) => {
    paletteResize.current = null
    requestId.current++
    setBusy(false)
    store.updateColors(next)
    const safeIndex = Math.max(0, Math.min(index, next.length - 1))
    setSelectedIndex(safeIndex)
    if (next[safeIndex]) selectColor(next[safeIndex].hex, safeIndex)
  }

  const addColors = (hexes: string[]) => {
    const next = [...colors]
    for (const hex of hexes) {
      if (next.length < 32 && !next.some(c => c.hex.toUpperCase() === hex.toUpperCase())) next.push(makeColor(hex))
    }
    if (next.length === colors.length) {
      addToast(label("이미 팔레트에 있는 색이거나, 최대 32색에 도달했어요.", "Colors already exist, or the palette has reached 32 colors."), "info")
      return
    }
    changeColors(next, next.length - 1)
    addToast(label("작업 팔레트에 추가했어요.", "Added to your working palette."), "success")
  }

  const commitHex = () => {
    let value = hexInput.trim().replace(/^#/, "")
    if (/^[\da-f]{3}$/i.test(value)) value = value.split("").map(c => c + c).join("")
    if (!/^[\da-f]{6}$/i.test(value)) { setHexError(true); return }
    if (`#${value.toUpperCase()}` !== activeHex) selectColor(`#${value}`)
    setHexInput(`#${value.toUpperCase()}`)
    setHexError(false)
  }

  const copy = async (value: string, token: string) => {
    try {
      await copyToClipboard(value)
      if (copiedTimer.current) clearTimeout(copiedTimer.current)
      setCopied(token)
      copiedTimer.current = setTimeout(() => setCopied(null), 1500)
    }
    catch { addToast(label("색상 코드를 직접 선택해 복사해주세요.", "Select the value to copy it manually."), "error") }
  }

  const eyedrop = async () => {
    const revision = selectionRevision.current
    const Picker = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
    if (!Picker) return
    try {
      const result = await new Picker().open()
      if (revision === selectionRevision.current) selectColor(result.sRGBHex)
    } catch { /* Escape cancels picking. */ }
  }

  const runExtraction = async (src: string, options: {
    count?: number
    method?: "histogram" | "kmeans"
    newImage?: boolean
    example?: ImagePalette
    index?: number
  } = {}) => {
    const id = ++requestId.current
    const selectionAtStart = selectionRevision.current
    const state = usePaletteStore.getState()
    const sourceImageUrl = options.newImage ? src : state.sourceImageUrl
    if (!sourceImageUrl) return
    const count = Math.max(3, Math.min(32, options.count ?? state.colorCount))
    const method = options.method ?? state.extractionMethod
    setBusy(true)
    try {
      const key = method + count
      const cached = !options.newImage && src === sourceImageUrl ? wholeImageResults.current.get(key) : undefined
      const result = options.example ?? cached ?? await extractColorsWithArea(src, count, method, true)
      if (id !== requestId.current) return
      if (!result.areaPercentages || result.colors.length === 0) {
        addToast(ko ? "분석할 색이 없어요. 투명하지 않은 부분을 골라주세요." : "No visible colors. Choose a less transparent area.", "error")
        return
      }
      // Commit only a successful extraction. A new image never reuses a saved palette's ID.
      if (options.count) state.setColorCount(count)
      if (options.method) state.setExtractionMethod(method)
      if (options.newImage) {
        const now = new Date().toISOString()
        state.setCurrentPalette({ id: generateId(), name: "Untitled Palette", colors: [], style: "original", tags: [], createdAt: now, updatedAt: now })
        wholeImageResults.current.clear()
        state.setSourceImageUrl(src)
        state.updateColors(result.colors)
        sampleDraft.current = options.example?.colors ?? null
        setTool("color-image")
        setCropping(false)
        goTo("color-workspace")
      } else if (!editedPalette) {
        // Once the user changes a swatch, their palette is independent of the source.
        state.setOriginalColors(result.colors)
      }
      if (src === sourceImageUrl) wholeImageResults.current.set(key, result)
      extractionSource.current = src
      paletteResize.current = null
      setAreaAnalysis({ ...result, sourceImageUrl, isRegion: src !== sourceImageUrl })
      const index = options.index ?? 0
      if (selectionRevision.current === selectionAtStart) {
        selectColor(result.colors[index].hex, editedPalette ? undefined : index, "source")
      } else if (!editedPalette) setSelectedIndex(i => Math.min(i, result.colors.length - 1))
    } catch {
      if (id === requestId.current) addToast(ko ? "이미지에서 색을 추출하지 못했어요. 다른 이미지를 시도해주세요." : "Could not extract colors. Try another image.", "error")
    } finally { if (id === requestId.current) setBusy(false) }
  }

  const loadImage = (url: string, example?: ImagePalette, index = 0) => {
    const saved = store.savedPalettes.find(item => item.id === palette?.id)
    const unchanged = saved && saved.name === palette?.name && sameColors(saved.colors, colors)
    const untouchedExample = sampleDraft.current === colors && palette?.name === "Untitled Palette"
    if (colors.length && !unchanged && !untouchedExample && !window.confirm(label("새 이미지로 작업 팔레트를 바꿀까요? 저장하지 않은 편집 내용은 사라집니다.", "Replace the working palette with this image? Unsaved edits will be lost."))) return
    void runExtraction(url, { newImage: true, example, index, ...(example ? { count: 5, method: "kmeans" } : {}) })
  }

  const clearImage = () => {
    requestId.current++
    setBusy(false)
    setCropping(false)
    setSettingsOpen(false)
    setAreaAnalysis(null)
    paletteResize.current = null
    extractionSource.current = null
    wholeImageResults.current.clear()
    store.setSourceImageUrl(null)
    if (palette?.sourceImageUrl) store.setCurrentPalette({ ...palette, sourceImageUrl: undefined })
    setTool("color-image")
    goTo("color-workspace")
  }

  const replaceWithExtraction = () => {
    if (!currentArea?.areaPercentages) return
    if (colors.length && !window.confirm(label("작업 팔레트를 추출한 색으로 교체할까요? 저장하지 않은 편집 내용은 사라집니다.", "Replace the working palette with the extracted colors? Unsaved edits will be lost."))) return
    changeColors(currentArea.colors, Math.max(0, areaIndex))
  }

  const changeCount = (count: number) => {
    const state = usePaletteStore.getState()
    if (state.sourceImageUrl) {
      void runExtraction(extractionSource.current ?? state.sourceImageUrl, { count })
      return
    }
    const current = state.currentPalette
    if (!current) return
    const previous = paletteResize.current
    // Keep a source snapshot across slider changes so shrinking then expanding
    // restores colors. Any independent palette edit starts a fresh snapshot.
    const snapshot = previous?.paletteId === current.id && previous.lastOutput === current.colors
      ? previous
      : { paletteId: current.id, source: current.colors, fallbackHex: activeHex }
    const next = resizePaletteColors(snapshot.source, count, snapshot.fallbackHex)
    paletteResize.current = { ...snapshot, lastOutput: next }
    requestId.current++
    setBusy(false)
    state.updateColors(next)
    state.setColorCount(Math.max(3, next.length))
    setSelectedIndex(index => Math.max(0, Math.min(index, next.length - 1)))
  }

  const savePalette = () => {
    if (!palette?.colors.length) return
    try {
      const existing = store.savedPalettes.find(item => item.id === palette.id)
      if (existing) store.updatePalette(palette.id, { ...palette, sourceImageUrl: store.sourceImageUrl || palette.sourceImageUrl })
      else store.savePalette(palette.name)
      addToast(label("라이브러리에 팔레트를 저장했어요.", "Palette saved to your library."), "success")
    } catch { addToast(label("저장 공간이 부족해요. 파일로 내보내기를 이용해주세요.", "Storage is full. Export your palette as a file."), "error") }
  }

  const currentPaletteForExport = palette?.colors.length ? { ...palette, sourceImageUrl: store.sourceImageUrl || palette.sourceImageUrl } : null
  const originText = colorOrigin === "random" ? label("무작위 색", "Random color")
    : colorOrigin === "source" ? label("추출한 색", "Extracted")
    : colorOrigin === "pixel" ? label("이미지에서 선택", "Pixel")
    : colorOrigin === "palette" ? label("팔레트에서 선택", "Palette")
    : label("직접 고른 색", "Picked")

  const countControl = (
    <label className="cl-range" htmlFor="extract-count">
      <span>{countLabel}</span>
      <input id="extract-count" type="range" aria-label={countLabel} min={hasImage ? 3 : 1} max={32} value={displayedCount} disabled={!palette} onChange={event => changeCount(Number(event.target.value))}/>
      <output htmlFor="extract-count">{displayedCount}</output>
    </label>
  )

  const paletteEditor = (
    <section tabIndex={-1} className="cl-card cl-palette" aria-labelledby="cl-palette-title">
      <header className="cl-card-head">
        <div className="cl-palette-title">
          <h2 id="cl-palette-title" className="cl-label">{label("작업 팔레트", "Working palette")}</h2>
          {colors.length > 0 && <input className="cl-palette-name" aria-label={label("팔레트 이름", "Palette name")} value={palette?.name ?? "Untitled Palette"} onChange={event => { if (palette) store.setCurrentPalette({ ...palette, name: event.target.value }) }} maxLength={80}/>}
          <span className="cl-count" aria-label={label(`${colors.length}색`, `${colors.length} colors`)}>{colors.length}</span>
        </div>
        <div id="color-save" className="cl-palette-actions">
          {editedPalette && currentArea?.areaPercentages && <button type="button" className="cl-btn" disabled={busy} onClick={replaceWithExtraction}>{label("추출한 색으로 교체", "Use extracted colors")}</button>}
          {colors.length > 0 && <>
            <button type="button" className="cl-btn" onClick={() => setExportOpen(true)} title={label("PNG · JSON · CSS · SCSS로 내보내기", "Export as PNG, JSON, CSS or SCSS")}><ArrowDownToLine size={15} aria-hidden="true"/>{label("내보내기", "Export")}</button>
            <button type="button" className="cl-btn cl-btn-primary" onClick={savePalette} title={label("이 브라우저의 라이브러리에 보관", "Keep in this browser's library")}>{label("저장", "Save")}</button>
          </>}
        </div>
      </header>
      {colors.length > 0 ? <>
        <div className="palette-canvas" role="group" aria-label={label("편집할 팔레트 색", "Editable palette colors")}>
          {colors.map((color, index) => <button key={index} type="button" aria-label={`${label("편집할 색 선택", "Select color to edit")} ${index + 1} · ${color.hex}`} aria-pressed={selectedIndex === index && activeHex.toUpperCase() === color.hex.toUpperCase()} onClick={() => selectColor(color.hex, index)}><span className="palette-canvas-color" style={{ background: color.hex }}/><span><b>{String(index + 1).padStart(2, "0")}</b><code>{color.hex}</code></span></button>)}
        </div>
        <div className="cl-palette-edit">
          <PaletteEditor dense colors={colors} selectedIndex={selectedIndex} onSelect={index => selectColor(colors[index].hex, index)} onChange={changeColors} fallbackHex={activeHex}/>
          {colors[selectedIndex] && activeHex.toUpperCase() !== colors[selectedIndex].hex.toUpperCase() && <button type="button" className="cl-btn cl-replace" onClick={() => changeColors(colors.map((color, index) => index === selectedIndex ? makeColor(activeHex) : color), selectedIndex)}><span className="cl-chip-dot" style={{ background: activeHex }} aria-hidden="true"/>{label(`${selectedIndex + 1}번을 현재 색으로 교체`, `Replace ${selectedIndex + 1} with the current color`)}</button>}
        </div>
        <div className="cl-palette-foot">
          <div className="cl-palette-style"><StyleFilter dense currentStyle={store.currentStyle} onStyleChange={style => { requestId.current++; setBusy(false); store.setCurrentStyle(style); const updated = usePaletteStore.getState().currentPalette?.colors[selectedIndex]; if (updated) selectColor(updated.hex, selectedIndex) }} customSettings={store.customSettings} onCustomSettingsChange={settings => { requestId.current++; setBusy(false); store.setCustomSettings(settings); const updated = usePaletteStore.getState().currentPalette?.colors[selectedIndex]; if (updated) selectColor(updated.hex, selectedIndex) }} /></div>
          {!hasImage && countControl}
        </div>
        {store.savedPalettes.length > 0 && <div className="cl-recent">
          <h3 className="cl-label">{label("최근 저장", "Recently saved")}</h3>
          <div className="saved-palette-row">{store.savedPalettes.slice(-4).reverse().map(item => <Link key={item.id} href={`/palette/${item.id}`} className="saved-palette-card"><div>{item.colors.map((color, index) => <span key={index} style={{ background: color.hex }}/>)}</div><p>{item.name}<span>{item.colors.length}</span></p></Link>)}</div>
        </div>}
      </> : <p className="cl-empty-palette" role="status">
        {busy ? label("이미지 색 추출 중…", "Extracting colors…") : label("색을 고른 뒤 ‘팔레트에 추가’를 눌러보세요.", "Pick a color and select ‘Add to palette’.")}
      </p>}
    </section>
  )

  const selectedColor = (
    <section id="color-analyze" className="cl-card cl-current" tabIndex={-1} aria-labelledby="cl-current-title">
      <header className="cl-card-head">
        <h2 id="cl-current-title" className="cl-label">{label("선택한 색", "Selected color")}</h2>
        <span className="cl-meta">{share === undefined ? originText : label("면적 ", "Area ") + formatArea(share)}</span>
        <button type="button" className="cl-icon" aria-pressed={kept} onClick={() => savedColors.toggle(activeHex)}
          aria-label={kept ? label("보관한 색에서 빼기", "Remove from favorites") : label("현재 색 보관", "Keep this color")}>
          <Star size={18} fill={kept ? "currentColor" : "none"}/>
        </button>
      </header>
      <div className="cl-color-choice">
        <div className="cl-swatch" style={{ backgroundColor: activeHex }}>
          {!imageMode && <input type="color" aria-label={label("시스템 색상 선택기", "System color picker")} value={activeHex} onChange={event => selectColor(event.target.value)}/>}
        </div>
        <div className="cl-color-info">
          {imageMode ? <code className="cl-hex" aria-live="polite">{activeHex}</code> :
            <form onSubmit={event => { event.preventDefault(); commitHex() }}>
              <label className="sr-only" htmlFor="selected-color-hex">{label("현재 색 HEX", "Current color HEX")}</label>
              <input id="selected-color-hex" className="cl-hex" aria-invalid={hexError} value={hexInput} onChange={event => setHexInput(event.target.value)}
                onBlur={commitHex} maxLength={7} spellCheck={false} autoComplete="off"/>
            </form>}
          <p className="cl-name">{ta("family." + hueFamily(current))} · {ta("temp." + colorTemperature(current))}</p>
        </div>
        <button type="button" className="cl-icon" onClick={() => void copy(activeHex, "hex")}
          aria-label={label("HEX 복사", "Copy HEX")} title={label("HEX 복사", "Copy HEX")}>
          {copied === "hex" ? <Check size={18}/> : <Copy size={18}/>}
        </button>
      </div>
      {hexError && <p className="cl-error" role="alert">{label("HEX는 #A8B5A2처럼 3자리 또는 6자리로 입력해주세요.", "Enter a 3- or 6-digit HEX, such as #A8B5A2.")}</p>}
      <ColorLabTools overview hex={activeHex} mode="analyze" onSelectColor={selectColor}/>
      <div className="cl-add-row">
        {!inPalette && <button type="button" className="cl-btn cl-btn-primary" disabled={!ready || busy} onClick={() => addColors([activeHex])}>
          <Plus size={16} aria-hidden="true"/>{label("팔레트에 추가", "Add to palette")}
        </button>}
        {colors.length > 0 && <button type="button" className="cl-btn" onClick={() => openTool("color-edit")}>
          {inPalette ? label("팔레트 편집", "Edit palette") : label("팔레트", "Palette")} · {colors.length}
        </button>}
        {inPalette && <button type="button" className="cl-btn" onClick={() => setExportOpen(true)}>
          <ArrowDownToLine size={16} aria-hidden="true"/>{label("내보내기", "Export")}
        </button>}
      </div>
    </section>
  )

  const sourceImage = store.sourceImageUrl
  const imageSource = sourceImage && (
    <section className="cl-card cl-source" id="color-import" tabIndex={-1} aria-labelledby="cl-source-title" aria-busy={busy}>
      <header className="cl-card-head">
        <h2 id="cl-source-title" className="cl-label">{label("이미지에서 색 선택", "Pick a color")}</h2>
        <div className="cl-head-tools">
          {!cropping && <button type="button" className="cl-btn" onClick={() => setCropping(true)} disabled={busy}>
            <Crop size={16} aria-hidden="true"/>{label("영역 선택", "Region")}
          </button>}
          <button type="button" className="cl-btn cl-btn-ghost cl-change-image" onClick={clearImage}>
            <Upload size={16} aria-hidden="true"/>{label("새 이미지", "New image")}
          </button>
        </div>
      </header>
      <div className="image-workbench" style={{ "--cl-stage": stageHeight + "px" } as CSSProperties}>
        {cropping ? <ImageSelector imageUrl={sourceImage} maxHeight={stageHeight} onCancel={() => setCropping(false)}
          onSelectionComplete={src => { setCropping(false); void runExtraction(src) }}/> :
          <ImagePicker src={sourceImage} activeHex={activeHex} onPick={hex => selectColor(hex, undefined, "pixel")}/>}
      </div>
      <div className="cl-area-head">
        <h3>{currentArea?.isRegion ? label("영역 내 비율", "Region") : label("색별 면적", "Color shares")}</h3>
        <span role="status">{busy && label("추출 중…", "Extracting…")}</span>
        {currentArea?.isRegion && <button type="button" className="cl-btn cl-btn-ghost" disabled={busy}
          onClick={() => void runExtraction(sourceImage)}>{label("전체로 복원", "Reset")}</button>}
        <button type="button" className="cl-btn cl-btn-ghost" aria-expanded={settingsOpen} aria-controls="cl-extraction-settings" onClick={() => setSettingsOpen(open => !open)}>
          {label("추출 설정", "Settings")}<ChevronDown size={15} aria-hidden="true"/>
        </button>
      </div>
      {currentArea?.areaPercentages && <ImagePaletteStrip result={currentArea} activeHex={activeHex}
        onSelect={i => {
          const hex = currentArea.colors[i].hex
          const index = colors.findIndex(color => color.hex.toUpperCase() === hex.toUpperCase())
          selectColor(hex, index < 0 ? undefined : index, "source")
        }}/>}
      <div id="cl-extraction-settings" hidden={!settingsOpen}>
        {currentArea?.areaPercentages && <div className="cl-proportions" aria-hidden="true">
          {currentArea.colors.map((item, index) => <span key={index} style={{ backgroundColor: item.hex, flex: currentArea.areaPercentages?.[index] }}/>)}
        </div>}
        <div className="cl-source-controls">
          {countControl}
          <label className="cl-select">
            <span>{label("추출 방식", "Method")}</span>
            <select value={store.extractionMethod} onChange={event => void runExtraction(extractionSource.current ?? sourceImage, { method: event.target.value as "histogram" | "kmeans" })}>
              <option value="kmeans">{label("비슷한 색 묶기", "Similar colors")} · K-Means</option>
              <option value="histogram">{label("색상 분포", "Hue histogram")}</option>
            </select>
          </label>
        </div>
        <p className="cl-note">{label("불투명도 50% 이상인 픽셀을 기준으로 면적을 추정해요.", "Shares are estimated from pixels with at least 50% opacity.")}</p>
      </div>
    </section>
  )

  const manualSource = (
    <section className="cl-card cl-source" id="color-explore" tabIndex={-1} aria-labelledby="cl-picker-title">
      <header className="cl-card-head">
        <h2 id="cl-picker-title" className="cl-label">{label("색 고르기", "Color picker")}</h2>
        <div className="cl-head-tools">
          <button type="button" className="cl-btn" onClick={() => selectColor(randomHex(), undefined, "random")}><Shuffle size={16} aria-hidden="true"/>{label("무작위", "Random")}</button>
          {canEyedrop && <button type="button" className="cl-btn" onClick={eyedrop}><Pipette size={16} aria-hidden="true"/>{label("스포이트", "Eyedropper")}</button>}
        </div>
      </header>
      <ColorPickerPad hex={activeHex} onSelect={hex => selectColor(hex)}/>
      {savedColors.colors.length > 0 && <div className="cl-kept">
        <h3 className="cl-label">{label("보관한 색", "Kept colors")}</h3>
        <div className="favorite-colors">{savedColors.colors.map(hex => <button key={hex} type="button" title={hex} aria-label={label("색 선택 ", "Select color ") + hex} aria-pressed={hex === activeHex} style={{ background: hex }} onClick={() => selectColor(hex)}/>)}</div>
      </div>}
    </section>
  )

  const renderTool = () => {
    switch (tool) {
      case "color-edit":
        return paletteEditor
      case "color-image":
        return <>
          {currentArea?.isRegion && <p className="cl-note">{label("명암과 밝기 분포는 이미지 전체 기준이에요.", "Value and brightness charts use the whole image.")}</p>}
          <div className="cl-grid cl-grid-image">
            <div id="color-value-study" tabIndex={-1} className="cl-card cl-value"><ImageValueStudy imageUrl={sourceImage} headingLevel={3}/></div>
            {histogram && <section className="cl-card cl-histogram" aria-labelledby="cl-histogram-title">
              <header className="cl-card-head"><h3 id="cl-histogram-title">{label("밝기 분포", "Brightness")}</h3></header>
              <HistogramSection histogram={histogram}/>
              <p className="cl-note">{label("가중 RGB로 계산해 ‘명암별 면적’과 수치가 다를 수 있어요.", "Computed from weighted RGB, so values may differ from Light & dark areas.")}</p>
            </section>}
          </div>
          <p className="cl-footnote" id="color-composition"><Link href="/composition#composition-image">{label("Composition Lab에서 구도와 명암 덩어리 살펴보기", "Explore composition and value masses in Composition Lab")} ↗</Link></p>
        </>
      case "color-compose":
      case "color-shade":
        return <ColorLabTools overview hex={activeHex} mode="compose" composeSection={tool === "color-compose" ? "combine" : "shade"}
          onSelectColor={selectColor} onAddColors={ready && !busy ? addColors : undefined}
          extraCard={tool === "color-shade" ? <ColorSphereStudy hex={activeHex} onSelectColor={selectColor}/> : undefined}/>
      case "color-study":
        return <div className="cl-grid cl-grid-study"><ColorAttributeStudy hex={activeHex} onSelectColor={selectColor}/><ColorLightingStudy hex={activeHex} onSelectColor={selectColor}/></div>
      case "color-ascii":
        return <div className="cl-card cl-ascii"><AsciiStudy imageUrl={sourceImage} palette={palette} onImport={clearImage}/></div>
    }
  }

  return (
    <section className="color-lab" data-lab="color" id="color-workspace" tabIndex={-1}>
      <header className="cl-title">
        <h1>Color <b>Lab</b></h1>
        <div className="cl-modes" role="group" aria-label={label("색을 고르는 방법", "Color source")}>
          <button type="button" disabled={busy} aria-pressed={imageMode} onClick={() => switchMode("image")}>
            <ImageIcon size={18} aria-hidden="true"/>{label("이미지 분석", "Image analysis")}
          </button>
          <button type="button" disabled={busy} aria-pressed={!imageMode} onClick={() => switchMode("manual")}>
            <Pipette size={18} aria-hidden="true"/>{label("직접 색 고르기", "Color picker")}
          </button>
        </div>
        <Link href="/library" className="cl-btn cl-btn-ghost cl-library" aria-label={label("라이브러리", "Library")}>
          <Library size={18} aria-hidden="true"/><span>{label("라이브러리", "Library")}</span>
        </Link>
      </header>
      {landing ? <>
        <div className="cl-start" id="color-import" tabIndex={-1} aria-busy={busy}>
          <ImageUploader lab onImageLoad={url => loadImage(url)}/>
          <ImageExample onOpen={(result, index) => loadImage(SAMPLE_IMAGE, result, index)}/>
        </div>
        {busy && <p role="status" className="cl-note">{label("이미지 분석 중…", "Analyzing image…")}</p>}
        {ready && colors.length > 0 && <button type="button" className="cl-resume" onClick={() => switchMode("manual")}>
          <span aria-hidden="true">{colors.map((color, i) => <span key={i} style={{ background: color.hex }}/>)}</span>
          {label("작업 팔레트 이어서 편집", "Continue editing your palette")} · {colors.length}
        </button>}
      </> : <>
        <div className="cl-workspace">
          {imageMode ? imageSource : manualSource}
          {selectedColor}
        </div>
        <section className="cl-tools" id="color-tools" tabIndex={-1} aria-label={label("색 도구", "Color tools")}>
          <div className="cl-tabbar">
            <div className="cl-tabs" role="group" aria-label={label("도구 선택", "Choose a tool")}>
              {availableTools.map(item => <button key={item.id} type="button" aria-pressed={tool === item.id}
                onClick={() => setTool(item.id)}>{ko ? item.ko : item.en}</button>)}
            </div>
            <button type="button" className="cl-current-chip" onClick={() => goTo("color-analyze")} aria-label={label("선택한 색 보기 ", "Inspect color ") + activeHex}>
              <span className="cl-chip-dot" style={{ background: activeHex }}/><code>{activeHex}</code><ArrowUp size={15} aria-hidden="true"/>
            </button>
          </div>
          <div className="cl-panel" tabIndex={-1} id={tool}>{renderTool()}</div>
        </section>
      </>}
      {currentPaletteForExport && <ExportModal open={exportOpen} onOpenChange={setExportOpen} palette={currentPaletteForExport}/>}
    </section>
  )
}

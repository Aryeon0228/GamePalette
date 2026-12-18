"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useLocale } from "next-intl"
import { ArrowLeftRight, Contrast, Eye, EyeOff, RotateCcw, X } from "lucide-react"
import { initialStudy, useCompositionState, type ArrangementView, type Backdrop, type Lesson } from "@/stores/compositionSessionStore"
import { HEIGHT, keepInFrame, PROP_IDS, PROPS, propAsset, sizeInFrame, SLOTS, SPANS, WIDTH, type ArrangementObject, type ObjectId, type PropId } from "@/lib/composition/props"
import { MARGIN } from "@/lib/composition/propMesh"
import { CompositionPropLayer, usePropStudio } from "./CompositionPropLayer"
import "./CompositionArrangementStudy.css"

type Drag = { pointerId: number; id: ObjectId; offsetX: number; offsetY: number; svg: SVGSVGElement }
const LESSONS: Lesson[] = ["scale", "space", "direction"]
const VIEWS: ArrangementView[] = ["color", "gray", "silhouette"]
const BACKDROPS: Backdrop[] = ["rose", "paper", "plum"]

function corners(width: number, height: number) {
  const x = width / 2 + 7, y = height / 2 + 7
  const tag = Math.min(12, x * 0.6, y * 0.6)
  return [-1, 1].flatMap(a => [-1, 1].map(b =>
    `M${a * (x - tag)} ${b * y}H${a * x}V${b * (y - tag)}`,
  )).join("")
}

function Thumbnail({ id }: { id: PropId }) {
  return <span className="cas-thumb" aria-hidden="true" style={{ backgroundImage: `url(${propAsset(id, "webp")})` }} />
}

/** In overlapping arrangements a transparent corner or handle hole should
 *  allow picking the visible object underneath. Read a pixel only on press. */
function pickObject(frame: SVGSVGElement, point: DOMPoint, items: ArrangementObject[], fallback: ArrangementObject) {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    const canvas = frame.parentElement?.querySelector<HTMLCanvasElement>(`[data-slot="${item.id}"] :is(.cas-model,.cas-poster)`)
    if (!canvas) {
      if (item === fallback) return item
      continue
    }
    const a = item.angle * Math.PI / 180, dx = point.x - item.x, dy = point.y - item.y
    const side = item.scale * SPANS[item.id] * MARGIN
    const u = 0.5 + (dx * Math.cos(a) + dy * Math.sin(a)) / side
    const v = 0.5 + (dy * Math.cos(a) - dx * Math.sin(a)) / side
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue
    const alpha = canvas.getContext("2d")?.getImageData(Math.floor(u * canvas.width), Math.floor(v * canvas.height), 1, 1).data[3]
    if (alpha && alpha >= 48) return item
  }
  return fallback
}

export function CompositionArrangementStudy() {
  const ko = useLocale() === "ko"
  const t = (kr: string, en: string) => ko ? kr : en
  const uid = useId()
  const [lesson, setLesson] = useCompositionState("lesson")
  const [studies, setStudies] = useCompositionState("studies")
  const [selectedId, setSelectedId] = useCompositionState("selectedId")
  const [view, setView] = useCompositionState("view")
  const [backdrop, setBackdrop] = useCompositionState("backdrop")
  const [selection, setSelection] = useCompositionState("showSelection")
  const [silhouetteMark, setSilhouetteMark] = useCompositionState("silhouetteMark")
  const [lightShape, setLightShape] = useCompositionState("lightShape")
  const [mean, setMean] = useState<number | null>(null)
  const filterId = "cas-gray-" + uid.replace(/[^a-zA-Z0-9_-]/g, "")
  const showSelection = view === "silhouette" ? silhouetteMark : selection
  const [draggingId, setDraggingId] = useState<ObjectId | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const tabRefs = useRef<Partial<Record<Lesson, HTMLButtonElement | null>>>({})
  const { objects: draft, preset, savedObjects } = studies[lesson]
  const { models, fallback } = usePropStudio(draft)
  function framed(object: ArrangementObject) {
    return keepInFrame(object, models[object.prop]?.pose(object.turn))
  }
  // A lost graphics context temporarily restores the front-facing pose.
  // Fit that view without changing positions or angles in the user's draft.
  const objects = draft.map(framed)
  const slot = (id: ObjectId) => objects.find(object => object.id === id)!
  const selected = slot(selectedId)
  const name = (id: PropId) => ko ? PROPS[id].ko : PROPS[id].en
  const selectedName = name(selected.prop)
  const views = { color: t("컬러", "Color"), gray: t("무채색", "Grayscale"), silhouette: t("실루엣", "Silhouette") }
  const grounds = { rose: t("로즈", "Rose"), paper: t("아이보리", "Ivory"), plum: t("자두", "Plum") }
  const titles: Record<Lesson, string> = { scale: t("크기 차이", "Size"), space: t("간격과 여백", "Spacing"), direction: t("방향과 겹침", "Overlap") }
  const questions: Record<Lesson, string> = {
    scale: slot("cup").prop === "cup" && slot("box").prop === "box"
      ? t("머그컵을 키우면 먼저 보일까요?", "Does a larger mug stand out?")
      : t("크기를 바꾸면 어떤 소품이 먼저 보일까요?", "Which prop catches your eye as you change its size?"),
    space: t("어디까지 가까워야 한 묶음으로 보일까요?", "How close do objects need to be to form a group?"),
    direction: slot("pencil").prop === "pencil"
      ? t("연필을 돌리면 시선이 어디로 갈까요?", "Where does your eye go as you turn the pencil?")
      : t("소품을 기울이면 시선이 어디로 갈까요?", "Where does your eye go as you tilt a prop?"),
  }
  const presetNames: Record<Lesson, [string, string]> = {
    scale: [t("비슷한 덩어리", "Similar masses"), t("크기 대비", "Size contrast")],
    space: [t("고르게 펼치기", "Spread evenly"), t("묶고 띄우기", "Group & separate")],
    direction: [t("따로 놓기", "Space apart"), t("기울여 겹치기", "Tilt & overlap")],
  }


  useEffect(() => () => {
    const drag = dragRef.current
    dragRef.current = null
    if (drag?.svg.hasPointerCapture(drag.pointerId)) drag.svg.releasePointerCapture(drag.pointerId)
  }, [])

  function endDrag(pointerId?: number) {
    const drag = dragRef.current
    if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return
    dragRef.current = null
    setDraggingId(null)
    if (drag.svg.hasPointerCapture(drag.pointerId)) drag.svg.releasePointerCapture(drag.pointerId)
  }

  function changeLesson(next: Lesson) {
    endDrag()
    setLesson(next)
    if (lesson !== next && next !== "space") setSelectedId(next === "direction" ? "pencil" : "cup")
  }

  function editObject(id: ObjectId, change: Partial<ArrangementObject> | ((object: ArrangementObject) => ArrangementObject)) {
    setStudies(current => {
      const study = current[lesson]
      const next = study.objects.map(object => {
        if (object.id !== id) return object
        const changed = typeof change === "function" ? change(object) : { ...object, ...change }
        return framed(changed)
      })
      return { ...current, [lesson]: { ...study, objects: next, preset: null } }
    })
  }

  function applyPreset(next: 0 | 1) {
    endDrag()
    setStudies(current => {
      const previous = current[lesson]
      const example = initialStudy(lesson, next)
      const objects = example.objects.map(item => {
        const { prop, turn } = previous.objects.find(o => o.id === item.id)!
        return framed({ ...item, prop, turn })
      })
      const savedObjects = previous.savedObjects ?? (previous.preset === null ? previous.objects : undefined)
      return { ...current, [lesson]: { preset: next, objects, savedObjects } }
    })
  }

  function restoreArrangement() {
    endDrag()
    setStudies(current => {
      const saved = current[lesson].savedObjects
      return saved ? { ...current, [lesson]: { objects: saved, preset: null } } : current
    })
  }

  function pointInFrame(clientX: number, clientY: number) {
    const matrix = svgRef.current?.getScreenCTM()
    if (!matrix) return null
    return new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
  }

  function startDrag(event: PointerEvent<SVGGElement>, object: ArrangementObject) {
    if (!event.isPrimary || event.button !== 0 || dragRef.current) return
    const svg = svgRef.current
    const point = pointInFrame(event.clientX, event.clientY)
    if (!svg || !point) return
    event.preventDefault()
    object = pickObject(svg, point, objects, object)
    svg.querySelector<SVGGElement>('[data-id="' + object.id + '"]')?.focus({ preventScroll: true })
    setSelectedId(object.id)
    svg.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, id: object.id, offsetX: point.x - object.x, offsetY: point.y - object.y, svg }
    setDraggingId(object.id)
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const point = pointInFrame(event.clientX, event.clientY)
    if (point) editObject(drag.id, { x: point.x - drag.offsetX, y: point.y - drag.offsetY })
  }

  function moveWithKeyboard(event: KeyboardEvent<Element>, id: ObjectId) {
    const delta: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedId(id); return }
    if (event.key === "Escape") { endDrag(); return }
    if (!delta[event.key]) return
    event.preventDefault()
    setSelectedId(id)
    const [x, y] = delta[event.key]
    const step = event.shiftKey ? 16 : 4
    editObject(id, object => ({ ...object, x: object.x + x * step, y: object.y + y * step }))
  }

  function changeOrder(front: boolean) {
    setStudies(current => {
      const items = current[lesson].objects
      const item = items.find(object => object.id === selectedId)!
      const rest = items.filter(object => object.id !== selectedId)
      return { ...current, [lesson]: { ...current[lesson], preset: null, objects: front ? [...rest, item] : [item, ...rest] } }
    })
  }

  const range = (label: string, value: number, min: number, max: number, change: (value: number) => void, unit = "%", disabled = false) => <label className="cas-range">
    <span><span><span className="cas-compact-name">{selectedName} · </span>{label}</span><output>{value}{unit}</output></span>
    <input type="range" disabled={disabled} min={min} max={max} value={value} aria-label={`${selectedName} · ${label}`} onChange={event => change(Number(event.target.value))} />
  </label>

  return <section className={`composition-arrangement-study${showSelection ? "" : " is-observing"}`} aria-label={t("물건 배치 실습", "Object arrangement exercise")}>
    <div className="cas-tabs" role="tablist" aria-label={t("배치 관찰 주제", "Arrangement lessons")}>
      {LESSONS.map((item, index) => <button key={item} ref={node => { tabRefs.current[item] = node }} type="button" role="tab" id={`${uid}-tab-${item}`} aria-controls={`${uid}-panel`} aria-selected={lesson === item} tabIndex={lesson === item ? 0 : -1} onClick={() => changeLesson(item)} onKeyDown={event => {
        let next: Lesson | undefined
        if (event.key === "ArrowRight") next = LESSONS[(index + 1) % LESSONS.length]
        if (event.key === "ArrowLeft") next = LESSONS[(index + LESSONS.length - 1) % LESSONS.length]
        if (event.key === "Home") next = LESSONS[0]
        if (event.key === "End") next = LESSONS[LESSONS.length - 1]
        if (next) { event.preventDefault(); changeLesson(next); tabRefs.current[next]?.focus() }
      }}>{titles[item]}</button>)}
    </div>

    <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${lesson}`} className="cas-panel">
      <h3 className="cas-question">{questions[lesson]}</h3>
      <div className="cas-layout">
        <div className="cas-visual">
          <div className="cas-stage" data-view={view} data-backdrop={backdrop} data-negative={view === "silhouette" && lightShape}>
            <svg className="cas-filter" width="0" height="0" aria-hidden="true">
              <defs>
                <filter id={filterId} colorInterpolationFilters="linearRGB">
                  <feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0   0.2126 0.7152 0.0722 0 0   0.2126 0.7152 0.0722 0 0   0 0 0 1 0" />
                </filter>
              </defs>
            </svg>
            <div className="cas-picture" aria-hidden="true" style={view === "gray" ? { filter: "url(#" + filterId + ") grayscale(1)" } : undefined}>
              {objects.map(object => <CompositionPropLayer key={object.id + object.prop} object={object} model={models[object.prop]} onValue={view === "gray" && object.id === selectedId ? setMean : undefined} />)}
            </div>
            <svg ref={svgRef} className="cas-targets" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label={t("소품 다섯 개를 옮길 수 있는 구도 프레임", "Composition frame with five movable props")} aria-describedby={`${uid}-help`} onPointerMove={moveDrag} onPointerUp={event => endDrag(event.pointerId)} onPointerCancel={event => endDrag(event.pointerId)} onLostPointerCapture={event => endDrag(event.pointerId)}>
              {objects.map(object => {
                const { width, height } = sizeInFrame(object, models[object.prop]?.pose(object.turn))
                const hitW = Math.max(64, width + 16), hitH = Math.max(64, height + 16)
                return <g key={object.id} data-id={object.id} className={`cas-object${selectedId === object.id ? " is-selected" : ""}${draggingId === object.id ? " is-dragging" : ""}`} transform={`translate(${object.x} ${object.y}) rotate(${object.angle})`} role="button" tabIndex={0} aria-pressed={selectedId === object.id} aria-label={`${name(object.prop)} · ${t("가로", "x")} ${Math.round(object.x / WIDTH * 100)}%, ${t("세로", "y")} ${Math.round(object.y / HEIGHT * 100)}%`} onFocus={() => setSelectedId(object.id)} onPointerDown={event => startDrag(event, object)} onKeyDown={event => moveWithKeyboard(event, object.id)}>
                  <rect className="cas-hit-area" x={-hitW / 2} y={-hitH / 2} width={hitW} height={hitH} />
                  <path className="cas-selection" d={corners(width, height)} vectorEffect="non-scaling-stroke" />
                </g>
              })}
            </svg>
          </div>
          <div className="cas-view-actions">
            <div role="group" className="cas-modes" aria-label={t("보기 방식", "View mode")}>
              {VIEWS.map(item => <button type="button" key={item} aria-pressed={view === item} onClick={() => { endDrag(); setView(item) }}>{views[item]}</button>)}
            </div>
            {view === "silhouette" ? <button type="button" className="cas-backdrop" title={t("실루엣 반전", "Reverse silhouette")} aria-label={t("실루엣 반전", "Reverse silhouette")} aria-pressed={lightShape} onClick={() => setLightShape(!lightShape)}>
              <Contrast size={18} aria-hidden="true" /><span className="cas-extra">{t("반전", "Reverse")}</span>
            </button> : <button type="button" className="cas-backdrop" data-backdrop={backdrop} title={t("배경 바꾸기", "Change background")} aria-label={t("배경 바꾸기", "Change background") + " · " + grounds[backdrop]} onClick={() => setBackdrop(BACKDROPS[(BACKDROPS.indexOf(backdrop) + 1) % BACKDROPS.length])}>
              <span className="cas-swatch" aria-hidden="true" /><span className="cas-extra">{t("배경", "Backdrop")}</span>
            </button>}
            <button type="button" className="cas-toggle" aria-pressed={showSelection} aria-label={t("선택 표시", "Selection marks")} title={showSelection ? t("선택 표시 숨기기", "Hide selection") : t("선택 표시 보기", "Show selection")} onClick={() => {
              endDrag()
              if (view === "silhouette") setSilhouetteMark(!silhouetteMark)
              else setSelection(!selection)
            }}>
              {showSelection ? <Eye size={18} aria-hidden="true" /> : <EyeOff size={18} aria-hidden="true" />}
            </button>
          </div>
          <p className="cas-view-hint">{view === "silhouette"
            ? t("겹친 부분은 하나로 보여요. 소품 사이에 틈을 만들어 보세요.", "Overlaps merge into one shape. Try leaving a gap.")
            : view === "gray" ? t("색을 뺐을 때 배경과 비슷한 밝기의 소품을 찾아보세요.", "Which prop is closest in value to the background?")
              : t("배경을 바꾸면 어떤 소품의 윤곽이 더 잘 보이나요?", "Which outlines stand out when you change the background?")}</p>
        </div>

        <div className="cas-controls">
          <fieldset className="cas-object-controls"><legend className="sr-only">{t("소품 선택", "Select a prop")}</legend>
            <div className="cas-object-picker" role="group" aria-label={t("조절할 소품", "Prop to adjust")}>
              {SLOTS.map(id => {
                const item = slot(id)
                return <button key={id} type="button" aria-pressed={selectedId === id} aria-label={name(item.prop)} title={name(item.prop)} onClick={() => setSelectedId(id)} onKeyDown={event => moveWithKeyboard(event, id)}>
                  <Thumbnail id={item.prop} />
                </button>
              })}
            </div>
            <div className="cas-active">
              <div className="cas-caption">
                <strong>{selectedName}</strong>
                {view === "gray" && <span className="cas-mean" title={t("배경과 바닥 그림자를 제외한 평균 밝기", "Average value without the background or cast shadow")}>
                  {t("평균 밝기", "Mean value")} <output>{mean ?? "–"}</output><span>/255</span>
                </span>}
              </div>
              <button className="cas-swap" aria-label={t("소품 바꾸기", "Swap prop")} title={t("소품 바꾸기", "Swap prop")} type="button" aria-haspopup="dialog" onClick={() => { endDrag(); dialogRef.current?.showModal() }}>
                <ArrowLeftRight size={16} aria-hidden="true" /><span>{t("소품 바꾸기", "Swap prop")}</span>
              </button>
            </div>
            {lesson === "scale" && range(t("크기", "Scale"), Math.round(selected.scale * 100), 45, 185, value => editObject(selectedId, { scale: value / 100 }))}
            {lesson === "space" && <>
              {range(t("가로 위치", "Horizontal position"), Math.round(selected.x / WIDTH * 100), 0, 100, value => editObject(selectedId, { x: value / 100 * WIDTH }))}
              {range(t("세로 위치", "Vertical position"), Math.round(selected.y / HEIGHT * 100), 0, 100, value => editObject(selectedId, { y: value / 100 * HEIGHT }))}
            </>}
            {lesson === "direction" && range(t("평면 회전", "Tilt"), selected.angle, -180, 180, value => editObject(selectedId, { angle: value }), "°")}
            {fallback || models[selected.prop] === null
              ? <p className="cas-fallback">{t("고정 시점으로 표시 중이에요. 배치와 명도 비교는 그대로 쓸 수 있어요.", "Fixed view. You can still arrange props and compare values.")}</p>
              : range(t("입체 회전", "3D turn"), selected.turn, -180, 180, value => editObject(selectedId, { turn: value }), "°", !models[selected.prop])}
            {lesson === "direction" && <div className="cas-order">
              <button type="button" disabled={objects[objects.length - 1].id === selectedId} onClick={() => changeOrder(true)}>{t("맨 앞으로", "To front")}</button>
              <button type="button" disabled={objects[0].id === selectedId} onClick={() => changeOrder(false)}>{t("맨 뒤로", "To back")}</button>
            </div>}
          </fieldset>

          <fieldset className="cas-comparison"><legend>{t("예시 비교", "Compare examples")}</legend>
            <div className="cas-presets">{([0, 1] as const).map(value => <button key={value} type="button" aria-pressed={preset === value} onClick={() => applyPreset(value)}><span>{value === 0 ? "A" : "B"}</span>{presetNames[lesson][value]}</button>)}</div>
            {savedObjects && <button className="cas-restore" type="button" onClick={restoreArrangement}>{t("내 배치로 돌아가기", "Return to my arrangement")}</button>}
          </fieldset>
          <p id={`${uid}-help`} className="cas-help">{t("소품을 끌거나 방향키로 옮겨보세요.", "Drag a prop or use the arrow keys.")} <span>{t("Shift와 방향키를 함께 누르면 더 멀리 이동해요.", "Hold Shift for larger steps.")}</span></p>
          <button className="cas-reset" type="button" onClick={() => { endDrag(); setStudies(current => ({ ...current, [lesson]: initialStudy(lesson) })) }}><RotateCcw size={15} aria-hidden="true" />{t("이 주제 초기화", "Reset this lesson")}</button>
        </div>
      </div>
    </div>

    <dialog ref={dialogRef} className="cas-library" aria-labelledby={`${uid}-library`} onClick={event => {
      if (event.target === event.currentTarget) event.currentTarget.close()
    }}>
      <div className="cas-library-body">
        <header>
          <h3 id={`${uid}-library`}>{t("소품 바꾸기", "Swap prop")}</h3>
          <button type="button" aria-label={t("닫기", "Close")} onClick={() => dialogRef.current?.close()}><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="cas-grid">
          {PROP_IDS.map(id => <button key={id} type="button" aria-pressed={selected.prop === id} onClick={() => {
            if (selected.prop !== id) editObject(selectedId, { prop: id, turn: 0 })
            dialogRef.current?.close()
          }}>
            <Thumbnail id={id} />{name(id)}
          </button>)}
        </div>
      </div>
    </dialog>
  </section>
}

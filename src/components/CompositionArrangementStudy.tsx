"use client"

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useLocale } from "next-intl"
import { initialStudy, useCompositionState, type ArrangementObject, type Lesson, type ObjectId } from "@/stores/compositionSessionStore"
import "./CompositionArrangementStudy.css"

type Drag = { pointerId: number; id: ObjectId; offsetX: number; offsetY: number; svg: SVGSVGElement }

const WIDTH = 700
const HEIGHT = 430
const LESSONS: Lesson[] = ["scale", "space", "direction"]
const OBJECTS: ObjectId[] = ["box", "cup", "pencil", "disc"]
const BOUNDS: Record<ObjectId, [number, number]> = { box: [56, 49], cup: [76, 53], pencil: [91, 13], disc: [50, 50] }

function objectExtent(object: ArrangementObject) {
  const [halfWidth, halfHeight] = BOUNDS[object.id]
  const angle = object.angle * Math.PI / 180
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle))
  return { x: (halfWidth * cos + halfHeight * sin) * object.scale + 12, y: (halfWidth * sin + halfHeight * cos) * object.scale + 12 }
}

function keepInFrame(object: ArrangementObject): ArrangementObject {
  const extent = objectExtent(object)
  return { ...object, x: Math.max(extent.x, Math.min(WIDTH - extent.x, object.x)), y: Math.max(extent.y, Math.min(HEIGHT - extent.y, object.y)) }
}

function ObjectShape({ id, silhouette }: { id: ObjectId; silhouette: boolean }) {
  const color = silhouette ? "#1a1a1a" : { box: "#8f8f8f", cup: "#a6a6a6", pencil: "#4d4d4d", disc: "#666666" }[id]
  if (id === "box") return <g fill={color}>
    <rect x="-56" y="-49" width="112" height="98" rx="3" />
    {!silhouette && <g stroke="#d9d9d9" opacity="0.25" strokeWidth="2"><path d="M-56-23H56M0-49V-23" /><path d="M-15 31H15" /></g>}
  </g>
  if (id === "cup") return <g fill={color}>
    <path d="M40-28H53C79-28 79 24 53 24H40" fill="none" stroke={color} strokeWidth="12" />
    <path d="M-44-43H44L39 37Q38 49 26 49H-26Q-38 49-39 37Z" />
    <ellipse cy="-43" rx="44" ry="10" />
    {!silhouette && <ellipse cy="-43" rx="35" ry="5" fill="#666666" />}
  </g>
  if (id === "pencil") return <g fill={color}>
    <path d="M-91-11H62L91 0 62 11H-91Z" />
    {!silhouette && <><path d="M62-11L91 0 62 11Z" fill="#bfbfbf" /><path d="M80-4L91 0 80 4Z" fill="#333333" /><path d="M-81-11V11" stroke="#bfbfbf" strokeWidth="4" /></>}
  </g>
  return <circle r="50" fill={color} />
}

/** A small, independent arrangement exercise; no image or palette state is shared. */
export function CompositionArrangementStudy() {
  const ko = useLocale() === "ko"
  const t = (kr: string, en: string) => ko ? kr : en
  const uid = useId()
  const [lesson, setLesson] = useCompositionState("lesson")
  const [studies, setStudies] = useCompositionState("studies")
  const [selectedId, setSelectedId] = useCompositionState("selectedId")
  const [silhouette, setSilhouette] = useCompositionState("silhouette")
  const [showSelection, setShowSelection] = useCompositionState("showSelection")
  const [draggingId, setDraggingId] = useState<ObjectId | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const tabRefs = useRef<Partial<Record<Lesson, HTMLButtonElement | null>>>({})
  const { objects, preset, savedObjects } = studies[lesson]
  const selected = objects.find(object => object.id === selectedId)!
  const names: Record<ObjectId, string> = { box: t("상자", "Box"), cup: t("컵", "Cup"), pencil: t("연필", "Pencil"), disc: t("원형", "Disc") }
  const titles: Record<Lesson, string> = { scale: t("크기 차이", "Size"), space: t("간격과 여백", "Spacing"), direction: t("방향과 겹침", "Overlap") }
  const questions: Record<Lesson, string> = {
    scale: t("컵을 키우면 상자보다 먼저 보일까요?", "Will a larger cup catch your eye before the box?"),
    space: t("어디까지 가까워야 한 묶음으로 보일까요?", "How close do objects need to be to form a group?"),
    direction: t("연필을 돌리면 시선이 어디로 갈까요?", "Where does your eye go as you turn the pencil?"),
  }
  const presetNames: Record<Lesson, [string, string]> = {
    scale: [t("비슷한 덩어리", "Similar masses"), t("크기 대비", "Size contrast")],
    space: [t("고르게 펼치기", "Spread evenly"), t("묶고 띄우기", "Group & separate")],
    direction: [t("나란히 놓기", "Side by side"), t("기울여 겹치기", "Tilt & overlap")],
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
    setStudies(current => ({ ...current, [lesson]: { ...current[lesson], preset: null, objects: current[lesson].objects.map(object => object.id === id ? keepInFrame(typeof change === "function" ? change(object) : { ...object, ...change }) : object) } }))
  }

  function applyPreset(next: 0 | 1) {
    endDrag()
    setStudies(current => {
      const previous = current[lesson]
      return { ...current, [lesson]: { ...initialStudy(lesson, next), savedObjects: previous.savedObjects ?? (previous.preset === null ? previous.objects : undefined) } }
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
    event.currentTarget.focus({ preventScroll: true })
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

  const range = (label: string, value: number, min: number, max: number, change: (value: number) => void, unit = "%") => <label className="cas-range">
    <span>{names[selectedId]} {label}<output>{value}{unit}</output></span>
    <input type="range" min={min} max={max} value={value} aria-label={`${names[selectedId]} · ${label}`} onChange={event => change(Number(event.target.value))} />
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
          <div className="cas-stage">
            <svg ref={svgRef} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label={t("물건 네 개를 옮길 수 있는 구도 프레임", "Composition frame with four movable objects")} aria-describedby={`${uid}-help`} onPointerMove={moveDrag} onPointerUp={event => endDrag(event.pointerId)} onPointerCancel={event => endDrag(event.pointerId)} onLostPointerCapture={event => endDrag(event.pointerId)}>
              <path className="cas-frame-marks" d="M16 34V16H34M666 16H684V34M684 396V414H666M34 414H16V396" />
              {objects.map(object => {
                const [halfWidth, halfHeight] = BOUNDS[object.id]
                return <g key={object.id} className={`cas-object${selectedId === object.id ? " is-selected" : ""}${draggingId === object.id ? " is-dragging" : ""}`} transform={`translate(${object.x} ${object.y}) rotate(${object.angle}) scale(${object.scale})`} role="button" tabIndex={0} aria-pressed={selectedId === object.id} aria-label={`${names[object.id]} · ${t("가로", "x")} ${Math.round(object.x / WIDTH * 100)}%, ${t("세로", "y")} ${Math.round(object.y / HEIGHT * 100)}%`} onFocus={() => setSelectedId(object.id)} onPointerDown={event => startDrag(event, object)} onKeyDown={event => moveWithKeyboard(event, object.id)}>
                  <rect className="cas-hit-area" x={-halfWidth - 8} y={-Math.max(halfHeight + 8, 35)} width={(halfWidth + 8) * 2} height={Math.max(halfHeight + 8, 35) * 2} />
                  <ObjectShape id={object.id} silhouette={silhouette} />
                  <rect className="cas-selection" x={-halfWidth - 7} y={-halfHeight - 7} width={(halfWidth + 7) * 2} height={(halfHeight + 7) * 2} rx="2" vectorEffect="non-scaling-stroke" />
                </g>
              })}
            </svg>
          </div>
        </div>

        <div className="cas-controls">
          <fieldset className="cas-object-controls"><legend className="sr-only">{t("물건 선택", "Select an object")}</legend>
            <div className="cas-object-picker" role="group" aria-label={t("조절할 물건", "Object to adjust")}>
              {OBJECTS.map(id => <button key={id} type="button" aria-pressed={selectedId === id} onClick={() => setSelectedId(id)} onKeyDown={event => moveWithKeyboard(event, id)}>{names[id]}</button>)}
            </div>
            {lesson === "scale" && <>
              {range(t("크기", "Scale"), Math.round(selected.scale * 100), 45, 185, value => editObject(selectedId, { scale: value / 100 }))}
            </>}
            {lesson === "space" && <>
              {range(t("가로 위치", "Horizontal position"), Math.round(selected.x / WIDTH * 100), 0, 100, value => editObject(selectedId, { x: value / 100 * WIDTH }))}
              {range(t("세로 위치", "Vertical position"), Math.round(selected.y / HEIGHT * 100), 0, 100, value => editObject(selectedId, { y: value / 100 * HEIGHT }))}
            </>}
            {lesson === "direction" && <>
              {range(t("회전", "Rotation"), selected.angle, -180, 180, value => editObject(selectedId, { angle: value }), "°")}
              <div className="cas-order"><button type="button" disabled={objects[objects.length - 1].id === selectedId} onClick={() => changeOrder(true)}>{t("맨 앞으로", "To front")}</button><button type="button" disabled={objects[0].id === selectedId} onClick={() => changeOrder(false)}>{t("맨 뒤로", "To back")}</button></div>
            </>}
          </fieldset>
          <fieldset className="cas-comparison"><legend>{t("예시 비교", "Compare examples")}</legend>
            <div className="cas-presets">{([0, 1] as const).map(value => <button key={value} type="button" aria-pressed={preset === value} onClick={() => applyPreset(value)}><span>{value === 0 ? "A" : "B"}</span>{presetNames[lesson][value]}</button>)}</div>
            {savedObjects && <button className="cas-restore" type="button" onClick={restoreArrangement}>{t("내 배치로 돌아가기", "Return to my arrangement")}</button>}
          </fieldset>
          <fieldset className="cas-view"><legend>{t("보기", "View")}</legend>
            <div className="cas-view-actions">
              <button type="button" aria-pressed={silhouette} onClick={() => setSilhouette(value => !value)}>{t("실루엣", "Silhouette")}</button>
              <button type="button" aria-pressed={!showSelection} onClick={() => { endDrag(); setShowSelection(value => !value) }}>{showSelection ? t("선택 표시 숨기기", "Hide selection") : t("선택 표시 보기", "Show selection")}</button>
            </div>
          </fieldset>
          <p id={`${uid}-help`} className="cas-help">{t("물건을 끌거나 방향키로 옮겨보세요.", "Drag objects or use the arrow keys.")} <span>{t("Shift와 방향키를 함께 누르면 더 멀리 이동해요.", "Hold Shift for larger steps.")}</span></p>
          <button className="cas-reset" type="button" onClick={() => { endDrag(); setStudies(current => ({ ...current, [lesson]: initialStudy(lesson) })) }}>{t("이 주제 초기화", "Reset this lesson")}</button>
        </div>
      </div>
    </div>
  </section>
}

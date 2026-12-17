"use client"

import { useEffect, useState } from "react"
import { useLocale } from "next-intl"
import { useCompositionState } from "@/stores/compositionSessionStore"
import { CompositionArrangementStudy } from "@/components/CompositionArrangementStudy"
import { ImageCompositionStudy } from "@/components/ImageCompositionStudy"
import "./CompositionLabWorkspace.css"

export function CompositionLabWorkspace() {
  const ko = useLocale() === "ko"
  const t = (kr: string, en: string) => ko ? kr : en
  const [imageUrl, setImageUrl] = useCompositionState("imageUrl")

  const [inImage, setInImage] = useState(false)

  useEffect(() => {
    const image = document.getElementById("composition-image")
    if (!image) return
    const update = () => setInImage(image.getBoundingClientRect().top <= Math.max(144, window.innerHeight * 0.33))
    update()
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  return (
    <div className="composition-lab" data-lab="composition">
      <header className="composition-heading">
        <h1>Composition <b>Lab</b></h1>
      </header>

      <nav className="composition-jumps" aria-label={t("구도 실험 바로가기", "Jump to composition experiments")}>
        <a href="#composition-arrange" aria-current={inImage ? undefined : "location"}>{t("물건 배치", "Arrange objects")}</a>
        <a href="#composition-image" aria-current={inImage ? "location" : undefined}>{t("이미지와 명암", "Image & values")}</a>
      </nav>

      <section id="composition-arrange" tabIndex={-1} className="composition-section" aria-labelledby="arrangement-heading">
        <h2 id="arrangement-heading" className="sr-only">{t("물건 배치", "Arrange objects")}</h2>
        <CompositionArrangementStudy />
      </section>

      <section id="composition-image" tabIndex={-1} className="composition-section" aria-labelledby="image-composition-heading">
        <h2 id="image-composition-heading">{t("흑백으로 나눠도 같은 곳에 시선이 갈까요?", "Does your eye land in the same place in black and white?")}</h2>
        <ImageCompositionStudy imageUrl={imageUrl} onImageLoad={setImageUrl} />
      </section>

      <aside className="composition-reference" aria-label={t("참고 자료", "Reference")}>
        <span>{t("참고", "Reference")}</span>
        <p><a href="https://www.youtube.com/watch?v=D1DlLqZfazQ" target="_blank" rel="noopener noreferrer">{t("모두의미술 · 구도의 모든 것 ↗", "Modu Misul · Composition series ↗")}</a><br />{t("강의의 크기·여백·방향·겹침 개념을 바탕으로 새로 구성한 배치 실습입니다.", "Original arrangement exercises inspired by the series’ ideas on size, space, direction and overlap.")}</p>
      </aside>
    </div>
  )
}

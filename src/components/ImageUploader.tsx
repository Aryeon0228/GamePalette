"use client"

import { useState, useCallback, useRef, useEffect } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ImagePlus, Link, Upload } from "lucide-react"
import { IoCloudUploadOutline, IoLinkOutline, IoImageOutline, IoCloseOutline } from "react-icons/io5"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

interface ImageUploaderProps {
  onImageLoad: (imageUrl: string) => void
  currentImage?: string | null
  onClear?: () => void
  lab?: boolean
}

export function ImageUploader({ onImageLoad, currentImage, onClear, lab = false }: ImageUploaderProps) {
  const t = useTranslations("imageUploader")
  const ko = useLocale() === "ko"
  const [isDragging, setIsDragging] = useState(false)
  const [showUrlInput, setShowUrlInput] = useState(false)
  const [urlValue, setUrlValue] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const urlButtonRef = useRef<HTMLButtonElement>(null)
  const pending = useRef<FileReader | HTMLImageElement | null>(null)

  // An abandoned read or image request must not replace a newer selection.
  const cancelLoad = useCallback(() => {
    const task = pending.current
    pending.current = null
    if (task instanceof FileReader) task.abort()
    else task?.removeAttribute("src")
  }, [])
  useEffect(() => cancelLoad, [cancelLoad])

  const loadImage = useCallback((source: File | string) => {
    cancelLoad()
    const fail = (message: string) => {
      pending.current = null
      setIsLoading(false)
      setError(message)
    }

    setIsLoading(true)
    setError(null)

    // A file's MIME type alone does not tell us whether the browser can decode it.
    const checkImage = (url: string) => {
      const img = new window.Image()
      pending.current = img
      img.crossOrigin = "anonymous"
      img.onerror = () => {
        if (pending.current === img) fail(t(typeof source === "string" ? "errLoadUrlFail" : "errProcessFail"))
      }
      img.onload = () => {
        if (pending.current !== img) return
        if (!img.naturalWidth || !img.naturalHeight) return fail(t("errInvalidImage"))
        pending.current = null
        setIsLoading(false)
        setShowUrlInput(false)
        setUrlValue("")
        onImageLoad(url)
      }
      img.src = url
    }

    if (typeof source === "string") {
      const url = source.trim()
      try { new URL(url) } catch { return fail(t("errInvalidUrl")) }
      checkImage(url)
      return
    }
    if (!source.type.startsWith("image/")) return fail(t("errInvalidImage"))
    try {
      const reader = new FileReader()
      pending.current = reader
      reader.onload = () => {
        if (pending.current !== reader) return
        if (typeof reader.result !== "string") return fail(t("errReadFail"))
        checkImage(reader.result)
      }
      reader.onerror = () => {
        if (pending.current === reader) fail(t("errReadFail"))
      }
      reader.readAsDataURL(source)
    } catch {
      fail(t("errProcessFail"))
    }
  }, [cancelLoad, onImageLoad, t])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)

    const file = e.dataTransfer.files[0]
    if (file) loadImage(file)
  }, [loadImage])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setIsDragging(false)
  }, [])

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (file) loadImage(file)
  }, [loadImage])

  const closeUrlInput = () => {
    cancelLoad()
    setIsLoading(false)
    setError(null)
    setShowUrlInput(false)
    urlButtonRef.current?.focus()
  }

  // Handle paste event
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !fileInputRef.current) return
      const items = e.clipboardData?.items
      if (!items) return

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            loadImage(file)
            break
          }
        }
      }
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [loadImage])

  if (currentImage) {
    return (
      <div className="relative rounded-lg overflow-hidden border border-border">
        <Image
          src={currentImage}
          alt="Uploaded"
          width={800}
          height={320}
          className="w-full h-auto max-h-80 object-contain bg-black/20"
          unoptimized
        />
        {onClear && (
          <Button
            variant="destructive"
            size="icon"
            className="absolute top-2 right-2"
            onClick={onClear}
          >
            <IoCloseOutline className="h-4 w-4" />
          </Button>
        )}
      </div>
    )
  }

  if (lab) return (
    <div className="cl-dropzone" data-dragging={isDragging} aria-busy={isLoading}
      onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave}>
      <input hidden ref={fileInputRef} type="file" accept="image/*" onChange={handleFileInput} />
      <ImagePlus className="cl-drop-icon" size={36} strokeWidth={1.5} aria-hidden="true" />
      <h2>{ko ? "이미지에서 팔레트 만들기" : "Create a palette from an image"}</h2>
      <p>{ko ? "주요 색과 색별 면적, 밝기 분포를 분석해요." : "See the main colors, their proportions and the brightness distribution."}</p>
      <div className="cl-upload-actions">
        <button type="button" className="cl-btn cl-btn-primary" disabled={isLoading} onClick={() => fileInputRef.current?.click()}>
          <Upload size={17} aria-hidden="true" />{isLoading ? t("loading") : ko ? "이미지 올리기" : "Upload image"}
        </button>
        <button ref={urlButtonRef} type="button" className="cl-btn cl-btn-ghost" aria-expanded={showUrlInput}
          onClick={() => { if (showUrlInput) closeUrlInput(); else { setError(null); setShowUrlInput(true) } }}>
          <Link size={16} aria-hidden="true" />{ko ? "주소로 열기" : "Open URL"}
        </button>
      </div>
      <p className="cl-upload-hint">
        {ko ? "이미지를 끌어 놓거나 " : "Drop an image or paste with "}<kbd>⌘V</kbd> / <kbd>Ctrl+V</kbd>{ko && "로 붙여넣기"}
      </p>
      {showUrlInput && (
        <form className="image-url-field" noValidate onSubmit={event => { event.preventDefault(); loadImage(urlValue) }}
          onKeyDown={event => { if (event.key === "Escape") closeUrlInput() }}>
          <label htmlFor="image-source-url">{t("urlLabel")}</label>
          <div className="image-url-actions">
            <Input id="image-source-url" type="url" autoFocus required placeholder={t("urlPlaceholder")}
              value={urlValue} onChange={event => setUrlValue(event.target.value)} />
            <button type="button" className="cl-btn cl-btn-ghost" onClick={closeUrlInput}>{t("cancel")}</button>
            <button type="submit" className="cl-btn cl-btn-primary" disabled={isLoading || !urlValue.trim()}>{t("load")}</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="cl-error">{error}</p>}
    </div>
  )

  return (
    <div className="space-y-4">
      <div
        className={cn(
          "relative border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/25 hover:border-muted-foreground/50",
          isLoading && "opacity-50 pointer-events-none"
        )}
        role="button"
        tabIndex={0}
        aria-label={t("dropText")}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInputRef.current?.click() } }}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={() => fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileInput}
        />

        <div className="flex flex-col items-center space-y-4">
          <div className="p-4 rounded-full bg-muted">
            <IoCloudUploadOutline className="h-8 w-8 text-muted-foreground" />
          </div>

          <div className="space-y-2">
            <p className="text-lg font-medium">
              {isLoading ? t("loading") : t("dropText")}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("pasteHint")}
            </p>
          </div>

          <div className="flex items-center space-x-2 text-xs text-muted-foreground">
            <IoImageOutline className="h-4 w-4" />
            <span>{t("fileTypes")}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center">
        <div className="flex-1 border-t border-border" />
        <span className="px-4 text-sm text-muted-foreground">{t("or")}</span>
        <div className="flex-1 border-t border-border" />
      </div>

      {showUrlInput ? (
        <div className="image-url-field">
          <label htmlFor="image-source-url" className="text-sm">{t("urlLabel")}</label>
          <div className="image-url-actions">
          <Input
            id="image-source-url"
            type="url"
            aria-label={t("urlLabel")}
            placeholder={t("urlPlaceholder")}
            value={urlValue}
            onChange={(e) => setUrlValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadImage(urlValue)}
          />
          <Button variant="ghost" onClick={closeUrlInput}>
            {t("cancel")}
          </Button>
          <Button onClick={() => loadImage(urlValue)} disabled={isLoading}>
            {t("load")}
          </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => setShowUrlInput(true)}
        >
          <IoLinkOutline className="h-4 w-4 mr-2" />
          {t("loadFromUrl")}
        </Button>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive text-center">{error}</p>
      )}
    </div>
  )
}

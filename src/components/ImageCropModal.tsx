'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Check, Crop, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react'

const CROP_VIEWPORT_PX = 260
const OUTPUT_SIZE_PX = 1000

export interface CropImageDimensions {
  naturalWidth: number
  naturalHeight: number
}

export function computeSquareCropGeometry(
  dims: CropImageDimensions,
  zoom: number,
  offset: { x: number; y: number },
  viewportSize = CROP_VIEWPORT_PX
) {
  const safeW = Math.max(1, dims.naturalWidth)
  const safeH = Math.max(1, dims.naturalHeight)
  const clampedZoom = Math.min(3, Math.max(1, zoom))
  const baseScale = Math.max(viewportSize / safeW, viewportSize / safeH)
  const totalScale = baseScale * clampedZoom
  const dispW = safeW * totalScale
  const dispH = safeH * totalScale
  const maxOffX = Math.max(0, (dispW - viewportSize) / 2)
  const maxOffY = Math.max(0, (dispH - viewportSize) / 2)
  const clampedX = Math.min(maxOffX, Math.max(-maxOffX, offset.x))
  const clampedY = Math.min(maxOffY, Math.max(-maxOffY, offset.y))

  const imgLeft = viewportSize / 2 + clampedX - dispW / 2
  const imgTop = viewportSize / 2 + clampedY - dispH / 2

  const srcX = Math.max(0, (0 - imgLeft) / totalScale)
  const srcY = Math.max(0, (0 - imgTop) / totalScale)
  const rawSrcSize = viewportSize / totalScale
  const srcSize = Math.min(rawSrcSize, safeW - srcX, safeH - srcY)

  return {
    dispW,
    dispH,
    clampedX,
    clampedY,
    maxOffX,
    maxOffY,
    srcX,
    srcY,
    srcSize,
  }
}

interface ImageCropModalProps {
  file: File | null
  title?: string
  onCancel: () => void
  onConfirm: (croppedFile: File) => void
}

export default function ImageCropModal({
  file,
  title = 'Sesuaikan Foto Produk (1:1)',
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  if (!file) return null
  const fileKey = `${file.name}-${file.size}-${file.lastModified}`
  return (
    <ImageCropModalBody
      key={fileKey}
      file={file}
      title={title}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

function ImageCropModalBody({
  file,
  title,
  onCancel,
  onConfirm,
}: {
  file: File
  title: string
  onCancel: () => void
  onConfirm: (croppedFile: File) => void
}) {
  const [objectUrl] = useState<string>(() => URL.createObjectURL(file))
  const [dims, setDims] = useState<CropImageDimensions | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [processing, setProcessing] = useState(false)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  )

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [objectUrl])

  const geom = dims
    ? computeSquareCropGeometry(dims, zoom, offset, CROP_VIEWPORT_PX)
    : null

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!geom) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: geom.clampedX,
      origY: geom.clampedY,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || !dims) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    const next = computeSquareCropGeometry(
      dims,
      zoom,
      { x: dragRef.current.origX + dx, y: dragRef.current.origY + dy },
      CROP_VIEWPORT_PX
    )
    setOffset({ x: next.clampedX, y: next.clampedY })
  }

  const handlePointerUp = () => {
    dragRef.current = null
  }

  const handleZoomChange = (nextZoom: number) => {
    setZoom(nextZoom)
    if (dims) {
      const next = computeSquareCropGeometry(dims, nextZoom, offset, CROP_VIEWPORT_PX)
      setOffset({ x: next.clampedX, y: next.clampedY })
    }
  }

  const handleApplyCrop = async () => {
    if (!imgRef.current || !geom || processing) return
    setProcessing(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = OUTPUT_SIZE_PX
      canvas.height = OUTPUT_SIZE_PX
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        onConfirm(file)
        return
      }
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, OUTPUT_SIZE_PX, OUTPUT_SIZE_PX)
      ctx.drawImage(
        imgRef.current,
        geom.srcX,
        geom.srcY,
        geom.srcSize,
        geom.srcSize,
        0,
        0,
        OUTPUT_SIZE_PX,
        OUTPUT_SIZE_PX
      )

      const exportBlob = (mime: string, quality?: number) =>
        new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality))

      let blob = await exportBlob('image/webp', 0.9)
      let ext = 'webp'
      if (!blob || !blob.type.includes('webp')) {
        blob = await exportBlob('image/png')
        ext = 'png'
      }
      if (!blob) {
        onConfirm(file)
        return
      }
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'produk'
      const croppedFile = new File([blob], `${baseName}.${ext}`, { type: blob.type })
      onConfirm(croppedFile)
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-[var(--vibe-surface)] border border-[var(--vibe-border)] rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crop className="w-4 h-4 text-[var(--vibe-accent-1)]" />
            <h3 className="text-sm font-black text-[var(--vibe-text-main)]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup pemotong gambar"
            className="w-8 h-8 rounded-full bg-[var(--vibe-surface-sub)] flex items-center justify-center text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] font-medium text-[var(--vibe-text-sub)]">
          Geser dan perbesar foto agar pas di bingkai persegi 1:1.
        </p>

        <div className="flex justify-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: CROP_VIEWPORT_PX, height: CROP_VIEWPORT_PX }}
            className="relative overflow-hidden rounded-2xl bg-slate-900 border-2 border-[var(--vibe-border)] touch-none select-none cursor-grab active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={objectUrl}
              alt="Pratinjau potong 1:1"
              onLoad={(e) => {
                const target = e.currentTarget
                if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                  setDims({
                    naturalWidth: target.naturalWidth,
                    naturalHeight: target.naturalHeight,
                  })
                }
              }}
              style={
                geom
                  ? {
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: geom.dispW,
                      height: geom.dispH,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      transform: `translate(calc(-50% + ${geom.clampedX}px), calc(-50% + ${geom.clampedY}px))`,
                      pointerEvents: 'none',
                      userSelect: 'none',
                    }
                  : { opacity: 0 }
              }
            />

            {/* Panduan grid 3x3 */}
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
              <div className="border-r border-b border-white/25" />
              <div className="border-r border-b border-white/25" />
              <div className="border-b border-white/25" />
              <div className="border-r border-b border-white/25" />
              <div className="border-r border-b border-white/25" />
              <div className="border-b border-white/25" />
              <div className="border-r border-white/25" />
              <div className="border-r border-white/25" />
              <div />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 px-1">
          <ZoomOut className="w-4 h-4 text-[var(--vibe-text-muted)] shrink-0" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            aria-label="Zoom foto"
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            className="w-full accent-[var(--vibe-accent-1)] cursor-pointer"
          />
          <ZoomIn className="w-4 h-4 text-[var(--vibe-text-muted)] shrink-0" />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={processing}
            className="flex-1 py-2.5 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-main)] text-xs font-black"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleApplyCrop}
            disabled={processing || !dims}
            className="flex-1 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {processing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Gunakan Foto</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

'use client'

// Photo with the skeleton drawn on it. The chosen metric is drawn with its arc and value;
// the points it uses can be dragged to correct them.

import { useCallback, useEffect, useRef } from 'react'
import { ang3, fromUp, TOE, type Draw, type Pt } from '@/lib/form-check/templates'

const SEG: [number, number][] = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]]
const ACC = '#E0763A', BLUE = '#7FB0C9', YEL = '#FFD400'

interface Props {
  image: HTMLCanvasElement | HTMLImageElement | null
  width: number
  height: number
  points: Pt[] | null
  draws: Draw[]
  focus: number
  usedPoints: number[]
  onMove?: (index: number, p: Pt) => void
}

export default function PoseCanvas({ image, width, height, points, draws, focus, usedPoints, onMove }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drag = useRef<number | null>(null)

  const paint = useCallback(() => {
    const cv = ref.current
    if (!cv || !image) return
    const cx = cv.getContext('2d')!
    const s = Math.max(width, height) / 700
    cx.clearRect(0, 0, width, height)
    cx.drawImage(image, 0, 0, width, height)
    if (!points) return
    const P = points
    cx.lineCap = 'round'
    const line = (a: Pt, b: Pt, color: string, w: number, dash?: number[]) => {
      cx.setLineDash(dash ?? []); cx.strokeStyle = color; cx.lineWidth = w * s
      cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke(); cx.setLineDash([])
    }
    const arc = (B: Pt, a1: number, a2: number, label: number) => {
      let d = a2 - a1
      while (d > Math.PI) d -= 2 * Math.PI
      while (d < -Math.PI) d += 2 * Math.PI
      const R = 34 * s
      cx.strokeStyle = YEL; cx.lineWidth = 3.5 * s
      cx.beginPath(); cx.arc(B.x, B.y, R, a1, a1 + d, d < 0); cx.stroke()
      const m = a1 + d / 2, tx = B.x + Math.cos(m) * (R + 26 * s), ty = B.y + Math.sin(m) * (R + 26 * s)
      const t = `${Math.round(label)}°`
      cx.font = `800 ${20 * s}px sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle'
      const w = cx.measureText(t).width + 12 * s
      cx.fillStyle = 'rgba(15,14,12,.85)'; cx.fillRect(tx - w / 2, ty - 14 * s, w, 28 * s)
      cx.fillStyle = '#fff'; cx.fillText(t, tx, ty)
    }
    for (const [a, b] of SEG) line(P[a], P[b], 'rgba(255,255,255,.5)', 3)
    draws.forEach((d, i) => {
      if (i === focus) return
      line(P[d.a], P[d.b], 'rgba(224,118,58,.45)', 3)
      if (d.t !== 'vert') line(P[d.b], P[d.c], 'rgba(224,118,58,.45)', 3)
    })
    const d = draws[focus]
    if (d) {
      const A = P[d.a], B = P[d.b]
      if (d.t === 'angle') {
        const C = P[d.c]
        line(A, B, ACC, 5); line(C, B, ACC, 5)
        arc(B, Math.atan2(A.y - B.y, A.x - B.x), Math.atan2(C.y - B.y, C.x - B.x), ang3(A, B, C))
      } else if (d.t === 'flex') {
        const C = P[d.c], ux = B.x - A.x, uy = B.y - A.y, n = Math.hypot(ux, uy) || 1, L = Math.hypot(C.x - B.x, C.y - B.y)
        line(B, { x: B.x + (ux / n) * L, y: B.y + (uy / n) * L }, BLUE, 2.5, [8 * s, 6 * s])
        line(A, B, ACC, 5); line(B, C, ACC, 5)
        arc(B, Math.atan2(uy, ux), Math.atan2(C.y - B.y, C.x - B.x), 180 - ang3(A, B, C))
      } else {
        const L = Math.hypot(B.x - A.x, B.y - A.y)
        line(A, { x: A.x, y: A.y - L }, BLUE, 2.5, [8 * s, 6 * s])
        line(A, B, ACC, 5)
        arc(A, -Math.PI / 2, Math.atan2(B.y - A.y, B.x - A.x), fromUp(A, B))
      }
    }
    for (const i of usedPoints) {
      const p = P[i]; if (!p) continue
      cx.fillStyle = i === TOE ? YEL : BLUE; cx.strokeStyle = '#fff'; cx.lineWidth = 2.5 * s
      cx.beginPath(); cx.arc(p.x, p.y, 7 * s, 0, 7); cx.fill(); cx.stroke()
    }
  }, [image, width, height, points, draws, focus, usedPoints])

  useEffect(() => { paint() }, [paint])

  const toImg = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) * width) / r.width, y: ((e.clientY - r.top) * height) / r.height }
  }

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      className="w-full h-auto block touch-none rounded-xl"
      onPointerDown={e => {
        if (!points || !onMove) return
        const q = toImg(e), lim = (30 * Math.max(width, height) / 700) ** 2
        let best: number | null = null, bd = lim
        for (const i of usedPoints) {
          const p = points[i]; if (!p) continue
          const dd = (p.x - q.x) ** 2 + (p.y - q.y) ** 2
          if (dd < bd) { bd = dd; best = i }
        }
        if (best !== null) { drag.current = best; e.currentTarget.setPointerCapture(e.pointerId) }
      }}
      onPointerMove={e => { if (drag.current !== null && onMove) onMove(drag.current, toImg(e)) }}
      onPointerUp={() => { drag.current = null }}
      onPointerCancel={() => { drag.current = null }}
    />
  )
}

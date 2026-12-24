// lib/form-check/pose.ts
// Loads MediaPipe Pose (in the browser, from the jsDelivr CDN) and finds the 33 body points on an image.
// Client only. The model files (~25 MB) are cached by the browser after the first load.

const VERSION = '0.5.1675469404'
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/pose@${VERSION}/`

export interface Landmark { x: number; y: number; visibility?: number }

interface PoseResults { poseLandmarks?: Landmark[] }
interface PoseInstance {
  setOptions(o: Record<string, unknown>): void
  onResults(cb: (r: PoseResults) => void): void
  initialize(): Promise<void>
  reset(): void
  send(i: { image: HTMLCanvasElement }): Promise<void>
}
type PoseCtor = new (o: { locateFile: (f: string) => string }) => PoseInstance

let loading: Promise<PoseInstance> | null = null
let pending: ((l: Landmark[] | null) => void) | null = null

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve()
    const s = document.createElement('script')
    s.src = src
    s.crossOrigin = 'anonymous'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('לא הצלחתי לטעון את מודל הזיהוי'))
    document.head.appendChild(s)
  })
}

export function loadPose(): Promise<PoseInstance> {
  if (!loading) {
    loading = (async () => {
      await loadScript(BASE + 'pose.js')
      const Pose = (window as unknown as { Pose: PoseCtor }).Pose
      const pose = new Pose({ locateFile: f => BASE + f })
      pose.setOptions({ modelComplexity: 1, smoothLandmarks: false, enableSegmentation: false, minDetectionConfidence: 0.4 })
      pose.onResults(r => { const p = pending; pending = null; p?.(r.poseLandmarks ?? null) })
      await pose.initialize()
      return pose
    })()
    loading.catch(() => { loading = null })
  }
  return loading
}

/** Finds the body on the canvas. Returns 33 points with x,y as 0..1 of the canvas, or null. */
export async function detectPose(canvas: HTMLCanvasElement): Promise<Landmark[] | null> {
  const pose = await loadPose()
  pose.reset()
  const result = new Promise<Landmark[] | null>(resolve => { pending = resolve })
  await pose.send({ image: canvas })
  return result
}

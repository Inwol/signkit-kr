import { useRef, type PointerEvent } from 'react'
import { Eraser } from 'lucide-react'
export function Draw({ change }: { change: (url: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = useRef<number | null>(null)
  function draw(e: PointerEvent<HTMLCanvasElement>, start: boolean) {
    const node = e.currentTarget
    if (start) {
      node.setPointerCapture(e.pointerId)
      active.current = e.pointerId
    }
    if (active.current !== e.pointerId) return
    const rect = node.getBoundingClientRect(),
      ctx = node.getContext('2d')!
    const x = ((e.clientX - rect.left) * node.width) / rect.width,
      y = ((e.clientY - rect.top) * node.height) / rect.height
    ctx.strokeStyle = '#1c3142'
    ctx.lineWidth = 5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (start) {
      ctx.beginPath()
      ctx.moveTo(x, y)
    } else {
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  }
  return (
    <div>
      <canvas
        width="960"
        height="340"
        ref={canvas}
        aria-label="직접 서명하기"
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e, false)}
        onPointerUp={(e) => {
          if (active.current === e.pointerId) {
            active.current = null
            change(e.currentTarget.toDataURL())
          }
        }}
      />
      <button
        className="quiet"
        onClick={() => {
          canvas.current!.getContext('2d')!.clearRect(0, 0, 960, 340)
          change('')
        }}
      >
        <Eraser />
        지우기
      </button>
    </div>
  )
}

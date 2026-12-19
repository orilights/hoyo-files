import type { Ref } from 'vue'
import type { PlayerFrame } from '@/types'

export function useMpegPlayer(
  canvasRef: Ref<HTMLCanvasElement | null>,
  read: (index: number) => Promise<PlayerFrame | null>,
  display: (time: number, first: boolean) => void,
  pause: () => void,
  fail: (error: unknown) => void,
  wait: () => void,
) {
  let generation = 0
  let timer = 0
  let deadline = 0
  let target = 0
  let fps = 30
  let count = 0
  let available = 0
  let finished = false
  let running = false
  let first = true
  let active = true
  let ended = false
  let waiting = false

  function stop() {
    generation++
    clearTimeout(timer)
    timer = 0
    running = false
    active = false
  }

  async function pump() {
    if (running || (!active && !first))
      return
    if (count && target >= count) {
      ended = true
      stop()
      pause()
      return
    }
    if (!finished && target + 2 >= available) {
      if (!first && !waiting) {
        waiting = true
        wait()
      }
      return
    }
    running = true
    const token = generation
    try {
      const frame = await read(target)
      if (token !== generation)
        return
      running = false
      if (!frame) {
        if (finished)
          throw new Error('视频帧不完整')
        return
      }
      const el = canvasRef.value
      const ctx = el?.getContext('2d')
      if (!el || !ctx)
        throw new Error('浏览器无法显示视频')
      if (el.width !== frame.width || el.height !== frame.height) {
        el.width = frame.width
        el.height = frame.height
      }
      ctx.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0)
      display(target * 1000 / fps, first || waiting)
      waiting = false
      target++
      first = false
      if (active) {
        const now = performance.now()
        deadline = Math.max(deadline, now - 1000 / fps) + 1000 / fps
        timer = window.setTimeout(tick, Math.max(0, deadline - now))
      }
    }
    catch (error) {
      if (token === generation)
        fail(error)
    }
  }

  function tick() {
    timer = 0
    void pump()
  }

  return {
    stop,
    get ended() { return ended },
    get playing() { return active },
    setPlaying(value: boolean) {
      active = value
      clearTimeout(timer)
      timer = 0
      deadline = performance.now()
      if (active)
        tick()
      else
        pause()
    },
    reset(time: number, play: boolean) {
      stop()
      active = play
      ended = finished = false
      first = true
      waiting = false
      available = 0
      deadline = 0
      target = Math.max(0, Math.min(count - 1, Math.floor(time * fps / 1000)))
    },
    update(rate?: number, total?: number, frames?: number, eof = false) {
      fps = rate || fps
      count = total || count
      available = frames ?? available
      finished = eof
      if (!timer)
        void pump()
      return count ? available / count : 0
    },
    async waitForCapacity(signal: AbortSignal) {
      const full = () => available - target > fps * 6
      while (!signal.aborted && full())
        await new Promise(resolve => setTimeout(resolve, 80))
    },
  }
}

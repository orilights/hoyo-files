import type { UsmStreamSource } from '@/utils/usmRange'
import type { UsmKeyframe, UsmScanStart } from '@/utils/usmScan'
import { formatBytes } from '@/utils/file'
import { parseIvfFps, planScanStart, scanUsmKeyframes } from '@/utils/usmScan'

const ESTIMATE_THRESHOLD_MS = 30000

export function usePlayerSeek(source: UsmStreamSource) {
  const progress = ref('')
  const keyframes: UsmKeyframe[] = []
  const seen = new Set<number>()
  let last = 0

  function merge(newFrames: UsmKeyframe[]) {
    for (const kf of newFrames) {
      if (seen.has(kf.offset))
        continue
      keyframes.push(kf)
      seen.add(kf.offset)
      last = Math.max(last, kf.ptsMs)
    }
  }

  function before(target: number) {
    let best: UsmKeyframe | undefined
    for (const kf of keyframes) {
      if (kf.ptsMs <= target && (!best || kf.ptsMs > best.ptsMs))
        best = kf
    }
    return best
  }

  async function scan(target: number, duration: number, codec: string, fps: number, ivfHeader: Uint8Array | null, signal: AbortSignal) {
    const anchor = before(target)
    let start: UsmScanStart | undefined
    if (codec !== 'vp9') {
      start = {
        offset: anchor?.offset ?? 0,
        fpsNum: Math.round(fps * 1000),
        fpsDen: 1000,
        codec,
        frame: Math.round((anchor?.ptsMs ?? 0) * fps / 1000),
      }
    }
    else if (anchor != null && ivfHeader) {
      const { fpsNum, fpsDen } = await parseIvfFps(ivfHeader)
      start = { offset: anchor.offset, fpsNum, fpsDen }

      // 锚点距目标较远时，先估算字节位置并重新同步，
      // 直接落到目标附近，避免顺序扫过中间整段。
      if (target - anchor.ptsMs > ESTIMATE_THRESHOLD_MS) {
        const planned = await planScanStart(
          source,
          target,
          duration,
          fpsNum,
          fpsDen,
          anchor.offset,
          signal,
        )
        if (planned) {
          start = planned
        }
      }
    }

    return scanUsmKeyframes(source, target, signal, (info) => {
      progress.value = `已扫描 ${formatBytes(info.bytes)} · 已定位 ${info.keyframeCount} 个关键帧`
    }, start)
  }

  return {
    progress,
    keyframes,
    merge,
    before,
    scan,
    get last() { return last },
  }
}

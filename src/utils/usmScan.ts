import type { UsmStreamSource } from '@/utils/usmRange'
import { getUsmFileSize, streamUsmFrom } from '@/utils/usmRange'
import { initWasm } from '@/utils/usmWasm'

export interface UsmKeyframe {
  /** 关键帧时间戳（毫秒） */
  ptsMs: number
  /** 关键帧在 USM 文件中的绝对字节偏移 */
  offset: number
}

export interface UsmScanProgress {
  /** 已扫描的绝对字节数 */
  bytes: number
  /** 已定位的关键帧数 */
  keyframeCount: number
}

/** 扫描起点状态：从已知锚点（目标之前最近的关键帧）续扫时提供 */
export interface UsmScanStart {
  codec?: string
  frame?: number
  /** 起始扫描的绝对字节偏移（对齐到 chunk 头） */
  offset: number
  /** 已知 fps 分子 */
  fpsNum: number
  /** 已知 fps 分母 */
  fpsDen: number
}

export async function parseIvfFps(header: Uint8Array) {
  const [fpsNum, fpsDen] = (await initWasm()).ivf_rate(header)
  return { fpsNum, fpsDen }
}

class ScanDoneError extends Error {}

export async function scanUsmKeyframes(
  source: UsmStreamSource,
  targetMs: number | null,
  signal: AbortSignal,
  onProgress?: (info: UsmScanProgress) => void,
  start?: UsmScanStart,
): Promise<UsmKeyframe[]> {
  const keyframes: UsmKeyframe[] = []
  const { SeekIndex } = await initWasm()
  const index = new SeekIndex(start?.offset ?? 0, start?.fpsNum ?? 30, start?.fpsDen ?? 1)
  if (start?.codec)
    index.set_timeline(start.codec, start.frame ?? 0)
  try {
    await streamUsmFrom(source, start?.offset ?? 0, async (data) => {
      const pairs = index.push(data)
      for (let i = 0; i < pairs.length; i += 2)
        keyframes.push({ ptsMs: pairs[i], offset: pairs[i + 1] })
      onProgress?.({ bytes: index.offset, keyframeCount: keyframes.length })
      if (targetMs != null && (keyframes.at(-1)?.ptsMs ?? -1) >= targetMs)
        throw new ScanDoneError()
    }, signal)
  }
  catch (e) {
    if (!(e instanceof ScanDoneError))
      throw e
  }
  finally {
    index.free()
  }
  return keyframes
}

/** 估算安全边距（毫秒）：估算点「宁早勿晚」向前退让的时长，覆盖码率波动与关键帧间隔 */
const ESTIMATE_SAFETY_MS = 8000
/** 跳转收益阈值（字节）：估算跳转省下的字节低于此值则不值得，回退顺序扫 */
const MIN_ESTIMATE_SKIP_BYTES = 4 * 1024 * 1024

async function syncToChunkBoundary(
  source: UsmStreamSource,
  estOffset: number,
  signal: AbortSignal,
): Promise<number | null> {
  const wasm = await initWasm()
  let buf = new Uint8Array(0)
  let absBase = estOffset
  let result: number | null = null

  try {
    await streamUsmFrom(source, estOffset, async (data) => {
      const merged = new Uint8Array(buf.length + data.length)
      merged.set(buf, 0)
      merged.set(data, buf.length)
      buf = merged

      const found = wasm.sync_offset(buf)
      if (found >= 0) {
        result = absBase + found
        throw new ScanDoneError()
      }
      const keep = Math.min(512, buf.length)
      absBase += buf.length - keep
      buf = buf.slice(-keep)
    }, signal)
  }
  catch (e) {
    if (e instanceof ScanDoneError)
      return result
    return null
  }

  return result
}

/**
 * 规划扫描起点：用「总时长 → 文件大小」线性估算目标字节偏移，经魔数
 * 重新同步后返回一个对齐到 chunk 头的续扫起点。失败（文件大小未知、同步
 * 失败、收益太小）时返回 null，由调用方回退到锚点顺序扫。
 */
export async function planScanStart(
  source: UsmStreamSource,
  targetMs: number,
  durationMs: number,
  fpsNum: number,
  fpsDen: number,
  minOffset: number,
  signal: AbortSignal,
): Promise<UsmScanStart | null> {
  if (durationMs <= 0 || targetMs <= 0)
    return null
  const fileSize = await getUsmFileSize(source, signal)
  if (fileSize == null || fileSize <= 0)
    return null

  const bytesPerMs = fileSize / durationMs
  let estOffset = Math.floor(targetMs * bytesPerMs - bytesPerMs * ESTIMATE_SAFETY_MS)
  estOffset = Math.max(0, estOffset)

  // 跳转省下的字节太少则不值得，回退顺序扫
  if (estOffset - minOffset < MIN_ESTIMATE_SKIP_BYTES)
    return null

  const aligned = await syncToChunkBoundary(source, estOffset, signal)
  if (aligned == null)
    return null

  return { offset: aligned, fpsNum, fpsDen }
}

/// <reference lib="webworker" />
import type { PlayerRequest, UsmPcmPlaneChunk, UsmPushResult } from '@/types'
import * as wasm from '@/assets/usm/usm_decoder.js'

/** Int16 交织 PCM → Float32 平面（每声道一个 Float32Array），并 transfer 返回 */
function convertPcmToPlanes(pcm: any): UsmPcmPlaneChunk {
  const i16 = new Int16Array(pcm.pcm_i16_bytes.buffer, pcm.pcm_i16_bytes.byteOffset, pcm.pcm_i16_bytes.byteLength / 2)
  const nc: number = pcm.channel_count
  const frames = i16.length / nc
  const planes: Float32Array[] = []
  for (let ch = 0; ch < nc; ch++) {
    const plane = new Float32Array(frames)
    for (let i = 0; i < frames; i++)
      plane[i] = i16[i * nc + ch] / 32768.0
    planes.push(plane)
  }
  return {
    channel: pcm.channel,
    sample_rate: pcm.sample_rate,
    channel_count: nc,
    timestamp_ms: Number(pcm.timestamp_ms),
    planes,
  }
}

/** 把解码结果中的 Uint8Array 全部转为可 transfer 的 ArrayBuffer，并收集 transfer 列表 */
function collectTransferables(result: UsmPushResult): ArrayBuffer[] {
  const transfer: ArrayBuffer[] = []
  if (result.init_segment) {
    transfer.push(result.init_segment.buffer as ArrayBuffer)
  }
  for (const c of result.clusters)
    transfer.push(c.buffer as ArrayBuffer)
  for (const pcm of result.audio_pcm_chunks) {
    for (const plane of pcm.planes)
      transfer.push(plane.buffer as ArrayBuffer)
  }
  if (result.ivf_header)
    transfer.push(result.ivf_header.buffer as ArrayBuffer)
  return transfer
}

/** 把 WASM push/finish 原始结果转换为可传输的 UsmPushResult */
function toUsmPushResult(raw: any): UsmPushResult {
  return {
    init_segment: raw.init_segment ?? null,
    clusters: raw.clusters ?? [],
    audio_pcm_chunks: (raw.audio_pcm_chunks ?? []).map(convertPcmToPlanes),
    mime: raw.mime,
    fps: raw.fps,
    frames: raw.frames,
    count: raw.count,
    duration_ms: typeof raw.duration_ms === 'number' ? raw.duration_ms : null,
    ivf_header: raw.ivf_header ? new Uint8Array(raw.ivf_header) : null,
    keyframes: Array.isArray(raw.keyframes) ? Array.from(raw.keyframes) : [],
  }
}

let stream: wasm.UsmStreamDecoder
let mpeg: wasm.MpegPlayer | undefined
let frame = 0
let fps = 0

globalThis.onmessage = ({ data }: MessageEvent<{ id: number, request: PlayerRequest }>) => {
  const { request, id } = data
  function reply(result?: unknown, transfer: Transferable[] = []) {
    globalThis.postMessage({ id, result }, transfer)
  }
  try {
    if (request.type === 'create') {
      wasm.initSync({ module: request.module })
      stream = new wasm.UsmStreamDecoder(request.key, request.codec, request.profile, request.md5)
      if (request.codec === 'mpeg1')
        mpeg = new wasm.MpegPlayer()
      return reply()
    }
    if (request.type === 'seek') {
      stream.seek(request.offset, request.time)
      if (mpeg) {
        mpeg.free()
        mpeg = new wasm.MpegPlayer()
        frame = Math.round(request.time * fps / 1000)
      }
      return reply()
    }
    if (request.type === 'frame') {
      if (!mpeg)
        throw new Error('视频帧解码器未初始化')
      while (frame < request.index) {
        if (!mpeg.skip_frame())
          return reply(null)
        frame++
      }
      const pixels = mpeg.next_frame()
      if (!pixels)
        return reply(null)
      frame++
      return reply({ pixels, width: mpeg.width, height: mpeg.height }, [pixels.buffer])
    }
    const result = toUsmPushResult(request.type === 'push' ? stream.push(request.data) : stream.finish())
    if (mpeg) {
      if (result.init_segment) {
        mpeg.configure(result.init_segment, frame)
        fps = mpeg.fps
        result.init_segment = null
      }
      for (const packet of result.clusters)
        mpeg.push(packet)
      result.clusters = []
      if (request.type === 'finish')
        mpeg.finish()
    }
    reply(result, collectTransferables(result))
  }
  catch (error) {
    globalThis.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}

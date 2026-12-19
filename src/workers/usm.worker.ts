/// <reference lib="webworker" />

import type { DecodeMkvRequest } from '@/types'
import { initFlac, initWasm } from '@/utils/usmWasm'

function concatBytes(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

globalThis.onmessage = async ({ data: msg }: MessageEvent<DecodeMkvRequest>) => {
  try {
    const data = concatBytes(msg.parts)
    msg.parts.length = 0
    const [wasm, flac] = await Promise.all([
      initWasm(),
      msg.audioCodec === 'flac' ? initFlac() : undefined,
    ])
    const mkv = wasm.export_mkv(data, msg.key, msg.chIndex, flac?.encode_flac, msg.profile, msg.md5)
    globalThis.postMessage(new Blob([mkv as BlobPart], { type: 'video/x-matroska' }))
  }
  catch (error) {
    globalThis.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}

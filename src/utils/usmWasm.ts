import decoderUrl from '@/assets/usm/usm_decoder_bg.wasm?url'

function once<T>(load: () => Promise<T>) {
  let ready: Promise<T> | undefined
  return () => ready ??= load().catch((error) => {
    ready = undefined
    throw error
  })
}

// The page probes headers and scans indexes. Workers share the compiled code,
// but each playback session owns its memory and decoder state.
export const loadDecoderModule = once(async () => {
  const response = await fetch(decoderUrl)
  if (!response.ok)
    throw new Error(`视频解码器加载失败（HTTP ${response.status}）`)
  if (response.headers.get('Content-Type')?.startsWith('application/wasm') && WebAssembly.compileStreaming)
    return WebAssembly.compileStreaming(response)
  return WebAssembly.compile(await response.arrayBuffer())
})

export const initWasm = once(async () => {
  const [decoder, module] = await Promise.all([import('@/assets/usm/usm_decoder.js'), loadDecoderModule()])
  decoder.initSync({ module })
  return decoder
})

export const initFlac = once(async () => {
  const encoder = await import('@/assets/usm/flac_encoder.js')
  await encoder.default()
  return encoder
})

import type { DecodeMkvRequest, PlayerFrame, PlayerRequest, UsmConfig, UsmMkvOptions, UsmPushResult } from '@/types'
import { loadDecoderModule } from '@/utils/usmWasm'

export type UsmStreamDecoderProxy = Awaited<ReturnType<typeof getUsmStreamDecoder>>

export async function getUsmStreamDecoder(key: string, codec: string, profile: UsmConfig['profile'], signal: AbortSignal, md5?: string) {
  signal.throwIfAborted()
  const worker = new Worker(new URL('../workers/playback.worker.ts', import.meta.url), { type: 'module' })
  let id = 0
  let closed = false
  const pending = new Map<number, { resolve: (value: any) => void, reject: (reason: Error) => void }>()
  function free(reason = new DOMException('Player closed', 'AbortError')) {
    if (closed)
      return
    closed = true
    signal.removeEventListener('abort', abort)
    worker.terminate()
    for (const request of pending.values())
      request.reject(reason)
    pending.clear()
  }
  function abort() {
    free()
  }
  signal.addEventListener('abort', abort, { once: true })
  worker.onmessage = ({ data }) => {
    const request = pending.get(data.id)
    pending.delete(data.id)
    if (data.error)
      request?.reject(new Error(data.error))
    else
      request?.resolve(data.result)
  }
  worker.onerror = event => free(new DOMException(event.message, 'OperationError'))

  function send<T>(request: PlayerRequest, transfer: Transferable[] = []) {
    return new Promise<T>((resolve, reject) => {
      if (closed)
        throw new DOMException('Player closed', 'AbortError')
      pending.set(++id, { resolve, reject })
      worker.postMessage({ id, request }, transfer)
    })
  }

  try {
    await send<void>({ type: 'create', key, codec, profile, md5, module: await loadDecoderModule() })
  }
  catch (error) {
    free()
    throw error
  }
  return {
    push(bytes: Uint8Array) {
      const data = bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice()
      return send<UsmPushResult>({ type: 'push', data }, [data.buffer])
    },
    finish: () => send<UsmPushResult>({ type: 'finish' }),
    frame: (index: number) => send<PlayerFrame | null>({ type: 'frame', index }),
    seek: (offset: number, time: number) =>
      send<void>({ type: 'seek', offset, time }),
    free: abort,
  }
}

/** 整段解码为 MKV（导出用），在 worker 中执行 */
export async function decodeUsmToMkv(parts: Uint8Array[], signal: AbortSignal, options: UsmMkvOptions) {
  signal.throwIfAborted()
  // 单独创建实例，取消时可立即终止同步解码，不影响原神播放和 MKV 导出。
  const worker = new Worker(new URL('../workers/usm.worker.ts', import.meta.url), { type: 'module' })
  let cancel: () => void
  return new Promise<Blob>((resolve, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel)
    worker.onmessage = ({ data }: MessageEvent<Blob | { message: string }>) => {
      if (data instanceof Blob)
        resolve(data)
      else
        reject(new Error(data.message))
    }
    worker.onerror = event => reject(new Error(event.message || 'USM 解码失败'))
    const request: DecodeMkvRequest = { ...options, type: 'decodeMkv', parts }
    worker.postMessage(request, [...new Set(parts.map(part => part.buffer))])
  }).finally(() => {
    signal.removeEventListener('abort', cancel)
    worker.terminate()
  })
}

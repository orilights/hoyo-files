const VIDEO = 0x40534656 // @SFV
const AUDIO = 0x40534641 // @SFA

function videoFormat(bytes: Uint8Array): 'ivf' | 'mpegvideo' | 'h264' {
  const magic = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(0)
  if (magic === 0x444B4946) // DKIF
    return 'ivf'
  if (magic === 0x000001B3)
    return 'mpegvideo'
  if (magic === 1 || magic >>> 8 === 1)
    return 'h264'
  throw new Error('不支持的视频编码或视频已加密')
}

export function demuxUsm(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const frames: Uint8Array<ArrayBuffer>[] = []
  const times: number[] = []
  const channels: Uint8Array[][] = []
  let fps = 0
  let width = 0
  let height = 0
  let nonce = 0n

  for (let pos = 0; pos < bytes.length;) {
    const tag = view.getUint32(pos)
    const end = pos + 8 + view.getUint32(pos + 4)
    if (end > bytes.length)
      throw new Error('USM 文件不完整')

    const start = pos + 8 + bytes[pos + 9]
    const type = bytes[pos + 15]
    if (tag === VIDEO && type === 1) {
      // 星铁 VIDEO_HDRINFO 的两种行布局（74 / 76 字节）都以帧率及其后 7 个 uint32 字段结尾。
      // 部分新版文件在行末追加了 8 字节的 nonce。
      const row = start + 8 + view.getUint16(start + 10)
      width = view.getUint32(row)
      height = view.getUint32(row + 4)
      const strings = start + 8 + view.getUint32(start + 12)
      const hasNonce = new TextDecoder().decode(bytes.subarray(strings, end)).includes('nonce\0')
      if (hasNonce)
        nonce = view.getBigUint64(strings - 8)
      const rate = strings - 36 - (hasNonce ? 8 : 0)
      fps = view.getUint32(rate) / view.getUint32(rate + 4)
    }
    if (type === 0) {
      const data = bytes.subarray(start, end - view.getUint16(pos + 10))
      if (tag === VIDEO) {
        frames.push(data)
        times.push(view.getUint32(pos + 16))
      }
      if (tag === AUDIO) {
        const channel = bytes[pos + 12]
        channels[channel] ??= []
        channels[channel].push(data)
      }
    }
    pos = end
  }

  if (!frames.length || !width || !height || !Number.isFinite(fps) || !fps)
    throw new Error('未找到 USM 视频轨道')
  return { format: videoFormat(frames[0]), width, height, fps, frames, times, nonce, audio: channels.filter(Boolean) }
}

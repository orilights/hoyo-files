// 星铁旧版使用 CRI ADX，按声道交替存储 4 位 ADPCM 块。
export function decodeAdx(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (view.getUint16(0) !== 0x8000 || data[4] !== 3 || data[6] !== 4)
    throw new Error('不支持的 ADX 音频格式')

  const offset = view.getUint16(2) + 4
  const blockSize = data[5]
  const channels = data[7]
  const rate = view.getUint32(8)
  const count = view.getUint32(12)
  const samples = (blockSize - 2) * 2
  if (!channels || samples <= 0 || offset + Math.ceil(count / samples) * channels * blockSize > data.length)
    throw new Error('ADX 音轨不完整')

  const a = Math.SQRT2 - Math.cos(2 * Math.PI * view.getUint16(16) / rate)
  const b = Math.SQRT2 - 1
  const c = (a - Math.sqrt(a * a - b * b)) / b
  const k1 = Math.trunc(c * 8192)
  const k2 = Math.trunc(-c * c * 4096)
  const pcm = new Int16Array(count * channels)
  for (let ch = 0; ch < channels; ch++) {
    let prev = data[18] === 4 ? view.getInt16(24 + ch * 4) : 0
    let older = data[18] === 4 ? view.getInt16(26 + ch * 4) : 0
    let pos = offset + ch * blockSize
    // 用头部的采样数截断末块，跳过尾部的 0x8001 结束标记。
    for (let start = 0; start < count; start += samples, pos += blockSize * channels) {
      const scale = view.getUint16(pos) + 1
      const length = Math.min(samples, count - start)
      for (let i = 0; i < length; i++) {
        const byte = data[pos + 2 + (i >> 1)]
        const delta = i & 1 ? byte << 28 >> 28 : byte << 24 >> 28
        const value = delta * scale + ((prev * k1 + older * k2) >> 12)
        older = prev
        prev = Math.max(-32768, Math.min(32767, value))
        pcm[(start + i) * channels + ch] = prev
      }
    }
  }
  return { sample_rate: rate, channel_count: channels, pcm_i16_bytes: new Uint8Array(pcm.buffer) }
}

// decode_hca 输出标准的 16 位 PCM WAV。
export function wavPcm(wav: Uint8Array) {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  return { sample_rate: view.getUint32(24, true), channel_count: view.getUint16(22, true), pcm_i16_bytes: wav.subarray(44) }
}

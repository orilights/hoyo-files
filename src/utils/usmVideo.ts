import type { demuxUsm } from '@/utils/usmDemux'

interface VideoFrame {
  data: Uint8Array
  key: boolean
  index: number
}

// 每个 @SFV 包是一帧。Annex B 的三或四字节起始码在 MKV 中改为大端长度。
function annexB(frame: Uint8Array) {
  const units: Uint8Array[] = []
  let start = 0
  for (let i = 2; i < frame.length; i++) {
    if (frame[i] !== 1 || frame[i - 1] || frame[i - 2])
      continue
    if (start)
      units.push(frame.subarray(start, frame[i - 3] === 0 ? i - 3 : i - 2))
    start = i + 1
  }
  if (start)
    units.push(frame.subarray(start))
  return units
}

// 只读 SPS 和 slice 头，跳过防竞争字节。
function bitReader(unit: Uint8Array) {
  let bit = 8
  function read(count: number) {
    let value = 0
    for (let i = 0; i < count; i++) {
      const pos = bit >> 3
      if (!(bit & 7) && unit[pos] === 3 && unit[pos - 1] === 0 && unit[pos - 2] === 0)
        bit += 8
      if (bit >= unit.length * 8)
        throw new Error('H.264 帧头不完整')
      value = value * 2 + ((unit[bit >> 3] >> (7 - (bit & 7))) & 1)
      bit++
    }
    return value
  }
  function ue() {
    let zeros = 0
    while (!read(1))
      zeros++
    return 2 ** zeros - 1 + read(zeros)
  }
  return { read, ue }
}

function pictureOrder(sps: Uint8Array) {
  const { read, ue } = bitReader(sps)
  const profile = read(8)
  read(16)
  ue() // seq_parameter_set_id
  if (profile >= 100) {
    const chroma = ue()
    if (chroma === 3)
      read(1)
    ue()
    ue()
    read(1)
    if (read(1))
      throw new Error('不支持自定义 H.264 缩放矩阵')
  }
  const frameBits = ue() + 4
  const type = ue()
  if (type === 2)
    return null
  if (type !== 0)
    throw new Error('不支持的 H.264 图像顺序类型')
  const bits = ue() + 4
  const range = 2 ** bits
  let previous = 0
  return (slice: Uint8Array, idr: boolean) => {
    const { read, ue } = bitReader(slice)
    ue() // first_mb_in_slice
    ue() // slice_type
    ue() // pic_parameter_set_id
    read(frameBits)
    if (idr) {
      ue()
      previous = 0
    }
    const low = read(bits)
    // pic_order_cnt_lsb 会回绕。只有参考帧可更新下一帧的基准。
    const order = low + Math.round((previous - low) / range) * range
    if (slice[0] & 0x60)
      previous = order
    return order
  }
}

function avcVideo(packets: Uint8Array[]) {
  const first = annexB(packets[0])
  const sps = first.find(unit => (unit[0] & 31) === 7)
  const pps = first.find(unit => (unit[0] & 31) === 8)
  if (!sps || !pps)
    throw new Error('缺少 H.264 参数集')
  // AVCDecoderConfigurationRecord 使用四字节 NAL 长度和一组 SPS/PPS。
  const config = [1, sps[1], sps[2], sps[3], 0xFF, 0xE1]
  const codecPrivate = Uint8Array.of(...config, sps.length >> 8, sps.length, ...sps, 1, pps.length >> 8, pps.length, ...pps)
  const order = pictureOrder(sps)
  const frames: VideoFrame[] = []
  const group: VideoFrame[] = []
  function finishGroup() {
    // 只更新显示序号，写入顺序仍为解码顺序。
    group.sort((a, b) => a.index - b.index)
    const start = frames.length - group.length
    group.forEach((frame, i) => frame.index = start + i)
    group.length = 0
  }
  for (const [i, packet] of packets.entries()) {
    const units = i === 0 ? first : annexB(packet)
    const slice = units.find(unit => (unit[0] & 31) === 1 || (unit[0] & 31) === 5)
    if (!slice)
      throw new Error('未找到 H.264 视频帧')
    const key = (slice[0] & 31) === 5
    if (key)
      finishGroup()
    const data = new Uint8Array(units.reduce((size, unit) => size + 4 + unit.length, 0))
    const view = new DataView(data.buffer)
    let pos = 0
    for (const unit of units) {
      view.setUint32(pos, unit.length)
      data.set(unit, pos + 4)
      pos += unit.length + 4
    }
    const frame = { data, key, index: order ? order(slice, key) : frames.length }
    frames.push(frame)
    if (order)
      group.push(frame)
  }
  finishGroup()
  return { codec: 'V_MPEG4/ISO/AVC', codecPrivate, frames }
}

export function prepareVideo({ format, frames: packets }: Pick<ReturnType<typeof demuxUsm>, 'format' | 'frames'>) {
  if (format === 'h264')
    return avcVideo(packets)

  const frames: VideoFrame[] = []
  if (format === 'ivf') {
    for (const [i, packet] of packets.entries()) {
      const view = new DataView(packet.buffer, packet.byteOffset, packet.length)
      // 首包可能只有 IVF 文件头，也可能包含首帧。
      for (let pos = i === 0 ? 32 : 0; pos < packet.length;) {
        const size = view.getUint32(pos, true)
        pos += 12
        if (pos + size > packet.length)
          throw new Error('IVF 视频帧不完整')
        const data = packet.subarray(pos, pos + size)
        frames.push({ data, key: !(data[0] & 0x0C), index: frames.length })
        pos += size
      }
    }
    return { codec: 'V_VP9', frames }
  }

  let base = 0
  for (const data of packets) {
    let pos = 0
    const view = new DataView(data.buffer, data.byteOffset, data.length)
    while (pos + 6 <= data.length && view.getUint32(pos) !== 0x00000100)
      pos++
    if (pos + 6 > data.length)
      throw new Error('未找到 MPEG-1 视频帧')
    const key = ((data[pos + 5] >> 3) & 7) === 1
    if (key)
      base = frames.length
    const temporalReference = view.getUint16(pos + 4) >> 6
    frames.push({ data, key, index: base + temporalReference })
  }
  return { codec: 'V_MPEG1', frames }
}

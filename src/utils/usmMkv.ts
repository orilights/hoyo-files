import type { prepareVideo } from '@/utils/usmVideo'

interface AudioTrack {
  channel: number
  channel_count: number
  sample_rate: number
  samples_per_frame: number
  codec_private?: Uint8Array
  frames: Uint8Array[]
  sampleCount: number
}

const languages = ['zho', 'eng', 'jpn', 'kor']
const encoder = new TextEncoder()

function uint(value: number, size = Math.max(1, Math.ceil(Math.log2(value + 1) / 8))) {
  const bytes = new Uint8Array(size)
  for (let i = size - 1; i >= 0; i--) {
    bytes[i] = value
    value = Math.floor(value / 256)
  }
  return bytes
}

function float(value: number) {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, value)
  return bytes
}

// EBML 可变长度整数的最高有效位标记长度，全 1 保留给未知大小。
function header(id: number, length: number) {
  const size = Math.ceil(Math.log2(length + 2) / 7)
  return Uint8Array.of(...uint(id), ...uint(2 ** (size * 7) + length, size))
}

function element(id: number, ...values: (number | string | Uint8Array)[]) {
  const parts = values.map(v => typeof v === 'string' ? encoder.encode(v) : typeof v === 'number' ? uint(v) : v)
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  const prefix = header(id, length)
  const result = new Uint8Array(prefix.length + length)
  result.set(prefix)
  let pos = prefix.length
  for (const part of parts) {
    result.set(part, pos)
    pos += part.length
  }
  return result
}

type VideoTrack = ReturnType<typeof prepareVideo> & { width: number, height: number, fps: number }

export function muxMkv(video: VideoTrack, audio: AudioTrack[]) {
  const ebml = element(
    0x1A45DFA3,
    element(0x4286, 1),
    element(0x42F7, 1),
    element(0x42F2, 4),
    element(0x42F3, 8),
    element(0x4282, 'matroska'),
    element(0x4287, 4),
    element(0x4285, 2),
  )
  const duration = Math.max(video.frames.length / video.fps, ...audio.map(t => t.sampleCount / t.sample_rate))
  const info = element(
    0x1549A966,
    element(0x2AD7B1, 1000000),
    element(0x4489, float(duration * 1000)),
    element(0x4D80, 'Hoyo Files'),
    element(0x5741, 'Hoyo Files'),
  )
  const tracks = element(
    0x1654AE6B,
    element(
      0xAE,
      element(0xD7, 1),
      element(0x73C5, 1),
      element(0x83, 1),
      element(0x86, video.codec),
      element(0x23E383, Math.round(1e9 / video.fps)),
      ...('codecPrivate' in video ? [element(0x63A2, video.codecPrivate)] : []),
      element(0xE0, element(0xB0, video.width), element(0xBA, video.height)),
    ),
    ...audio.map((t, i) => element(
      0xAE,
      element(0xD7, i + 2),
      element(0x73C5, i + 2),
      element(0x83, 2),
      element(0x22B59C, languages[t.channel] ?? 'und'),
      element(0x88, i === 0 ? 1 : 0),
      ...(t.codec_private
        ? [element(0x86, 'A_FLAC'), element(0x63A2, t.codec_private)]
        : [element(0x86, 'A_PCM/INT/LIT')]),
      element(0xE1, element(0xB5, float(t.sample_rate)), element(0x9F, t.channel_count), element(0x6264, 16)),
    )),
  )

  // 按解码时间交织音视频，SimpleBlock 写显示时间。每个关键帧单独起一个 Cluster。
  const blocks = video.frames.map(({ data, key, index }, i) => ({
    track: 1,
    time: Math.round(index * 1000 / video.fps),
    dts: i / video.fps,
    key,
    data,
  }))
  audio.forEach((track, i) => {
    track.frames.forEach((data, index) => {
      const time = index * track.samples_per_frame / track.sample_rate
      blocks.push({ track: i + 2, time: Math.round(time * 1000), dts: time, key: true, data })
    })
  })
  blocks.sort((a, b) => a.dts - b.dts)

  const parts: Uint8Array[] = []
  const cues: { time: number, offset: number }[] = []
  let length = 0
  for (let i = 0; i < blocks.length;) {
    const first = blocks[i]
    const time = first.time
    if (first.track === 1 && first.key)
      cues.push({ time, offset: length })
    const cluster: Uint8Array[] = [element(0xE7, time)]
    do {
      const { track, time: pts, key, data } = blocks[i++]
      const delta = pts - time
      cluster.push(Uint8Array.of(...header(0xA3, data.length + 4), 0x80 | track, delta >> 8, delta, key ? 0x80 : 0), data)
    } while (i < blocks.length && !(blocks[i].track === 1 && blocks[i].key) && blocks[i].time - time < 30000)
    const size = cluster.reduce((sum, part) => sum + part.length, 0)
    const prefix = header(0x1F43B675, size)
    parts.push(prefix, ...cluster)
    length += prefix.length + size
  }

  // 索引放在 Cluster 前，固定偏移字段宽度以提前计算索引长度。
  function index(base: number) {
    return element(0x1C53BB6B, ...cues.map(cue => element(
      0xBB,
      element(0xB3, cue.time),
      element(0xB7, element(0xF7, 1), element(0xF1, uint(base + cue.offset, 8))),
    )))
  }
  const base = info.length + tracks.length + index(0).length
  const segment = header(0x18538067, base + length)
  return new Blob([ebml, segment, info, tracks, index(base), ...parts] as BlobPart[], { type: 'video/x-matroska' })
}

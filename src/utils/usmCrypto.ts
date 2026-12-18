import type { UsmKey } from '@/types'
import type { demuxUsm } from '@/utils/usmDemux'

type Tracks = ReturnType<typeof demuxUsm>

function hexBytes(hex: string) {
  return Uint8Array.from(hex.match(/../g)!, byte => Number.parseInt(byte, 16))
}

// CRI USM 使用小端密钥的低 56 位，所有运算按字节截断。
function videoMask(key: string) {
  const m = new Uint8Array(32)
  m.set(hexBytes(key).reverse())
  m[3] -= 0x34
  m[4] += 0xF9
  m[5] ^= 0x13
  m[6] += 0x61
  m[7] = ~m[0]
  m[8] = m[2] + m[1]
  m[9] = m[1] - m[7]
  m[10] = ~m[2]
  m[11] = ~m[1]
  m[12] = m[11] + m[9]
  m[13] = m[8] - m[3]
  m[14] = ~m[13]
  m[15] = m[10] - m[11]
  m[16] = m[8] - m[15]
  m[17] = m[16] ^ m[7]
  m[18] = ~m[15]
  m[19] = m[3] ^ 0x10
  m[20] = m[4] - 0x32
  m[21] = m[5] + 0xED
  m[22] = m[6] ^ 0xF3
  m[23] = m[19] - m[15]
  m[24] = m[21] + m[7]
  m[25] = 0x21 - m[19]
  m[26] = m[20] ^ m[23]
  m[27] = m[22] * 2
  m[28] = m[23] + 0x44
  m[29] = m[3] + m[4]
  m[30] = m[5] - m[22]
  m[31] = m[29] ^ m[19]
  return m
}

function unmask({ frames, audio }: Tracks, key: string) {
  const mask = videoMask(key)
  const inverse = mask.map(byte => ~byte)
  const feedback = new Uint8Array(32)
  for (const frame of frames) {
    if (frame.length < 0x240)
      continue
    // 先解后段。前段的掩码依赖后段开头的 256 字节明文。
    feedback.set(inverse)
    for (let i = 0x140; i < frame.length; i++) {
      const j = i & 31
      frame[i] ^= feedback[j]
      feedback[j] = frame[i] ^ inverse[j]
    }
    feedback.set(mask)
    for (let i = 0x40; i < 0x140; i++) {
      const j = i & 31
      feedback[j] ^= frame[i + 0x100]
      frame[i] ^= feedback[j]
    }
  }

  const audioMask = inverse.map((byte, i) => i & 1 ? 'URUC'.charCodeAt((i >> 1) & 3) : byte)
  for (const track of audio) {
    for (const packet of track) {
      for (let i = 0x140; i < packet.length; i++)
        packet[i] ^= audioMask[i & 31]
    }
  }
}

async function decryptAes({ frames, times, nonce }: Tracks, hex: string) {
  const key = await crypto.subtle.importKey('raw', hexBytes(hex), 'AES-CTR', false, ['decrypt'])
  const counter = new Uint8Array(16)
  const view = new DataView(counter.buffer)
  view.setBigUint64(0, nonce)
  for (const [i, frame] of frames.entries()) {
    if (frame.length <= 0x40)
      continue
    view.setUint32(8, times[i])
    const payload = frame.subarray(0x40)
    const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter, length: 32 }, key, payload)
    payload.set(new Uint8Array(plain))
  }
}

export async function decryptUsm(tracks: Tracks, key: UsmKey) {
  if (tracks.nonce) {
    if (typeof key !== 'object')
      throw new Error('此版本缺少 AES 视频密钥')
    await decryptAes(tracks, key.aes)
    return key.audio
  }
  if (typeof key !== 'string')
    throw new Error('此版本缺少 CRI 视频密钥')
  if (key !== '0000000000000000')
    unmask(tracks, key)
}

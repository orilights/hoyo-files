import type { UsmPcmPlaneChunk } from '@/types'
import { AUDIO_LANG_LABELS, USM_AUDIO_LANGS } from '@/constants/core'
import { useSettings } from '@/store/settings'

type TimedChunk = UsmPcmPlaneChunk & { playback_timestamp_ms?: number }

export function usePlayerAudio(clock: () => number, paused: () => boolean, log: (message: string) => void) {
  const audioChannelList = ref<number[]>([])
  const currentChannel = ref(0)
  const audioStatusText = ref('')

  let audioCtx: AudioContext | null = null
  let gainNode: GainNode | null = null
  const settings = useSettings()

  const audioVolume = computed({
    get: () => settings.usmPlayerVolume,
    set: (val: number) => { settings.usmPlayerVolume = val },
  })

  function getChannelLabel(ch: number): string {
    return AUDIO_LANG_LABELS[USM_AUDIO_LANGS[ch]] ?? `通道 ${ch}`
  }
  watch(audioVolume, (val) => {
    if (gainNode)
      gainNode.gain.value = val
  })

  let hasAutoSwitched = false
  watch(audioChannelList, (channels) => {
    if (hasAutoSwitched || channels.length === 0)
      return
    const prefIdx = USM_AUDIO_LANGS.indexOf(settings.usmDefaultAudioLang)
    if (prefIdx >= 0 && channels.includes(prefIdx)) {
      switchChannel(prefIdx)
      hasAutoSwitched = true
    }
  }, { deep: true })

  const audioPcmByChannel = new Map<number, TimedChunk[]>()
  const streamAudioNodes: AudioBufferSourceNode[] = []
  let streamAudioActive = false
  let streamAudioReady = false
  let audioTimeBase = 0
  let pendingPcmChunks: TimedChunk[] = []
  let audioTimestampCorrectionCount = 0
  let maxAudioTimestampCorrectionMs = 0
  let audioLateTrimCount = 0
  let audioLateDropCount = 0
  let maxAudioLateMs = 0

  function audioChunkStartMs(chunk: TimedChunk): number {
    return chunk.playback_timestamp_ms ?? chunk.timestamp_ms
  }

  function audioChunkDurationMs(chunk: TimedChunk): number {
    return (chunk.planes[0]?.length ?? 0) * 1000 / chunk.sample_rate
  }

  function scheduleOnePcmChunk(chunk: TimedChunk) {
    if (!audioCtx)
      return
    const sr: number = chunk.sample_rate
    const nc: number = chunk.channel_count
    const frameCount = chunk.planes[0]?.length ?? 0
    if (frameCount === 0)
      return
    const t = audioTimeBase + audioChunkStartMs(chunk) / 1000
    const duration = frameCount / sr
    const lateBy = Math.max(0, audioCtx.currentTime - t)
    if (lateBy >= duration) {
      audioLateDropCount++
      maxAudioLateMs = Math.max(maxAudioLateMs, lateBy * 1000)
      return
    }
    if (lateBy > 0) {
      audioLateTrimCount++
      maxAudioLateMs = Math.max(maxAudioLateMs, lateBy * 1000)
    }
    const abuf = audioCtx.createBuffer(nc, frameCount, sr)
    // worker 已把 Int16 交织 PCM 转为 Float32 平面，这里直接 memcpy 到 AudioBuffer
    for (let ch = 0; ch < nc; ch++)
      abuf.copyToChannel(chunk.planes[ch] as Float32Array<ArrayBuffer>, ch)
    const src = audioCtx.createBufferSource()
    src.buffer = abuf
    src.connect(gainNode ?? audioCtx.destination)
    // 块迟到时从正确的样本偏移开始，避免完整块延后播放并与下一块重叠。
    src.start(Math.max(t, audioCtx.currentTime), lateBy)
    streamAudioNodes.push(src)
    src.onended = () => {
      const index = streamAudioNodes.indexOf(src)
      if (index >= 0)
        streamAudioNodes.splice(index, 1)
      src.disconnect()
    }
  }

  function stopAllStreamNodes() {
    for (const node of streamAudioNodes) {
      try {
        node.stop(0)
      }
      catch {}
      node.disconnect()
    }
    streamAudioNodes.length = 0
  }

  function rescheduleStreamAudio() {
    if (!streamAudioActive || !streamAudioReady || !audioCtx)
      return
    stopAllStreamNodes()
    audioTimeBase = audioCtx.currentTime - clock()
    const vt = clock()
    const chunks = audioPcmByChannel.get(currentChannel.value) ?? []
    for (const chunk of chunks) {
      if ((audioChunkStartMs(chunk) + audioChunkDurationMs(chunk)) / 1000 >= vt - 0.05)
        scheduleOnePcmChunk(chunk)
    }
  }

  function feedAudioChunk(chunk: TimedChunk) {
    const chNo: number = chunk.channel
    if (!audioChannelList.value.length)
      currentChannel.value = chNo
    if (!audioPcmByChannel.has(chNo)) {
      audioPcmByChannel.set(chNo, [])
      if (!audioChannelList.value.includes(chNo))
        audioChannelList.value.push(chNo)
    }
    const chChunks = audioPcmByChannel.get(chNo)!
    const previous = chChunks[chChunks.length - 1]
    if (previous) {
      const expectedMs = audioChunkStartMs(previous) + audioChunkDurationMs(previous)
      const correctionMs = Math.abs(chunk.timestamp_ms - expectedMs)
      const discontinuityThresholdMs = Math.max(5, audioChunkDurationMs(chunk) / 2)
      if (correctionMs <= discontinuityThresholdMs) {
        chunk.playback_timestamp_ms = expectedMs
        if (correctionMs > 0.001) {
          audioTimestampCorrectionCount++
          maxAudioTimestampCorrectionMs = Math.max(maxAudioTimestampCorrectionMs, correctionMs)
        }
      }
      else {
        chunk.playback_timestamp_ms = chunk.timestamp_ms
        log(`[audio] 通道 ${chNo} 时间轴跳变 ${correctionMs.toFixed(3)}ms，重新锚定`)
      }
    }
    else {
      chunk.playback_timestamp_ms = chunk.timestamp_ms
    }
    chChunks.push(chunk)
    const cutoffMs = clock() * 1000 - 120000
    while (chChunks.length > 0 && audioChunkStartMs(chChunks[0]) < cutoffMs)
      chChunks.shift()
    if (chNo !== currentChannel.value)
      return
    if (streamAudioReady)
      scheduleOnePcmChunk(chunk)
    else
      pendingPcmChunks.push(chunk)
  }

  function play() {
    log(`[video] playing @ ${clock().toFixed(3)}s`)
    // 视频开始播放即隐藏 loading（后台可能仍在继续解压/缓冲）
    void audioCtx?.resume()
    if (streamAudioReady) {
      rescheduleStreamAudio()
      return
    }
    if (!streamAudioActive || streamAudioReady || !audioCtx)
      return
    streamAudioReady = true
    audioTimeBase = audioCtx.currentTime - clock()
    audioStatusText.value = ''
    for (const chunk of pendingPcmChunks)
      scheduleOnePcmChunk(chunk)
    pendingPcmChunks.length = 0
  }

  function syncCanvas(first: boolean) {
    if (first)
      play()
    else if (audioCtx && Math.abs(audioCtx.currentTime - audioTimeBase - clock()) > 0.1)
      rescheduleStreamAudio()
  }

  function switchChannel(chNo: number) {
    currentChannel.value = chNo
    if (!streamAudioReady) {
      pendingPcmChunks.length = 0
      const newChunks = audioPcmByChannel.get(chNo) ?? []
      pendingPcmChunks.push(...newChunks)
    }
    else {
      rescheduleStreamAudio()
      if (paused())
        audioCtx?.suspend()
    }
  }

  function onAudioChannelChange(event: Event) {
    switchChannel(Number((event.target as HTMLSelectElement).value))
  }

  function resetAudioForSeek() {
    audioPcmByChannel.clear()
    pendingPcmChunks = []
    stopAllStreamNodes()
    if (audioCtx)
      audioTimeBase = audioCtx.currentTime - clock()
  }

  function isAudioCovered(ms: number): boolean {
    if (audioChannelList.value.length === 0)
      return true
    const chunks = audioPcmByChannel.get(currentChannel.value)
    if (!chunks || chunks.length === 0)
      return false
    const first = chunks[0]
    const last = chunks[chunks.length - 1]
    const endMs = audioChunkStartMs(last) + audioChunkDurationMs(last)
    return ms >= audioChunkStartMs(first) - 50 && ms <= endMs + 50
  }

  function init() {
    audioCtx = new AudioContext()
    gainNode = audioCtx.createGain()
    gainNode.gain.value = audioVolume.value
    gainNode.connect(audioCtx.destination)
    streamAudioActive = true
  }

  function pause() {
    void audioCtx?.suspend()
  }

  function close() {
    stopAllStreamNodes()
    streamAudioActive = false
    void audioCtx?.close()
    audioCtx = null
    gainNode = null
  }

  function debug(kv: (key: string, value: unknown) => void, formatTime: (ms: number) => string) {
    kv('streamAudioActive', streamAudioActive)
    kv('streamAudioReady', streamAudioReady)
    kv('audioCtx.state', audioCtx?.state ?? '-')
    kv('音频通道', audioChannelList.value.join(',') || '-')
    kv('当前通道', currentChannel.value)
    kv('音频状态', audioStatusText.value || '-')
    kv('时间戳连续化', `${audioTimestampCorrectionCount} 次 · 最大 ${maxAudioTimestampCorrectionMs.toFixed(3)}ms`)
    kv('迟到块裁剪/丢弃', `${audioLateTrimCount}/${audioLateDropCount} · 最大 ${maxAudioLateMs.toFixed(3)}ms`)
    for (const [ch, chunks] of audioPcmByChannel) {
      const first = chunks[0] ? audioChunkStartMs(chunks[0]) : null
      const last = chunks[chunks.length - 1]
      const end = last ? audioChunkStartMs(last) + audioChunkDurationMs(last) : null
      kv(`PCM 通道 ${ch}`, `${chunks.length} 块 · ${first == null ? '-' : formatTime(first)}–${end == null ? '-' : formatTime(end)}`)
    }
    kv('调度节点数', streamAudioNodes.length)
  }

  return {
    init,
    play,
    syncCanvas,
    pause,
    close,
    debug,
    isAudioCovered,
    feedAudioChunk,
    resetAudioForSeek,
    audioChannelList,
    audioVolume,
    audioStatusText,
    currentChannel,
    getChannelLabel,
    onAudioChannelChange,
  }
}

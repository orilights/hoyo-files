import type { Ref } from 'vue'
import type { UsmPushResult } from '@/types'
import type { UsmStreamDecoderProxy } from '@/utils/usm'
import type { UsmStreamSource } from '@/utils/usmRange'
import type { UsmKeyframe } from '@/utils/usmScan'
import { makeSourceBufferQueue } from '@/composables/player/sourceBuffer'
import { useMpegPlayer } from '@/composables/player/useMpegPlayer'
import { usePlayerAudio } from '@/composables/player/usePlayerAudio'
import { usePlayerControls } from '@/composables/player/usePlayerControls'
import { usePlayerDebug } from '@/composables/player/usePlayerDebug'
import { usePlayerSeek } from '@/composables/player/usePlayerSeek'
import { getUsmConfig } from '@/constants/games'
import { formatBytes } from '@/utils/file'
import { getUsmStreamDecoder } from '@/utils/usm'
import { streamProbedVideo, streamUsmFrom } from '@/utils/usmRange'

export interface PlayerProps {
  filename: string
  keyHex: string
  md5?: string
  source: UsmStreamSource
}

export function useUsmPlayer(
  props: PlayerProps,
  videoRef: Ref<HTMLVideoElement | null>,
  playerShellRef: Ref<HTMLElement | null>,
  canvasRef: Ref<HTMLCanvasElement | null>,
) {
  const phase = ref<'init' | 'buffering' | 'playing' | 'error'>('init')
  const errorMsg = ref('')
  const progress = ref(0)
  const showHelp = ref(false)
  const progressLabel = ref('')

  let mediaSource: MediaSource | null = null
  let objectUrl: string | null = null

  const bufferedProgress = ref(0)
  const durationMs = ref<number | null>(null)
  let ivfHeader: Uint8Array | null = null
  const seek = usePlayerSeek(props.source)
  const { keyframes, before: findKeyframeBefore, merge: mergeKeyframes, progress: scanProgressText } = seek
  let decoder: UsmStreamDecoderProxy | null = null
  let sbRef: SourceBuffer | null = null
  let sbQueueRef: ReturnType<typeof makeSourceBufferQueue> | null = null
  let streamController: AbortController | null = null
  let streamToken = 0
  let manualSeeking = false
  let queuedSeekMs: number | null = null

  // ── 自绘进度条状态 ──────────────────────────────────────────────
  const currentTimeMs = ref(0)
  const isPlaying = ref(false)
  // ── 调试面板状态 ──────────────────────────────────────────────
  const debug = usePlayerDebug()
  const { log, debugText } = debug
  let loadedBytes = 0
  let loadedChunksCount = 0
  let clusterCount = 0
  let initSegCount = 0
  let audioChunkCount = 0
  let seekCount = 0
  let lastSeekInfo = ''
  let debugTimer: ReturnType<typeof setInterval> | null = null
  let scanController: AbortController | null = null

  // ── 扫描遮罩状态 ──────────────────────────────────────────────
  const isScanning = ref(false)

  const codec = ref('')
  const lifetime = new AbortController()
  const config = getUsmConfig(props.source.gameId)
  const preroll = config?.seekPrerollMs ?? 0
  const canvasMode = computed(() => codec.value === 'mpeg1')
  let fps = 30
  const audio = usePlayerAudio(
    () => canvasMode.value ? currentTimeMs.value / 1000 : videoRef.value?.currentTime ?? 0,
    () => !isPlaying.value,
    log,
  )
  const controls = usePlayerControls(playerShellRef, phase, durationMs, currentTimeMs, isPlaying, audio.audioVolume, togglePlay, performSeek)
  const { isDraggingSeek } = controls
  const mpeg = useMpegPlayer(
    canvasRef,
    index => decoder!.frame(index),
    (time, first) => {
      currentTimeMs.value = time
      phase.value = 'playing'
      isPlaying.value = mpeg.playing
      if (mpeg.playing)
        audio.syncCanvas(first)
    },
    () => {
      isPlaying.value = false
      audio.pause()
    },
    fail,
    audio.pause,
  )

  function fail(error: unknown) {
    if (lifetime.signal.aborted || (error as Error)?.name === 'AbortError')
      return
    phase.value = 'error'
    errorMsg.value = error instanceof Error ? error.message : String(error)
    log(errorMsg.value)
    dispose()
  }

  async function handlePushResult(r: UsmPushResult, eof = false) {
    if (r.mime && !mediaSource)
      await openMediaSource(r.mime)
    fps = r.fps || fps
    if (canvasMode.value) {
      bufferedProgress.value = mpeg.update(r.fps, r.count, r.frames, eof)
      if (r.frames)
        clusterCount = r.frames
    }
    if (r.init_segment) {
      initSegCount++
      sbQueueRef!.append(r.init_segment)
    }
    for (const c of r.clusters) {
      clusterCount++
      sbQueueRef!.append(c)
    }
    for (const chunk of r.audio_pcm_chunks) {
      audioChunkCount++
      audio.feedAudioChunk(chunk)
    }

    // 首次拿到总时长即设置，使 <video> 立即显示正确时长与进度条
    if (durationMs.value == null && r.duration_ms != null && r.duration_ms > 0) {
      durationMs.value = r.duration_ms
      log(`解析到总时长 ${formatTime(r.duration_ms)}`)
      void applyDurationWhenIdle()
    }
    // 仅用于扫描时读取帧率
    if (!ivfHeader && r.ivf_header) {
      ivfHeader = r.ivf_header
      log(`缓存 IVF 头（${r.ivf_header.byteLength} B）`)
    }
    // 关键帧索引（扁平数组 [pts0, off0, pts1, off1, ...]），去重合并
    const flat = r.keyframes
    const newKfs: UsmKeyframe[] = []
    for (let i = 0; i + 1 < flat.length; i += 2)
      newKfs.push({ ptsMs: flat[i], offset: flat[i + 1] })
    if (newKfs.length > 0) {
      const before = keyframes.length
      mergeKeyframes(newKfs)
      if (keyframes.length > before)
        log(`关键帧索引 +${keyframes.length - before}（共 ${keyframes.length}）`)
    }
  }

  /** 等待 SourceBuffer 空闲后再设置 duration（append 期间 updating=true 会抛错） */
  async function applyDurationWhenIdle() {
    for (;;) {
      if (!mediaSource || mediaSource.readyState !== 'open' || durationMs.value == null)
        return
      if (sbRef && sbRef.updating) {
        await new Promise<void>((resolve) => {
          const onEnd = () => {
            sbRef?.removeEventListener('updateend', onEnd)
            resolve()
          }
          sbRef?.addEventListener('updateend', onEnd)
        })
        continue
      }
      try {
        mediaSource.duration = durationMs.value / 1000
      }
      catch {}
      return
    }
  }

  /** 从 offset 起流式拉取到 EOF，逐段解码 + append（带背压） */
  async function runStream(offset: number) {
    progress.value = 0
    const token = ++streamToken
    streamController?.abort()
    const controller = new AbortController()
    streamController = controller
    const signal = controller.signal
    let receivedBytes = 0

    log(`[流] 从偏移 ${offset} 开始拉取（token ${token}）`)

    try {
      const consume = async (data: Uint8Array) => {
        if (token !== streamToken || signal.aborted)
          return
        // push() 会 transfer data.buffer，await 返回后 data 已 detach、byteLength 变为 0。
        const dataByteLength = data.byteLength
        const r = await decoder!.push(data)
        if (token !== streamToken || signal.aborted)
          return
        await handlePushResult(r)
        receivedBytes += dataByteLength
        loadedBytes += dataByteLength
        loadedChunksCount++
        progressLabel.value = `已加载 ${formatBytes(receivedBytes)}`
        if (canvasMode.value)
          await mpeg.waitForCapacity(signal)
        else
          await sbQueueRef?.waitForCapacity(signal)
      }
      if (!decoder)
        await streamProbedVideo(props.source, signal, openPlayer, consume)
      else
        await streamUsmFrom(props.source, offset, consume, signal)

      if (token !== streamToken || signal.aborted) {
        log(`[流] token ${token} 中止（已接收 ${formatBytes(receivedBytes)}）`)
        return
      }

      const r = await decoder!.finish()
      if (token !== streamToken || signal.aborted)
        return
      await handlePushResult(r, true)
      await sbQueueRef?.waitDrained(signal)
      signal.throwIfAborted()

      // 兜底：此时缓冲已排空、SourceBuffer 必然空闲，确保时长已设置
      if (durationMs.value != null && mediaSource?.readyState === 'open') {
        try {
          mediaSource.duration = durationMs.value / 1000
        }
        catch {}
      }

      progress.value = 100
      progressLabel.value = '加载完成'
      log(`[流] token ${token} 加载完成（${formatBytes(receivedBytes)}，${loadedChunksCount} 段）`)
      // remove/append will reopen the source when rebuilding after EOF.
      if (mediaSource?.readyState === 'open' && !sbRef?.updating)
        mediaSource.endOfStream()
    }
    catch (e) {
      if ((e as Error).name === 'AbortError') {
        log(`[流] token ${token} 被取消`)
        return
      }
      if (token !== streamToken || signal.aborted)
        return
      fail(e)
    }
  }

  /** 移除 startSec 之后的缓冲，保留之前（避免 seekable 清空导致 currentTime 被重置而卡死） */
  async function clearSourceBufferFrom(startSec: number) {
    const sb = sbRef
    const q = sbQueueRef
    if (!sb || !q)
      return
    try {
      await q.waitDrained(lifetime.signal)
      const removals: Array<[number, number]> = []
      for (let i = 0; i < sb.buffered.length; i++) {
        const s = sb.buffered.start(i)
        const e = sb.buffered.end(i)
        if (e > startSec)
          removals.push([Math.max(s, startSec), e])
      }
      for (const [s, e] of removals) {
        try {
          sb.remove(s, e)
        }
        catch {}
        await q.waitDrained(lifetime.signal)
      }
    }
    catch {}
  }

  function isTimeBuffered(ms: number): boolean {
    if (!sbRef)
      return false
    const t = ms / 1000
    for (let i = 0; i < sbRef.buffered.length; i++) {
      if (t >= sbRef.buffered.start(i) - 0.05 && t <= sbRef.buffered.end(i) + 0.05)
        return true
    }
    return false
  }

  function waitForBuffered(ms: number, timeoutMs = 6000, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs
      const tick = () => {
        if (signal?.aborted) {
          resolve(false)
          return
        }
        if (isTimeBuffered(ms)) {
          resolve(true)
          return
        }
        if (Date.now() >= deadline) {
          resolve(false)
          return
        }
        setTimeout(tick, 40)
      }
      tick()
    })
  }

  function formatTime(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000))
    const m = Math.floor(totalSec / 60)
    const s = totalSec % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }

  function togglePlay() {
    controls.showControlsTemporarily()
    if (canvasMode.value) {
      if (mpeg.ended) {
        void performSeek(0, true)
      }
      else {
        mpeg.setPlaying(!mpeg.playing)
        if (mpeg.playing) {
          isPlaying.value = true
          audio.play()
        }
      }
      return
    }
    const v = videoRef.value
    if (!v)
      return
    if (v.ended) {
      void performSeek(0, true).then(() => v.play()).catch(fail)
    }
    else if (v.paused) {
      void v.play().catch(fail)
    }
    else {
      v.pause()
    }
  }

  /** 统一 seek 入口：已缓冲直接跳，未缓冲走重建式 seek */
  async function performSeek(targetMs: number, resume = isPlaying.value) {
    if (durationMs.value == null || durationMs.value <= 0 || phase.value !== 'playing')
      return
    const clamped = Math.max(0, Math.min(durationMs.value, targetMs))

    // 视频已缓冲且音频数据也覆盖目标时，直接 seek；
    // 否则（尤其往回拖到已被清空的音频区域）走重建式 seek。
    if (!manualSeeking && !canvasMode.value && isTimeBuffered(clamped) && audio.isAudioCovered(clamped)) {
      log(`[seek] 目标 ${formatTime(clamped)} 已缓冲，直接跳转`)
      if (videoRef.value)
        videoRef.value.currentTime = clamped / 1000
      return
    }

    if (manualSeeking) {
      queuedSeekMs = clamped
      scanController?.abort()
      streamController?.abort()
      log(`[seek] 已排队最新目标 ${formatTime(clamped)}`)
      return
    }
    manualSeeking = true
    log(`[seek] 目标 ${formatTime(clamped)} 未缓冲，触发重建式 seek`)

    const wasPlaying = resume
    if (canvasMode.value)
      mpeg.stop()
    else
      videoRef.value?.pause()
    audio.pause()
    streamController?.abort()
    try {
      // 向后 seek 到尚未顺序解码过的区域：关键帧索引未覆盖目标时，
      // 先扫描到目标，否则 findKeyframeBefore 会回退到
      // 最后一个已知关键帧，导致进度条回跳/卡死。
      if (seek.last < clamped && progress.value !== 100) {
        progressLabel.value = '正在定位关键帧...'
        isScanning.value = true
        scanProgressText.value = '正在扫描关键帧...'
        scanController = new AbortController()

        const newKfs = await seek.scan(clamped, durationMs.value, codec.value, fps, ivfHeader, scanController.signal)
        mergeKeyframes(newKfs)
        scanController = null
        isScanning.value = false
        log(`[扫描] 完成（新增 ${newKfs.length} 个关键帧，索引共 ${keyframes.length}）`)
      }

      lifetime.signal.throwIfAborted()
      if (queuedSeekMs != null)
        return
      if (canvasMode.value) {
        const kf = findKeyframeBefore(Math.max(0, clamped - preroll)) ?? { ptsMs: 0, offset: 0 }
        seekCount++
        lastSeekInfo = formatTime(clamped)
        currentTimeMs.value = clamped
        audio.resetAudioForSeek()
        await decoder!.seek(kf.ptsMs ? kf.offset : 0, kf.ptsMs)
        mpeg.reset(clamped, wasPlaying)
        void runStream(kf.ptsMs ? kf.offset : 0)
        return
      }
      await rebuildSeek(clamped)
      if (wasPlaying && videoRef.value)
        void videoRef.value.play().catch(fail)
    }
    catch (e) {
      if ((e as Error).name !== 'AbortError') {
        log(`[seek] 错误：${(e as Error).message || String(e)}`)
        fail(e)
      }
    }
    finally {
      scanController = null
      isScanning.value = false
      manualSeeking = false
      if (!lifetime.signal.aborted && queuedSeekMs != null) {
        const next = queuedSeekMs
        queuedSeekMs = null
        queueMicrotask(() => void performSeek(next, wasPlaying))
      }
    }
  }

  /** 兜底：仅当浏览器因键盘等非自绘进度条方式 seek 到未缓冲区域时介入 */
  function onStreamSeeking() {
    if (manualSeeking)
      return
    const targetMs = (videoRef.value?.currentTime ?? 0) * 1000
    if (isTimeBuffered(targetMs))
      return
    void performSeek(targetMs)
  }

  async function rebuildSeek(targetMs: number) {
    const kf = findKeyframeBefore(Math.max(0, targetMs - preroll))
    if (!kf)
      throw new Error('未找到视频关键帧')

    seekCount++
    lastSeekInfo = `${formatTime(targetMs)} → 关键帧 ${formatTime(kf.ptsMs)}（偏移 ${kf.offset}）`
    log(`[seek] ${lastSeekInfo}`)

    // 立即使旧流失效，防止其迟到结果污染新缓冲
    streamToken++
    streamController?.abort()
    // 只移除关键帧之后的缓冲，保留之前，避免 seekable 清空导致卡死
    await clearSourceBufferFrom(kf.ptsMs / 1000)

    // 关键修复：先把播放头拨到关键帧，再开始拉取。
    // 否则背压 getBufferedAhead 会把「旧缓冲相对旧播放位置」误判为已超前缓冲，
    // 阻塞新流（waitForCapacity 永不返回），导致 waitForBuffered 超时、seek 失败。
    if (videoRef.value)
      videoRef.value.currentTime = kf.ptsMs / 1000

    const offset = kf.ptsMs === 0 ? 0 : kf.offset
    await decoder!.seek(offset, kf.ptsMs)
    audio.resetAudioForSeek()

    // 后台开始流式拉取（从关键帧到 EOF，带背压）
    void runStream(offset)
    const signal = streamController?.signal

    // 等目标所在 GOP 缓冲完成后精确落到用户请求时间，而不是停在关键帧。
    const ok = await waitForBuffered(targetMs, 15000, signal)
    if (signal?.aborted)
      throw new DOMException('Seek superseded', 'AbortError')
    log(`[seek] 等待目标 ${formatTime(targetMs)} 缓冲：${ok ? '成功' : '超时'}`)
    if (!ok)
      throw new Error(`定位 ${formatTime(targetMs)} 超时`)
    if (videoRef.value)
      videoRef.value.currentTime = targetMs / 1000
  }

  function updateBufferedProgress() {
    if (!sbRef || durationMs.value == null || durationMs.value <= 0) {
      bufferedProgress.value = 0
      return
    }
    const b = sbRef.buffered
    if (b.length === 0) {
      bufferedProgress.value = 0
      return
    }
    const end = b.end(b.length - 1)
    bufferedProgress.value = Math.min(1, end * 1000 / durationMs.value)
  }

  async function openPlayer(format: string) {
    lifetime.signal.throwIfAborted()
    codec.value = format
    phase.value = 'buffering'
    log(`视频编码 ${format}`)
    if (!config)
      throw new Error('该游戏暂不支持视频播放')
    decoder = await getUsmStreamDecoder(props.keyHex, format, config.profile, lifetime.signal, props.md5)
    if (format === 'vp9')
      await openMediaSource('video/webm; codecs="vp9"')
  }

  async function openMediaSource(mime: string) {
    const video = videoRef.value!
    if (!globalThis.MediaSource?.isTypeSupported(mime))
      throw new Error(`当前浏览器不支持 ${codec.value === 'vp9' ? 'VP9' : 'H.264'} 流式播放`)
    const ms = new MediaSource()
    mediaSource = ms
    objectUrl = URL.createObjectURL(ms)
    const { signal } = lifetime
    await new Promise<void>((resolve, reject) => {
      ms.addEventListener('sourceopen', () => resolve(), { once: true, signal })
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      video.addEventListener('error', () => reject(new Error('视频初始化失败')), { once: true, signal })
      video.src = objectUrl!
    })
    signal.throwIfAborted()
    sbRef = ms.addSourceBuffer(mime)
    sbQueueRef = makeSourceBufferQueue(sbRef, video, log, signal)
    const pause = () => {
      isPlaying.value = false
      audio.pause()
    }
    video.addEventListener('playing', () => {
      phase.value = 'playing'
      isPlaying.value = true
      audio.play()
    }, { signal })
    video.addEventListener('pause', pause, { signal })
    video.addEventListener('ended', pause, { signal })
    video.addEventListener('waiting', () => audio.pause(), { signal })
    video.addEventListener('seeking', () => {
      audio.pause()
      onStreamSeeking()
    }, { signal })
    video.addEventListener('timeupdate', () => {
      if (!isDraggingSeek.value)
        currentTimeMs.value = video.currentTime * 1000
      updateBufferedProgress()
    }, { signal })
    for (const event of ['play', 'playing', 'pause', 'waiting', 'stalled', 'canplay', 'ended', 'seeked'])
      video.addEventListener(event, () => log(`[video] ${event} @ ${video.currentTime.toFixed(3)}s`), { signal })
    video.addEventListener('error', () => fail(new Error(video.error?.message || '视频解码失败')), { signal })
  }

  function formatRanges(tr: TimeRanges | null | undefined): string {
    if (!tr || tr.length === 0)
      return '（空）'
    const parts: string[] = []
    for (let i = 0; i < tr.length; i++)
      parts.push(`[${tr.start(i).toFixed(2)}, ${tr.end(i).toFixed(2)}]`)
    return parts.join(' ')
  }

  function collectDebugInfo(): string {
    const v = videoRef.value
    const sb = sbRef
    const stats = sbQueueRef?.getStats()
    const now = new Date()
    const L: string[] = []
    const kv = (k: string, val: unknown) => L.push(`${k}: ${val}`)

    L.push('===== USM 播放器调试信息 =====')
    L.push(`时间: ${now.toLocaleTimeString()}.${String(now.getMilliseconds()).padStart(3, '0')}`)
    L.push('')

    L.push('--- 基本信息 ---')
    kv('文件名', props.filename)
    kv('游戏', props.source.gameId)
    kv('文件路径', props.source.filePath)
    kv('源类型', props.source.kind)
    kv('Chunk 版本', props.source.chunkVersion ?? '-')
    kv('Zip 版本', props.source.zipVersion ?? '-')
    kv('直链', props.source.directDownloadUrl ?? '-')
    L.push('')

    L.push('--- 播放状态 ---')
    kv('视频编码', codec.value)
    kv('phase', phase.value)
    kv('当前时间', formatTime(currentTimeMs.value))
    kv('总时长', durationMs.value != null ? formatTime(durationMs.value) : '-')
    kv('缓冲进度', `${(bufferedProgress.value * 100).toFixed(1)}%`)
    kv('加载进度', `${progress.value}%（${progressLabel.value}）`)
    kv('isPlaying', isPlaying.value)
    kv('isDraggingSeek', isDraggingSeek.value)
    kv('manualSeeking', manualSeeking)
    kv('queuedSeek', queuedSeekMs != null ? formatTime(queuedSeekMs) : '-')
    kv('错误信息', errorMsg.value || '-')
    L.push('')

    if (canvasMode.value) {
      L.push('--- Canvas ---')
      kv('尺寸', `${canvasRef.value?.width} × ${canvasRef.value?.height}`)
      kv('帧率', fps)
    }
    else {
      L.push('--- 视频元素 ---')
      kv('readyState', v?.readyState)
      kv('networkState', v?.networkState)
      kv('paused', v?.paused)
      kv('ended', v?.ended)
      kv('video.buffered', formatRanges(v?.buffered))
      kv('video.seekable', formatRanges(v?.seekable))
      kv('video.error', v?.error ? `${v.error.code} ${v.error.message}` : '-')
      L.push('')

      L.push('--- SourceBuffer ---')
      kv('updating', sb?.updating)
      kv('buffered', formatRanges(sb?.buffered))
      kv('mode', sb?.mode)
      kv('队列长度', stats?.queueLength ?? '-')
      kv('队列字节', stats != null ? formatBytes(stats.queuedBytes) : '-')
      kv('activeOp', stats?.activeOp ?? '-')
      kv('retry 等待', stats?.retry ?? '-')
      kv('Quota 重试', stats?.quotaRetryCount ?? '-')
      kv('队列错误', stats?.fatalError ?? '-')
      L.push('')
    }
    L.push('--- 流式 / 解码器 ---')
    kv('streamToken', streamToken)
    kv('decoder', decoder ? 'active' : 'null')
    kv('已接收字节', formatBytes(loadedBytes))
    kv('已接收段数', loadedChunksCount)
    kv('init_segment 次数', initSegCount)
    kv(canvasMode.value ? '已接收帧数' : 'cluster 总数', clusterCount)
    kv('音频块总数', audioChunkCount)
    kv('关键帧索引', keyframes.length)
    kv('ivfHeader', ivfHeader ? `${ivfHeader.byteLength} B` : '-')
    kv('seek 次数', seekCount)
    kv('最近 seek', lastSeekInfo || '-')
    L.push('')

    L.push('--- 音频 ---')
    audio.debug(kv, formatTime)
    L.push('')

    return L.join('\n')
  }

  function refreshDebugInfo() {
    debugText.value = collectDebugInfo()
  }

  function dispose() {
    if (lifetime.signal.aborted)
      return
    lifetime.abort()
    scanController?.abort()
    streamController?.abort()
    mpeg.stop()
    audio.close()
    if (debugTimer)
      clearInterval(debugTimer)
    videoRef.value?.pause()
    if (objectUrl)
      URL.revokeObjectURL(objectUrl)
  }

  onMounted(() => {
    try {
      audio.init()
      refreshDebugInfo()
      debugTimer = setInterval(refreshDebugInfo, 500)
      void runStream(0)
    }
    catch (error) {
      fail(error)
    }
  })
  onUnmounted(dispose)

  return {
    ...controls,
    audioChannelList: audio.audioChannelList,
    audioStatusText: audio.audioStatusText,
    audioVolume: audio.audioVolume,
    currentChannel: audio.currentChannel,
    getChannelLabel: audio.getChannelLabel,
    onAudioChannelChange: audio.onAudioChannelChange,
    canvasMode,
    phase,
    errorMsg,
    progress,
    progressLabel,
    showHelp,
    currentTimeMs,
    durationMs,
    bufferedProgress,
    isPlaying,
    isScanning,
    scanProgressText,
    togglePlay,
    formatTime,
    ...debug,
  }
}

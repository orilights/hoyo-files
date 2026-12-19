import type { Ref } from 'vue'

export function usePlayerControls(
  playerShellRef: Ref<HTMLElement | null>,
  phase: Ref<string>,
  durationMs: Ref<number | null>,
  currentTimeMs: Ref<number>,
  isPlaying: Ref<boolean>,
  audioVolume: Ref<number>,
  togglePlay: () => void,
  performSeek: (time: number) => Promise<void>,
) {
  const isDraggingSeek = ref(false)
  const seekPreviewMs = ref(0)
  const showControls = ref(true)
  const CONTROLS_HIDE_DELAY_MS = 2800
  let controlsHideTimer: ReturnType<typeof setTimeout> | null = null
  const playProgressPercent = computed(() => {
    if (durationMs.value == null || durationMs.value <= 0)
      return 0
    const base = isDraggingSeek.value ? seekPreviewMs.value : currentTimeMs.value
    return Math.min(100, base / durationMs.value * 100)
  })

  function clearControlsHideTimer() {
    if (controlsHideTimer != null) {
      clearTimeout(controlsHideTimer)
      controlsHideTimer = null
    }
  }

  function scheduleControlsHide() {
    clearControlsHideTimer()
    if (!isPlaying.value || phase.value !== 'playing' || isDraggingSeek.value)
      return
    controlsHideTimer = setTimeout(() => {
      if (isPlaying.value && phase.value === 'playing' && !isDraggingSeek.value)
        showControls.value = false
      controlsHideTimer = null
    }, CONTROLS_HIDE_DELAY_MS)
  }

  function showControlsTemporarily() {
    showControls.value = true
    scheduleControlsHide()
  }

  function onPlayerActivity() {
    showControlsTemporarily()
  }

  watch([isPlaying, phase, isDraggingSeek], () => {
    if (!isPlaying.value || phase.value !== 'playing' || isDraggingSeek.value) {
      clearControlsHideTimer()
      showControls.value = true
      return
    }
    scheduleControlsHide()
  })

  function toggleFullscreen() {
    const shell = playerShellRef.value
    if (!shell)
      return
    if (document.fullscreenElement)
      void document.exitFullscreen()
    else
      void shell.requestFullscreen()
  }

  function onPlayerKeydown(event: KeyboardEvent) {
    showControlsTemporarily()
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
      return
    if (event.key === ' ' || event.key.toLowerCase() === 'k') {
      event.preventDefault()
      togglePlay()
    }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const delta = event.key === 'ArrowLeft' ? -5000 : 5000
      void performSeek(currentTimeMs.value + delta)
    }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const delta = event.key === 'ArrowUp' ? 0.05 : -0.05
      audioVolume.value = Math.max(0, Math.min(1, audioVolume.value + delta))
    }
    else if (event.key.toLowerCase() === 'f') {
      event.preventDefault()
      toggleFullscreen()
    }
  }

  function seekFromEvent(e: PointerEvent): number | null {
    const el = e.currentTarget as HTMLElement
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || durationMs.value == null || durationMs.value <= 0)
      return null
    const ratio = (e.clientX - rect.left) / rect.width
    return Math.max(0, Math.min(durationMs.value, ratio * durationMs.value))
  }

  function onSeekPointerDown(e: PointerEvent) {
    showControls.value = true
    clearControlsHideTimer()
    const ms = seekFromEvent(e)
    if (ms == null)
      return
    isDraggingSeek.value = true
    seekPreviewMs.value = ms
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  function onSeekPointerMove(e: PointerEvent) {
    if (!isDraggingSeek.value)
      return
    showControls.value = true
    const ms = seekFromEvent(e)
    if (ms != null)
      seekPreviewMs.value = ms
  }

  function onSeekPointerUp(e: PointerEvent) {
    if (!isDraggingSeek.value)
      return
    const ms = seekFromEvent(e)
    isDraggingSeek.value = false
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
    if (ms != null)
      void performSeek(ms)
    scheduleControlsHide()
  }

  onUnmounted(clearControlsHideTimer)
  return {
    showControls,
    isDraggingSeek,
    seekPreviewMs,
    playProgressPercent,
    showControlsTemporarily,
    toggleFullscreen,
    onPlayerActivity,
    onPlayerKeydown,
    onSeekPointerDown,
    onSeekPointerMove,
    onSeekPointerUp,
  }
}

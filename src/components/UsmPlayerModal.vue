<script setup lang="ts">
import type { PlayerProps } from '@/composables/player/useUsmPlayer'
import { useUsmPlayer } from '@/composables/player/useUsmPlayer'

const props = defineProps<PlayerProps>()
const emit = defineEmits<{ close: [] }>()
const videoRef = useTemplateRef<HTMLVideoElement>('videoRef')
const playerShellRef = useTemplateRef<HTMLElement>('playerShellRef')
const canvasRef = useTemplateRef<HTMLCanvasElement>('canvasRef')
const {
  canvasMode,
  phase,
  errorMsg,
  progress,
  progressLabel,
  showHelp,
  audioChannelList,
  currentChannel,
  audioStatusText,
  audioVolume,
  getChannelLabel,
  onAudioChannelChange,
  currentTimeMs,
  durationMs,
  bufferedProgress,
  isPlaying,
  isScanning,
  scanProgressText,
  togglePlay,
  formatTime,
  showDebug,
  debugTab,
  debugText,
  copyState,
  logEntries,
  logText,
  copyDebug,
  showControls,
  isDraggingSeek,
  seekPreviewMs,
  playProgressPercent,
  toggleFullscreen,
  onPlayerActivity,
  onPlayerKeydown,
  onSeekPointerDown,
  onSeekPointerMove,
  onSeekPointerUp,
} = useUsmPlayer(props, videoRef, playerShellRef, canvasRef)

function handleClose() {
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div class="absolute inset-0 bg-black/70" @click="handleClose" />
      <div class="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-y-auto rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-900">
        <div class="flex items-center gap-2 border-b border-gray-200 px-5 py-3 dark:border-gray-700">
          <LucideFileVideo class="h-4 w-4 shrink-0 text-blue-500" />
          <span class="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{{ filename }}</span>
          <button
            class="shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
            @click="handleClose"
          >
            <LucideX class="h-4 w-4" />
          </button>
        </div>

        <div class="p-4">
          <div
            v-if="phase === 'error'"
            class="flex flex-col items-center gap-2 py-12 text-red-500"
          >
            <LucideAlertCircle class="h-8 w-8 shrink-0" />
            <p class="max-h-48 w-full max-w-full overflow-y-auto whitespace-pre-wrap break-all px-2 text-center text-sm">
              {{ errorMsg }}
            </p>
            <button
              class="mt-2 text-xs text-blue-500 hover:text-blue-600"
              @click="showHelp = true"
            >
              出现 Failed to fetch？点击查看帮助
            </button>
          </div>

          <template v-else>
            <div
              ref="playerShellRef"
              class="player-shell relative overflow-hidden rounded-lg bg-black outline-none"
              :class="!showControls && isPlaying ? 'cursor-none' : ''"
              tabindex="0"
              @keydown="onPlayerKeydown"
              @pointerdown="onPlayerActivity"
              @pointermove="onPlayerActivity"
            >
              <canvas
                v-show="canvasMode"
                ref="canvasRef"
                class="block max-h-[60vh] w-full object-contain"
                @click="togglePlay"
                @dblclick="toggleFullscreen"
              />
              <video
                v-show="!canvasMode"
                ref="videoRef"
                muted
                playsinline
                autoplay
                class="block max-h-[60vh] w-full object-contain"
                @click="togglePlay"
                @dblclick="toggleFullscreen"
              />
              <div
                v-if="phase === 'init' || (phase === 'buffering' && progress === 0) || isScanning"
                class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60"
              >
                <LucideLoader2 class="h-8 w-8 animate-spin text-white" />
                <span v-if="isScanning" class="px-4 text-center text-xs tabular-nums text-white">
                  {{ scanProgressText }}
                </span>
              </div>

              <!-- 自绘控制栏 -->
              <div
                class="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-3 pb-2.5 pt-8 transition-opacity duration-200"
                :class="showControls ? 'opacity-100' : 'pointer-events-none opacity-0'"
              >
                <button
                  class="shrink-0 rounded-full p-1 text-white transition-colors hover:bg-white/20"
                  @click.stop="togglePlay"
                >
                  <LucidePause v-if="isPlaying" class="h-5 w-5" />
                  <LucidePlay v-else class="h-5 w-5" />
                </button>
                <span class="shrink-0 text-xs tabular-nums text-white">
                  {{ formatTime(isDraggingSeek ? seekPreviewMs : currentTimeMs) }}
                </span>
                <div
                  class="group relative h-1.5 flex-1 cursor-pointer touch-none"
                  @pointerdown.stop="onSeekPointerDown"
                  @pointermove="onSeekPointerMove"
                  @pointerup="onSeekPointerUp"
                  @pointercancel="isDraggingSeek = false"
                >
                  <div class="absolute inset-0 rounded-full bg-white/20" />
                  <div
                    class="absolute inset-y-0 left-0 rounded-full bg-white/40"
                    :style="{ width: `${Math.round(bufferedProgress * 100)}%` }"
                  />
                  <div
                    class="absolute inset-y-0 left-0 rounded-full bg-blue-500"
                    :style="{ width: `${playProgressPercent}%` }"
                  />
                  <div
                    class="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
                    :style="{ left: `${playProgressPercent}%` }"
                  />
                </div>
                <span class="shrink-0 text-xs tabular-nums text-white">{{ formatTime(durationMs ?? 0) }}</span>
                <select
                  v-if="audioChannelList.length > 0"
                  :value="currentChannel"
                  aria-label="音频通道"
                  class="max-w-24 shrink-0 rounded bg-black/40 px-1.5 py-1 text-xs text-white outline-none ring-1 ring-white/20 hover:bg-black/60"
                  @click.stop
                  @change="onAudioChannelChange"
                >
                  <option v-for="ch in audioChannelList" :key="ch" :value="ch" class="bg-gray-900">
                    {{ getChannelLabel(ch) }}
                  </option>
                </select>
                <div v-if="audioChannelList.length > 0" class="hidden shrink-0 items-center gap-1.5 sm:flex" @click.stop>
                  <LucideVolume2 class="h-4 w-4 text-white" />
                  <input
                    v-model.number="audioVolume"
                    aria-label="音量"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    class="h-1 w-20 cursor-pointer accent-blue-500"
                  >
                </div>
                <button
                  class="shrink-0 rounded-full p-1 text-white transition-colors hover:bg-white/20"
                  @click.stop="toggleFullscreen"
                >
                  <LucideMaximize class="h-5 w-5" />
                </button>
              </div>
            </div>

            <div class="mt-3 space-y-1.5">
              <div class="flex items-center justify-between text-xs text-gray-400 dark:text-gray-500">
                <span>{{ progressLabel || '正在初始化...' }}</span>
                <span v-if="durationMs != null" class="tabular-nums">总时长 {{ formatTime(durationMs) }}</span>
                <span v-else class="tabular-nums">{{ progress }}%</span>
              </div>
              <div v-if="audioStatusText" class="text-xs text-gray-400 dark:text-gray-500">
                {{ audioStatusText }}
              </div>
              <div class="text-xs text-gray-400 dark:text-gray-500">
                未缓冲区域拖动进度条时，将从最近的关键帧重新加载并继续播放
              </div>

              <!-- 调试信息面板 -->
              <div class="border-t border-gray-100 pt-1.5 dark:border-gray-700">
                <button
                  class="flex items-center gap-1 text-xs text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                  @click="showDebug = !showDebug"
                >
                  <LucideBug class="h-3.5 w-3.5" />
                  调试信息
                  <LucideChevronDown
                    class="h-3.5 w-3.5 transition-transform"
                    :class="showDebug ? 'rotate-180' : ''"
                  />
                </button>
                <div v-if="showDebug" class="mt-1.5 space-y-1.5">
                  <div class="flex items-center gap-1 rounded bg-gray-100 p-0.5 dark:bg-gray-700">
                    <button
                      class="flex-1 rounded px-2 py-0.5 text-xs font-medium transition-colors"
                      :class="debugTab === 'status'
                        ? 'bg-white text-gray-800 shadow dark:bg-gray-800 dark:text-gray-100'
                        : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'"
                      @click="debugTab = 'status'"
                    >
                      播放器状态
                    </button>
                    <button
                      class="flex-1 rounded px-2 py-0.5 text-xs font-medium transition-colors"
                      :class="debugTab === 'log'
                        ? 'bg-white text-gray-800 shadow dark:bg-gray-800 dark:text-gray-100'
                        : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'"
                      @click="debugTab = 'log'"
                    >
                      日志记录
                    </button>
                  </div>
                  <div class="flex items-center gap-2">
                    <button
                      class="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                      @click="copyDebug"
                    >
                      一键复制
                    </button>
                    <span v-if="copyState === 'ok'" class="text-xs text-green-500">已复制到剪贴板</span>
                    <span v-else-if="copyState === 'fail'" class="text-xs text-red-500">复制失败</span>
                    <span class="ml-auto text-xs text-gray-400 dark:text-gray-500">
                      {{ debugTab === 'status' ? '每 0.5s 自动刷新' : `${logEntries.length} 条` }}
                    </span>
                  </div>
                  <pre v-if="debugTab === 'status'" class="max-h-64 overflow-auto rounded bg-gray-50 p-2 text-[11px] leading-relaxed text-gray-600 dark:bg-gray-800 dark:text-gray-300">{{ debugText }}</pre>
                  <pre v-else class="max-h-64 overflow-auto rounded bg-gray-50 p-2 text-[11px] leading-relaxed text-gray-600 dark:bg-gray-800 dark:text-gray-300">{{ logText }}</pre>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>

  <HelpModal v-if="showHelp" @close="showHelp = false" />
</template>

<style scoped>
.player-shell:fullscreen {
  width: 100vw;
  height: 100vh;
  border-radius: 0;
}

.player-shell:fullscreen video,
.player-shell:fullscreen canvas {
  width: 100%;
  height: 100%;
  max-height: none;
}
</style>

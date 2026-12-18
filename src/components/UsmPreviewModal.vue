<script setup lang="ts">
import type { UsmKey } from '@/types'
import type { UsmStreamSource } from '@/utils/usmRange'
import { USM_AUDIO_LANGS } from '@/constants/core'
import { useSettings } from '@/store/settings'
import { formatBytes } from '@/utils/file'
import { decodeUsmToMkv } from '@/utils/usm'
import { readUsmParts } from '@/utils/usmRange'

const props = defineProps<{
  filename: string
  usmKey: UsmKey
  source: UsmStreamSource
}>()
const emit = defineEmits<{ close: [] }>()
const settings = useSettings()
const controller = new AbortController()
const url = ref('')
const status = ref('正在读取 USM…')
const error = ref('')

onMounted(async () => {
  try {
    const { signal } = controller
    const parts = await readUsmParts(props.source, signal, (received) => {
      status.value = `已下载 ${formatBytes(received)}`
    })
    status.value = '正在准备播放…'
    const video = await decodeUsmToMkv(parts, signal, {
      gameId: props.source.gameId,
      key: props.usmKey,
      chIndex: USM_AUDIO_LANGS.indexOf(settings.usmDefaultAudioLang),
      audioCodec: 'flac',
      preview: true,
    })
    signal.throwIfAborted()
    url.value = URL.createObjectURL(video)
  }
  catch (e) {
    error.value = (e instanceof Error ? e.message : String(e)) || '视频转换失败'
  }
})

onUnmounted(() => {
  controller.abort()
  if (url.value)
    URL.revokeObjectURL(url.value)
})
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" @click.self="emit('close')">
      <div role="dialog" aria-modal="true" :aria-label="filename" class="w-full max-w-4xl overflow-hidden rounded-xl bg-white shadow-xl dark:bg-gray-900">
        <div class="flex items-center gap-3 px-4 py-3 text-sm text-gray-800 dark:text-gray-100">
          <span class="flex-1 truncate">{{ filename }}</span>
          <button aria-label="关闭" @click="emit('close')">
            <LucideX class="h-5 w-5" />
          </button>
        </div>
        <video
          v-if="url"
          :src="url"
          :volume="settings.usmPlayerVolume"
          autoplay
          controlslist="nodownload"
          controls
          playsinline
          class="max-h-[75vh] w-full bg-black"
          @error="error = '浏览器无法播放该视频，可导出 MKV 后使用本地播放器打开'"
        />
        <p v-if="error || !url" role="status" class="p-6 text-center text-sm" :class="error ? 'text-red-500' : 'text-gray-500'">
          {{ error || status }}
        </p>
      </div>
    </div>
  </Teleport>
</template>

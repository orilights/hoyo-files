import type { AppPage } from '@/types'
import { Monitor, Moon, Sun } from '@lucide/vue'
import { GameList } from '@/constants/games'

export { GameList, USM_AUDIO_LANGS } from '@/constants/games'

export const PageList: AppPage[] = [
  { id: 'home', name: '主页', component: () => import('@/views/pages/Home.vue') },
  { id: 'files', name: '文件列表', component: () => import('@/views/pages/Files.vue') },
  { id: 'version-compare', name: '版本对比', component: () => import('@/views/pages/VersionCompare.vue') },
  { id: 'usm-history', name: 'USM文件历史', component: () => import('@/views/pages/UsmHistory.vue') },
  { id: 'stats', name: '数据统计', component: () => import('@/views/pages/Stats.vue') },
]

export const ThemeOptions = [
  { value: 'device' as const, label: '设备', icon: Monitor },
  { value: 'light' as const, label: '亮色', icon: Sun },
  { value: 'dark' as const, label: '暗色', icon: Moon },
]

export const PAGE_COMPONENT_MAP = Object.fromEntries(PageList.map(page => [page.id, page.component]))

export const DEFAULT_GAME_ID = GameList[0].id
export const DEFAULT_PAGE_ID = PageList[0].id

export const AUDIO_LANG_FILES: Record<string, string> = {
  'zh-cn': 'Audio_Chinese_pkg_version',
  'en-us': 'Audio_English(US)_pkg_version',
  'ja-jp': 'Audio_Japanese_pkg_version',
  'ko-kr': 'Audio_Korean_pkg_version',
}

export const AUDIO_LANG_LABELS: Record<string, string> = {
  'zh-cn': '汉语',
  'en-us': '英语',
  'ja-jp': '日语',
  'ko-kr': '韩语',
}

export const API_BASE = import.meta.env.VITE_API_BASE || '.'

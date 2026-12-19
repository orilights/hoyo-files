import type { GameConfig } from '@/types'

export const USM_AUDIO_LANGS = ['zh-cn', 'en-us', 'ja-jp', 'ko-kr']

export const GameList: GameConfig[] = [
  {
    id: 'hk4e',
    name: '原神',
    pages: ['home', 'files', 'version-compare', 'usm-history'],
    domains: ['autopatchcn.yuanshen.com'],
    audioLangs: USM_AUDIO_LANGS,
    chunkOnlyFrom: '5.6.0',
    usm: { keyBy: 'filename', profile: 'ivf', descriptions: true },
  },
  {
    id: 'hkrpg',
    name: '崩坏：星穹铁道',
    pages: ['home', 'files', 'version-compare', 'usm-history'],
    domains: ['autopatchcn.bhsr.com'],
    chunkOnlyFrom: '4.5.0',
    usm: { keyBy: 'md5', profile: 'multi', seekPrerollMs: 150 },
  },
  {
    id: 'nap',
    name: '绝区零',
    pages: ['home', 'files', 'version-compare', 'usm-history'],
    domains: ['autopatchcn.juequling.com'],
    audioLangs: ['zh-cn', 'en-us', 'ja-jp', 'ko-kr'],
  },
  {
    id: 'bh3',
    chunkOnlyFrom: '8.5.0',
    name: '崩坏3',
    pages: ['home', 'files', 'version-compare'],
    domains: ['autopatchcn.bh3.com'],
  },
  {
    id: 'hyg',
    name: '星布谷地',
    pages: ['home', 'files', 'version-compare'],
    domains: ['autopatchcn.hygxbgd.com'],
    audioLangs: ['zh-cn', 'en-us', 'ja-jp', 'ko-kr'],
  },
]

export const resourceHosts = new Set(GameList.flatMap(game => game.domains))

export function getUsmConfig(gameId: string) {
  return GameList.find(game => game.id === gameId)?.usm
}

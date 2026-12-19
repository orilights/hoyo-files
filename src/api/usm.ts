import type { FileRecord } from '@/types'
import { useQuery } from '@tanstack/vue-query'
import { API_BASE } from '@/constants/core'
import { getUsmConfig } from '@/constants/games'

export function useUsmDescriptions(gameId: ComputedRef<string>) {
  return useQuery({
    queryKey: computed(() => ['usm-descriptions', gameId.value]),
    enabled: computed(() => getUsmConfig(gameId.value)?.descriptions ?? false),
    queryFn: async ({ signal }) => {
      const res = await fetch(`${API_BASE}/usm/${gameId.value}_desc.json`, { signal })
      if (res.status === 404)
        return {} as Record<string, string>
      if (!res.ok)
        throw new Error(`Failed to fetch USM descriptions: ${res.status}`)
      const data: unknown = await res.json()
      if (!data || typeof data !== 'object' || Array.isArray(data))
        return {} as Record<string, string>
      return Object.fromEntries(Object.entries(data).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  })
}

export function useUsmHistory(gameId: ComputedRef<string>) {
  return useQuery({
    queryKey: computed(() => ['usm-history', gameId.value]),
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/usm/${gameId.value}_history.json`)
      if (!res.ok)
        throw new Error(`Failed to fetch history: ${res.status}`)
      return res.json() as Promise<Record<string, FileRecord>>
    },
    staleTime: 5 * 60 * 1000,
  })
}

export function useUsmKeys(gameId: ComputedRef<string>) {
  return useQuery({
    queryKey: computed(() => ['usm-keys', gameId.value]),
    enabled: computed(() => !!getUsmConfig(gameId.value)),
    queryFn: async ({ signal, queryKey }) => {
      const file = `${queryKey[1]}_keys.json`
      const res = await fetch(`${API_BASE}/usm/${file}`, { signal })
      if (!res.ok)
        throw new Error(`视频数据加载失败（HTTP ${res.status}）`)
      const keys: Record<string, unknown> = await res.json()
      return Object.fromEntries(Object.entries(keys).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })
}

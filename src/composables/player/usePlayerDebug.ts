export function usePlayerDebug() {
  const showDebug = ref(false)
  const debugTab = ref<'status' | 'log'>('status')
  const debugText = ref('')
  const copyState = ref<'idle' | 'ok' | 'fail'>('idle')
  const MAX_LOG_ENTRIES = 500
  const logEntries = ref<Array<{ time: string, msg: string }>>([])
  const logText = computed(() => {
    if (logEntries.value.length === 0)
      return '（暂无日志）'
    return logEntries.value.map(e => `[${e.time}] ${e.msg}`).join('\n')
  })

  function log(msg: string) {
    const now = new Date()
    const time = `${now.toLocaleTimeString()}.${String(now.getMilliseconds()).padStart(3, '0')}`
    logEntries.value.push({ time, msg })
    if (logEntries.value.length > MAX_LOG_ENTRIES)
      logEntries.value.splice(0, logEntries.value.length - MAX_LOG_ENTRIES)
  }

  async function copyDebug() {
    const text = debugTab.value === 'log' ? logText.value : debugText.value
    let ok = false
    try {
      await navigator.clipboard.writeText(text)
      ok = true
    }
    catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        document.body.removeChild(ta)
      }
      catch {
        ok = false
      }
    }
    copyState.value = ok ? 'ok' : 'fail'
    setTimeout(() => {
      copyState.value = 'idle'
    }, 1500)
  }

  return { showDebug, debugTab, debugText, copyState, logEntries, logText, copyDebug, log }
}

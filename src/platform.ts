import { useEffect, useState } from 'react'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let pending: InstallPrompt | undefined
let installed =
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: fullscreen)').matches ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone
const changed = () => window.dispatchEvent(new Event('installstate'))
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  pending = event as InstallPrompt
  changed()
})
window.addEventListener('appinstalled', () => {
  pending = undefined
  installed = true
  changed()
})
export function useInstall() {
  const [status, update] = useState({ installed, prompt: !!pending })
  useEffect(() => {
    const refresh = () => update({ installed, prompt: !!pending })
    window.addEventListener('installstate', refresh)
    refresh()
    return () => window.removeEventListener('installstate', refresh)
  }, [])
  return {
    ...status,
    async request() {
      if (!pending) return false
      const event = pending
      pending = undefined
      changed()
      try {
        await event.prompt()
        const result = await event.userChoice
        return result.outcome === 'accepted' || result.outcome === 'dismissed'
      } catch {
        return false
      }
    },
  }
}
export const gameURL = () => new URL('./', location.href).href
export async function sendLink(url: string, room = false) {
  const title = 'Strada GT'
  if (navigator.share) {
    try {
      await navigator.share({
        title,
        url,
        text: room ? 'Join my Strada GT race.' : 'Race with me in Strada GT.',
      })
      return ''
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return ''
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return room ? 'Invite link copied' : 'Game link copied'
  } catch {
    return url
  }
}
export function useFullscreen() {
  const [full, update] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const listen = () => update(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', listen)
    return () => document.removeEventListener('fullscreenchange', listen)
  }, [])
  return {
    full,
    supported: document.fullscreenEnabled,
    toggle: async () => {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    },
  }
}
export function useUpdate() {
  const [worker, setWorker] = useState<ServiceWorker>()
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    let applying = false
    const lifetime = new AbortController()
    const { signal } = lifetime
    const changed = () => {
      if (applying) location.reload()
    }
    sw.addEventListener('controllerchange', changed, { signal })
    const check = async () => {
      const reg = await sw.register('./sw.js', { scope: './', updateViaCache: 'none' })
      if (signal.aborted) return
      if (reg.waiting && sw.controller) setWorker(reg.waiting)
      const found = () => {
        const candidate = reg.installing
        candidate?.addEventListener(
          'statechange',
          () => {
            if (candidate.state === 'installed' && sw.controller) setWorker(candidate)
            if (candidate.state === 'redundant') setWorker((prev) => (prev === candidate ? undefined : prev))
          },
          { signal },
        )
      }
      reg.addEventListener('updatefound', found, { signal })
      if (reg.installing) found()
      const refresh = () => {
        if (!document.hidden) void reg.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', refresh, { signal })
    }
    const apply = () => {
      applying = true
    }
    window.addEventListener('apply-version', apply, { signal })
    void check().catch(() => {})
    return () => lifetime.abort()
  }, [])
  if (!worker) return undefined
  return async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    const w = reg?.waiting
    setWorker(undefined)
    if (!w) {
      location.reload()
      return
    }
    window.dispatchEvent(new Event('apply-version'))
    try {
      w.postMessage({ type: 'activate' })
    } catch {
      location.reload()
    }
  }
}

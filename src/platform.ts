import { useEffect, useState } from 'react'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
type RelatedApp = { platform: string; url?: string; id?: string }
let pending: InstallPrompt | undefined
// The manifest's fullscreen launch mode is independent of the element
// Fullscreen API. A normal tab can also have this PWA installed elsewhere.
const launchedFullscreen = matchMedia('(display-mode: fullscreen)').matches && !document.fullscreenElement
const launchedAsApp =
  launchedFullscreen ||
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: minimal-ui)').matches ||
  !!(navigator as Navigator & { standalone?: boolean }).standalone
let installed = launchedAsApp
const changed = () => window.dispatchEvent(new Event('installstate'))
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  if (launchedAsApp) return
  installed = false
  pending = event as InstallPrompt
  changed()
})
window.addEventListener('appinstalled', () => {
  pending = undefined
  installed = true
  changed()
})
export function useInstall() {
  const [present, update] = useState(installed)
  useEffect(() => {
    let active = true
    const refresh = () => update(installed)
    window.addEventListener('installstate', refresh)
    refresh()
    // A tab can be opened from an invite even after the game has been installed.
    // An install of another game on the same Pages origin must not hide our button.
    const check = async () => {
      const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<RelatedApp[]> }
      if (installed || document.hidden || !nav.getInstalledRelatedApps) return
      const apps = await nav.getInstalledRelatedApps()
      if (!active || installed) return
      const manifest = new URL('manifest.webmanifest', gameURL()).href
      const found = apps.some((app) => {
        if (app.platform !== 'webapp' || !(app.url || app.id)) return false
        try {
          // Some platforms only return the app ID. Check every field supplied.
          return (
            (!app.url || new URL(app.url, manifest).href === manifest) &&
            (!app.id || new URL(app.id, location.origin).href === gameURL())
          )
        } catch {
          return false
        }
      })
      update(found)
    }
    const recheck = () => void check().catch(() => {})
    recheck()
    window.addEventListener('focus', recheck)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      active = false
      window.removeEventListener('installstate', refresh)
      window.removeEventListener('focus', recheck)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [])
  return {
    installed: present,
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
let triedFullscreen = launchedFullscreen
const enterFullscreen = () => document.documentElement.requestFullscreen({ navigationUI: 'hide' })

// A platform that falls back to standalone may require a real gesture.
// Try once when starting or joining, and respect a manual exit thereafter.
export function expandInstalledRace() {
  if (!launchedAsApp || triedFullscreen || !document.fullscreenEnabled || document.fullscreenElement) return
  triedFullscreen = true
  void enterFullscreen().catch(() => {})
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
    supported: !launchedFullscreen && document.fullscreenEnabled,
    toggle: async () => {
      triedFullscreen = true
      if (document.fullscreenElement) await document.exitFullscreen()
      else await enterFullscreen()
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

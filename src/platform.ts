import { useEffect, useState, useSyncExternalStore } from 'react'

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
const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<RelatedApp[]> }
export const gameURL = () => new URL('./', location.href).href

// Share one installation result between the lobby and Settings. A delayed
// result from a tab must not undo a newer install or prompt event.
let present: boolean | undefined = installed || !nav.getInstalledRelatedApps ? installed : undefined
let revision = 0
function publishInstall(value: boolean) {
  present = value
  window.dispatchEvent(new Event('installstate'))
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  if (launchedAsApp) return
  revision++
  installed = false
  pending = event as InstallPrompt
  publishInstall(false)
})
window.addEventListener('appinstalled', () => {
  revision++
  pending = undefined
  installed = true
  publishInstall(true)
})
// Other games can be installed on the same Pages origin. Check all provided
// identifiers, including browsers that only return an app ID.
function matchesGame(app: RelatedApp) {
  if (app.platform !== 'webapp' || !(app.url || app.id)) return false
  const manifest = new URL('manifest.webmanifest', gameURL()).href
  try {
    return (
      (!app.url || new URL(app.url, manifest).href === manifest) &&
      (!app.id || new URL(app.id, location.origin).href === gameURL())
    )
  } catch {
    return false
  }
}
async function checkInstallation() {
  if (installed || document.hidden || !nav.getInstalledRelatedApps) return
  const current = ++revision
  try {
    const apps = await nav.getInstalledRelatedApps()
    if (current === revision) publishInstall(apps.some(matchesGame))
  } catch {
    if (current === revision && present === undefined) publishInstall(false)
  }
}

// Check alongside the embedded fonts. Limit the time spent waiting on a
// cold manifest fetch, then leave the button's space reserved until it settles.
export function prepareInstall() {
  if (present !== undefined) return
  setTimeout(() => {
    if (present === undefined) publishInstall(false)
  }, 800)
  return Promise.race([checkInstallation(), new Promise<void>((ready) => setTimeout(ready, 80))])
}

function onInstallChange(listener: () => void) {
  window.addEventListener('installstate', listener)
  return () => window.removeEventListener('installstate', listener)
}
window.addEventListener('focus', checkInstallation)
document.addEventListener('visibilitychange', checkInstallation)

export function useInstall() {
  const showInstall = useSyncExternalStore(onInstallChange, () => present === false)
  return {
    showInstall,
    refresh: checkInstallation,
    async request() {
      if (!pending) return false
      const event = pending
      pending = undefined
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
// Installed window mode and element fullscreen are separate. Even a window
// launched in fullscreen can have its system bars restored by the OS.
const screenDocument = document as Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => void
}
const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }
const isFull = () => !!(document.fullscreenElement || screenDocument.webkitFullscreenElement)
const canExpand = () =>
  typeof root.requestFullscreen === 'function'
    ? document.fullscreenEnabled !== false
    : !!root.webkitRequestFullscreen && screenDocument.webkitFullscreenEnabled !== false

function onFullscreenChange(listener: () => void) {
  document.addEventListener('fullscreenchange', listener)
  document.addEventListener('webkitfullscreenchange', listener)
  return () => {
    document.removeEventListener('fullscreenchange', listener)
    document.removeEventListener('webkitfullscreenchange', listener)
  }
}

let autoPending = !isFull()
async function enterFullscreen() {
  if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' })
  else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen()
  else throw new Error('Fullscreen unavailable')
}

// Consume a single successful automatic entry per page, including across
// races. A denied launch can still be retried with a real user gesture.
export function expandGame() {
  if (!autoPending || isFull() || !canExpand()) return
  autoPending = false
  void enterFullscreen().catch(() => {
    autoPending = true
  })
}

export async function prepareFullscreen() {
  if (!autoPending || !canExpand() || !navigator.permissions) return
  if (document.hidden) {
    document.addEventListener('visibilitychange', prepareFullscreen, { once: true })
    return
  }
  try {
    const permission = await navigator.permissions.query({
      name: 'fullscreen',
      allowWithoutGesture: true,
    } as unknown as PermissionDescriptor)
    if (permission.state === 'granted' && !document.hidden) expandGame()
  } catch {
    // Browsers without this permission require the first game interaction.
  }
}

export function useFullscreen() {
  const full = useSyncExternalStore(onFullscreenChange, isFull)
  return {
    full,
    supported: canExpand(),
    toggle: async () => {
      autoPending = false
      if (!isFull()) await enterFullscreen()
      else if (document.exitFullscreen) await document.exitFullscreen()
      else screenDocument.webkitExitFullscreen?.()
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

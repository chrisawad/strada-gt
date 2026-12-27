import Peer, { type DataConnection, type PeerOptions } from 'peerjs'
import { createRoomCodes } from '@chrisawad/multiplayer/invite'
import type { Frame, Tank } from './protocol.ts'
import { readTVStats } from './stats.ts'
import type { TVGraphics, TVStats } from './performance.ts'

const codes = createRoomCodes(6)
export const isScreenCode = codes.isRoomCode
export const screenId = (code: string) => 'strada-gt-tv-v1-' + code
export const screenOptions: PeerOptions = import.meta.env.VITE_PEER_HOST
  ? {
      host: import.meta.env.VITE_PEER_HOST,
      port: Number(import.meta.env.VITE_PEER_PORT || 443),
      secure: import.meta.env.VITE_PEER_SECURE !== 'false',
      path: '/',
    }
  : {}

// A one-use display code has its own signaling identity and no room credentials.
// The viewer receives snapshots only. It has no game control or chat channel.
export function openScreen(
  ready: (code: string) => void,
  connected: () => void,
  failed: (msg: string) => void,
  report: (stats?: TVStats) => void,
) {
  const code = codes.newRoomCode()
  const host = new Peer(screenId(code), screenOptions)
  let link: DataConnection | undefined
  let lastGraphics: TVGraphics = 'Auto'
  let stopped = false
  const init = window.setTimeout(
    () => fail('Couldn’t reach the pairing service. Check your connection.'),
    16000,
  )
  const expiry = window.setTimeout(() => fail('Code expired. Pair again for a new code.'), 180000)
  function close() {
    if (stopped) return
    stopped = true
    clearTimeout(init)
    clearTimeout(expiry)
    link?.close()
    host.destroy()
  }
  function fail(message: string) {
    if (stopped) return
    close()
    failed(message)
  }
  host.on('open', () => {
    clearTimeout(init)
    if (!stopped && !link) ready(code)
  })
  host.on('connection', (conn) => {
    if (link || stopped || conn.label !== 'screen') {
      conn.close()
      return
    }
    link = conn
    conn.on('open', () => {
      if (stopped) return
      clearTimeout(expiry)
      host.disconnect()
      connected()
    })
    // The only return message carries bounded, read-only display stats.
    conn.on('data', (message) => {
      if (stopped || conn !== link || !message || typeof message !== 'object') return
      if ('type' in message && message.type === 'displayStatus' && 'display' in message)
        report(readTVStats(message.display))
    })
    conn.on('close', () => fail('The TV browser disconnected.'))
    conn.on('error', () => fail('Lost the TV connection. Pair the screen again.'))
  })
  host.on('error', () => {
    if (!link?.open) fail('Couldn’t pair the TV. Check Wi-Fi and try again.')
  })
  host.on('disconnected', () => {
    if (!link?.open) fail('Pairing stopped. Check Wi-Fi and try again.')
  })
  return {
    close,
    send(frame: Frame, graphics: TVGraphics, tanks?: Tank[]) {
      if (!link?.open || link.dataChannel.bufferedAmount > 24000) return
      try {
        if (link.metadata?.raceState === true) {
          link.send({ type: 'raceState', snapshot: frame, graphics, tanks })
          return
        }
        // The ordered link carries this separately so older TV browsers
        // can keep accepting the exact same validated race frames.
        if (graphics !== lastGraphics) {
          link.send({ type: 'tvGraphics', graphics })
          lastGraphics = graphics
        }
        link.send(frame)
      } catch {
        fail('Lost the TV connection. Pair the screen again.')
      }
    },
  }
}
export type BrowserScreen = ReturnType<typeof openScreen>

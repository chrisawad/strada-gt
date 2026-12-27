import { createCastReceiver } from '@chrisawad/cast/receiver'
import { namespace } from './protocol.ts'
import { Television } from './television.ts'
import './tv.css'

const display = new Television(document.querySelector<HTMLElement>('#screen')!)
const started = createCastReceiver({
  namespace,
  onMessage(message) {
    // The route can annotate the outer message. Validate the race itself
    // independently and keep supporting phones with a cached old sender.
    if (message.type === 'raceState') display.receive(message.snapshot, message.graphics, message.tanks)
    if (message.type === 'raceView') {
      const { requestId, sessionId, sequenceNumber, ...frame } = message
      display.receive(frame)
    }
  },
  getStatus: () => display.status(),
  onDisconnect: () => display.clear(),
})
if (!started) display.clear('Open Strada GT on your phone and choose Cast, or open the TV browser view.')

import { createCastReceiver } from '@chrisawad/cast/receiver'
import { namespace } from './protocol.ts'
import { Television } from './television.ts'
import './tv.css'

const display = new Television(document.querySelector<HTMLElement>('#screen')!)
const started = createCastReceiver({
  namespace,
  onMessage: (message) => display.receive(message),
  onDisconnect: () => display.clear(),
})
if (!started) display.clear('Open Strada GT on your phone and choose Cast, or open the TV browser view.')

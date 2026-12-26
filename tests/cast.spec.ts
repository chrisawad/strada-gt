import { test, expect, type Page } from '@playwright/test'
import { namespace, publicCar, type Frame } from '../src/cast/protocol.ts'
import { makeCar } from '../src/game/drive.ts'

const sdk = `
window.answers=[]
const ctx = {
  addCustomMessageListener(ns, cb) {
    window.channel = ns
    window.feed = (data, senderId = 'a') => cb({ data, senderId })
  },
  addEventListener(_, cb) { window.leave = () => cb({ senderId:'a' }) },
  sendCustomMessage(ns, id, msg) { window.answers.push(msg) },
  start(opts) { window.receiverOptions = opts },
  getSenders() { return [] },
  stop() {}
}
window.cast = {framework:{
  CastReceiverContext: { getInstance: () => ctx },
  system: { EventType:{ SENDER_DISCONNECTED:'leave' }, MessageType:{ JSON:'JSON' } }
}}`
const frame = (n: number, revision: number): Frame => ({
  type: 'raceView', revision, stage: 'running', mode: 'Multiplayer', time: 5, count: -1,
  laps: 2, track: 'riviera', units: 'km/h',
  cars: Array.from({length:n},(_,i) => publicCar({
    ...makeCar(i,['Ari','Leo','Max','Eva','Lin','Jay'][i],i),
    speed:40+i*5, s:125-i*9,
  })),
})
async function send(page: Page, msg: unknown, id = 'a') {
  await page.evaluate(([value,from]) => (window as any).feed(value,from), [msg,id])
}
for (const light of [false,true]) {
  test('Cast TV pairs, splits, validates and clears the race in ' + (light?'light':'3D') + ' mode', async ({page}) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('response', res => { if (res.status() >= 400) errors.push(res.url()) })
    await page.route('https://www.gstatic.com/cast/sdk/libs/caf_receiver/**', r =>
      r.fulfill({ contentType:'application/javascript',body:sdk }))
    if (light) await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, name: string, ...rest: unknown[]) {
        return name==='webgl2' ? null : Reflect.apply(original,this,[name,...rest])
      } as typeof original
    })
    await page.setViewportSize({width:1280,height:720})
    await page.goto('./receiver.html')
    expect(await page.evaluate(() => (window as any).channel)).toBe(namespace)
    await send(page,frame(2,1))
    await expect(page.locator('h1')).toContainText('Waiting')
    await send(page,{type:'hello'})
    await send(page,{type:'getDisplayStatus',requestId:42})
    expect(await page.evaluate(() => (window as any).answers)).toEqual([{type:'displayStatus',requestId:42}])
    await send(page,frame(2,2))
    await expect(page.locator('#screen')).toHaveAttribute('data-view',light?'light':'3d')
    await expect(page.locator('.driver b')).toHaveText(['Ari','Leo'])
    await expect(page.locator('.speed')).toHaveText(['144 km/h','162 km/h'])
    await send(page,frame(3,1))
    await send(page,frame(3,3),'b')
    await send(page,{...frame(3,3),code:'private'})
    await expect(page.locator('.seat')).toHaveCount(2)
    if(process.env.SAVE_CAST) await page.screenshot({path:'screenshots/tv-'+(light?'light':'3d')+'.jpg',quality:92})
    await send(page,frame(6,4))
    await expect(page.locator('.driver b')).toHaveText(['Ari','Leo','Max','Eva','Lin','Jay'])
    await send(page,{...frame(6,5),stage:'results'})
    await expect(page.locator('h1')).toHaveText('Race results')
    await expect(page.locator('li')).toHaveCount(6)
    await page.evaluate(() => (window as any).leave())
    await expect(page.locator('h1')).toContainText('Waiting')
    await expect(page.locator('li,canvas')).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

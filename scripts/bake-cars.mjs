// Rebuild the lightweight TV car atlas from the game's own WebGL models.
// The checked-in result lets a receiver with only Canvas 2D use the same cars.
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
const server = await createServer({
  base: '/',
  server: { host: '127.0.0.1', port: 37688, strictPort: true },
  plugins: [
    {
      name: 'car-atlas',
      configureServer(vite) {
        vite.middlewares.use('/cars.html', async (_, res) => {
          res.setHeader('Content-Type', 'text/html')
          res.end(
            await vite.transformIndexHtml(
              '/cars.html',
              `
          <!doctype html><title>Strada GT vehicle atlas</title>
          <script type="module">
          import * as THREE from 'three'
          import { vehicle,carKit } from '/src/render/vehicle.ts'
          import { setupLight } from '/src/render/light.ts'
          import { loadArt } from '/src/render/art.ts'
          import { makeCar,paints } from '/src/game/drive.ts'
          window.bake = async (detailed) => {
            const width=detailed?672:336, height=detailed?384:192, views=7
            const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true})
            renderer.setSize(width*2,height*2,false)
            renderer.setClearColor(0,0)
            const light=setupLight('riviera',await loadArt('riviera'))
            light.baking.value=1
            const car=vehicle(light,carKit(true))
            const scene=new THREE.Scene()
            scene.add(car.group)
            const camera=new THREE.PerspectiveCamera(21,width/height,0.15,90)
            camera.position.set(0,2.43,8.3)
            camera.lookAt(0,.49,0)
            const flat={ sample:()=>({x:0,y:0,z:0,bank:0,slope:0,heading:0}),info:{width:7} }
            const atlas=document.createElement('canvas')
            const sheets=[]
            atlas.width=width*(detailed?4:views)
            atlas.height=height*(detailed?2:paints.length)
            const ctx=atlas.getContext('2d')
            ctx.imageSmoothingQuality='high'
            for (let paint=0;paint<paints.length;paint++) {
              if(detailed) ctx.clearRect(0,0,atlas.width,atlas.height)
              for(let i=0;i<views;i++){
                const yaw=(i-3)*.15
                car.set({...makeCar(0,'GT',paint,true),yaw,steer:yaw*1.5},flat)
                renderer.render(scene,camera)
                const x=detailed?i%4:i, y=detailed?Math.floor(i/4):paint
                ctx.drawImage(renderer.domElement,x*width,y*height,width,height)
              }
              if(detailed) sheets.push(atlas.toDataURL('image/webp',.945))
            }
            if(!detailed) sheets.push(atlas.toDataURL('image/webp',.92))
            renderer.dispose()
            return sheets
          }
          </script>`,
            ),
          )
        })
      },
    },
  ],
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ args: ['--enable-gpu', '--enable-unsafe-swiftshader'] })
  const page = await browser.newPage()
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text())
  })
  await page.goto(server.resolvedUrls.local[0] + 'cars.html')
  for (const detailed of [false, true]) {
    if (!detailed && process.argv.includes('--drivers')) continue
    const sheets = await page.evaluate((detail) => window.bake(detail), detailed)
    for (const [index, data] of sheets.entries()) {
      if (!data.startsWith('data:image/webp;base64,') || data.length < 50000 || issues.length)
        throw Error('Bake failed ' + issues.join(', '))
      const atlas = Buffer.from(data.split(',')[1], 'base64')
      const file = detailed ? 'gt-driver-' + index : 'gt-cars'
      await writeFile('public/art/' + file + '.webp', atlas)
      console.log(file, atlas.length, 'bytes')
    }
  }
} finally {
  await browser?.close()
  await server.close()
}

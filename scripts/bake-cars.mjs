// Rebuild the Canvas car sheets from the game's own WebGL models.
// --drivers and --hood limit the bake to the named sheets.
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
          import { driverSheet, fieldSheet, hoodSheet } from '/src/cast/angles.ts'
          window.bake = async (detailed) => {
            const sheet=detailed?driverSheet:fieldSheet
            const { width,height,angles,left,top,cellWidth:w,cellHeight:h,lens }=sheet
            const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true})
            renderer.setSize(width*2,height*2,false)
            renderer.setClearColor(0,0)
            const light=setupLight('riviera',await loadArt('riviera'))
            light.baking.value=1
            const car=vehicle(light,carKit(true))
            const scene=new THREE.Scene()
            scene.add(car.group)
            const camera=new THREE.PerspectiveCamera(lens.fov,width/height,0.15,90)
            camera.position.set(0,lens.height,lens.back)
            camera.lookAt(0,lens.aim,0)
            const flat={ sample:()=>({x:0,y:0,z:0,bank:0,slope:0,heading:0}),info:{width:7} }
            const atlas=document.createElement('canvas')
            const sheets=[]
            atlas.width=w*sheet.columns
            atlas.height=h*sheet.rows
            const ctx=atlas.getContext('2d')
            ctx.imageSmoothingQuality='high'
            if(detailed==='hood') {
              const {width:w,hood,front,angles}=hoodSheet
              const cell=Math.floor(w/angles.length)
              atlas.width=w
              atlas.height=(hood+front)*paints.length
              for(let paint=0;paint<paints.length;paint++){
                const y=paint*(hood+front)
                car.set(makeCar(0,'GT',paint,true),flat)
                renderer.setSize(2*w,w,false)
                const eye=new THREE.PerspectiveCamera(69,2,.12,20)
                eye.position.set(0,1.12,-1.015)
                eye.lookAt(0,-.78,-24)
                renderer.render(scene,eye)
                ctx.drawImage(renderer.domElement,0,w-2*hood,2*w,2*hood,0,y,w,hood)
                renderer.setSize(2*cell,2*front,false)
                const mirror=new THREE.PerspectiveCamera(18,cell/front,.12,20)
                mirror.position.set(0,1.49,-8.3)
                mirror.lookAt(0,.57,0)
                for(const [i,yaw] of angles.entries()){
                  car.set({...makeCar(0,'GT',paint,true),yaw},flat)
                  renderer.render(scene,mirror)
                  ctx.drawImage(renderer.domElement,i*cell,y+hood,cell,front)
                }
              }
              renderer.dispose()
              return [atlas.toDataURL('image/webp',.90)]
            }
            // Fade only the shadow at the sides of each view. The body,
            // wheels and wing sit inside the clear margin, even at full lock.
            const edges=ctx.createLinearGradient(0,0,atlas.width,0)
            for(let i=0;i<sheet.columns;i++){
              edges.addColorStop((i+.005)/sheet.columns,'transparent')
              edges.addColorStop((i+.04)/sheet.columns,'black')
              edges.addColorStop((i+.96)/sheet.columns,'black')
              edges.addColorStop((i+.995)/sheet.columns,'transparent')
            }
            function save(){
              ctx.save()
              ctx.globalCompositeOperation='destination-in'
              ctx.fillStyle=edges
              ctx.fillRect(0,0,atlas.width,atlas.height)
              ctx.restore()
              sheets.push(atlas.toDataURL('image/webp',detailed ? .90 : .88))
            }
            for (let paint=0;paint<paints.length;paint++) {
              if(detailed) ctx.clearRect(0,0,atlas.width,atlas.height)
              for(let i=0;i<angles.length;i++){
                const yaw=angles[i]
                car.set({...makeCar(0,'GT',paint,true),yaw,steer:yaw*1.5},flat)
                renderer.render(scene,camera)
                const x=sheet.column(i,paint), y=sheet.row(i)
                ctx.drawImage(renderer.domElement,2*left,2*top,2*w,2*h,x*w,y*h,w,h)
              }
              if(detailed) save()
            }
            if(!detailed) save()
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
  const sheetsToBake = process.argv.includes('--hood')
    ? ['hood']
    : process.argv.includes('--drivers') ? [true] : [false, true, 'hood']
  for (const detailed of sheetsToBake) {
    const sheets = await page.evaluate((detail) => window.bake(detail), detailed)
    for (const [index, data] of sheets.entries()) {
      if (!data.startsWith('data:image/webp;base64,') || data.length < 50000 || issues.length)
        throw Error('Bake failed ' + issues.join(', '))
      const atlas = Buffer.from(data.split(',')[1], 'base64')
      const file = detailed === 'hood' ? 'gt-hood' : detailed ? 'gt-driver-' + index : 'gt-cars'
      await writeFile('public/art/' + file + '.webp', atlas)
      console.log(file, atlas.length, 'bytes')
    }
  }
} finally {
  await browser?.close()
  await server.close()
}

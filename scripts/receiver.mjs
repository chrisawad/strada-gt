import { build } from 'vite'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

// The Cast receiver starts as a classic deferred script, after the Google
// framework. No import map, development server, or module loader on the TV.
await build({
  configFile: false,
  publicDir: false,
  base: './',
  build: {
    target: 'es2018',
    emptyOutDir: false,
    lib: {
      entry: 'src/cast/receiver.ts',
      name: 'StradaReceiver',
      formats: ['iife'],
      fileName: () => 'receiver.js',
      cssFileName: 'receiver',
    },
  },
})

// Preserve the registered Cast URL while letting TVs refresh cached assets
// as soon as they reload the receiver page.
let html = await readFile('dist/receiver.html', 'utf8')
for (const file of ['receiver.js', 'receiver.css']) {
  const version = createHash('sha256').update(await readFile('dist/' + file)).digest('hex').slice(0, 12)
  html = html.replace('./' + file + '"', './' + file + '?v=' + version + '"')
}
await writeFile('dist/receiver.html', html)

import { build } from 'vite'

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

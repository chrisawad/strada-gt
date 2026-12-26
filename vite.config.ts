import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: process.env.BASE_PATH || './',
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  optimizeDeps: {
    include: [
      'react',
      'react-dom/client',
      'lucide-react',
      'three',
      '@chrisawad/multiplayer/invite',
      '@chrisawad/multiplayer/group',
      'peerjs',
      'qrcode',
    ],
  },
  build: {
    target: 'es2022',
    rollupOptions: { input: ['index.html', 'tv.html'] },
    license: { fileName: 'third-party-notices.txt' },
    assetsInlineLimit: 1024,
    chunkSizeWarningLimit: 650,
  },
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        view: 'view.html',
      },
    },
  },
  server: {
    proxy: {
      '/api/replicate': {
        target: 'https://api.replicate.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/replicate/, ''),
      },
      '/api/tinify': {
        target: 'https://api.tinify.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/api\/tinify/, ''),
      },
    },
  },
  optimizeDeps: {
    include: [
      '@gltf-transform/core',
      '@gltf-transform/functions',
      '@gltf-transform/extensions',
      'meshoptimizer',
      'ndarray',
      'ndarray-pixels',
      'ndarray-lanczos',
      'ktx-parse',
    ],
  },
})

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'node:path'

// NF Automotores — versión para hosting propio (sin Base44)
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // En desarrollo, las llamadas a /api y /uploads van al servidor PHP local
    proxy: {
      '/api': 'http://127.0.0.1:8090',
      '/uploads': 'http://127.0.0.1:8090',
    },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 3000 },
});

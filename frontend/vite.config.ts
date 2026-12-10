import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    host: true,
    proxy: process.env.VITE_POLYGLOT === 'true' ? {
      '/api': { target: 'http://api:8080', changeOrigin: true, rewrite: path => path.replace(/^\/api/, '') || '/' }
    } : undefined
  }
})

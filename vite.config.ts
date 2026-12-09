import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://127.0.0.1:3456',
      '/custom-artwork': 'http://127.0.0.1:3456',
    },
  },
  build: {
    sourcemap: false,
  },
})

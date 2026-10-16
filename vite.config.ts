import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { nativeScannerPlugin } from './src/server/apiPlugin'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), nativeScannerPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    sourcemap: true,
  },
})

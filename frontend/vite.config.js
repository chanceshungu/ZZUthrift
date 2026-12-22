import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: { sourcemap: false, license: { fileName: 'licenses.txt' } },
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.js',
    exclude: ['e2e/**', '**/node_modules/**', '**/dist/**'],
  },
})

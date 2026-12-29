import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  root: 'client',
  plugins: [react(), tailwind()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:3100' },
    fs: { allow: ['.', '../shared', '../node_modules'] },
  },
})

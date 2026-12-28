import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // GitHub Pages serves this repository from a subpath; Vercel serves from the domain root.
  base: process.env.GITHUB_ACTIONS === 'true' ? '/enemind-pwa/' : '/',
})

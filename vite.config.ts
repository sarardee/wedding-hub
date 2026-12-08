import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// BASE_PATH lets the same build work at a domain root or under /repo-name/ on GitHub Pages.
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH || '/',
})

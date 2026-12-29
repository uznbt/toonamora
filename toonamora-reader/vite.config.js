import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const uiVersion = String(
  process.env.VITE_UI_VERSION || Math.floor(Date.now() / 1000),
).trim();

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __TOONAMORA_UI_VERSION__: JSON.stringify(uiVersion),
  },
  build: {
    // Vite 8 minifies with Oxc. Drop console/debugger calls from production
    // bundles so the shipped code stays small and quiet.
    minify: 'oxc',
    sourcemap: false,
    rolldownOptions: {
      output: {
        minify: {
          compress: {
            dropConsole: true,
            dropDebugger: true,
          },
          mangle: true,
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': process.env.VITE_API_TARGET || 'http://127.0.0.1:5000',
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})

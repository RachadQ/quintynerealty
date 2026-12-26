import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { randomUUID } from 'node:crypto'

export default defineConfig(({ mode }) => {
  const release = randomUUID()
  const mapsEnv = loadEnv(mode, process.cwd(), 'GOOGLE_MAPS_')
  return {
  // This browser key is intentionally public. Never expose the entire environment.
  define: {
    __QR_RELEASE__: JSON.stringify(release),
    'import.meta.env.GOOGLE_MAPS_API_KEY': JSON.stringify(mapsEnv.GOOGLE_MAPS_API_KEY || ''),
  },
  plugins: [react(), {
    name: 'release-marker',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'release.json', source: JSON.stringify({ release }) })
    },
  }],
  server: {
    port: 5174,
    strictPort: true,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    },
  },
  preview: {
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
  },
  }
})

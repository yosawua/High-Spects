import { defineConfig, loadEnv, type UserConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

declare const process: {
  env: Record<string, string | undefined>
  cwd(): string
  stdout: { write(message: string): void }
}

const config: UserConfig = {
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/motion/') ||
            id.includes('/node_modules/framer-motion/') ||
            id.includes('/node_modules/motion-dom/') ||
            id.includes('/node_modules/motion-utils/')
          ) {
            return 'motion-vendor'
          }
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/favicon-48x48.png',
        'icons/maskable-512x512.png',
        'icons/pwa-192x192.png',
        'icons/pwa-512x512.png',
      ],
      manifest: {
        name: 'High Spects · Organización personal',
        short_name: 'High Spects',
        description: 'Organiza tus materias, tareas, eventos e hitos.',
        lang: 'es-MX',
        theme_color: '#101719',
        background_color: '#101719',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icons/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && process.env.VERCEL === '1') {
    const { VITE_SUPABASE_URL = '' } = loadEnv(mode, process.cwd(), 'VITE_')
    process.stdout.write(
      `[Vercel] VITE_SUPABASE_URL=${VITE_SUPABASE_URL || '<missing>'}\n`,
    )

    if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(VITE_SUPABASE_URL)) {
      throw new Error(
        'VITE_SUPABASE_URL must match ^https://[a-z0-9]+\\.supabase\\.co/?$.',
      )
    }
  }

  return config
})

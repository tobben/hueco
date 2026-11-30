import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const target = process.env.API_TARGET ?? 'http://localhost:5080';

export default defineConfig({
  // Appens byggdatum (UTC), som visas på Om-sidan: ägaren ser vilken webbversion som körs.
  define: { __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Hueco',
        short_name: 'Hueco',
        description: 'Cloze-träning i spanska',
        lang: 'sv',
        start_url: '/',
        display: 'standalone',
        background_color: '#111315',
        theme_color: '#111315',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Startskärmsbilderna hämtas av iOS vid installation, inte av appen: de ska inte ligga i förhandscachen.
        globIgnores: ['splash/**', 'apple-touch-icon-*.png'],
        navigateFallbackDenylist: [/^\/api\//, /^\/audio\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/audio/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hueco-audio',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
              rangeRequests: true
            }
          }
        ]
      }
    })
  ],
  server: {
    proxy: {
      '/api': target,
      '/audio': target
    }
  },
  preview: {
    proxy: {
      '/api': target,
      '/audio': target
    }
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] }
});

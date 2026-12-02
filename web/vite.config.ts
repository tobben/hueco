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
      // 'prompt': workern aktiverar sig inte själv vid install. Klienten registrerar den (src/platform/updates.ts, med updateViaCache:'none')
      // och skickar SKIP_WAITING när det är säkert, så ingen omladdning sker mitt i en runda (ADR 0022).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Hueco',
        short_name: 'Hueco',
        description: 'Träna spanska med luckmeningar: fyll i luckan, få svar direkt och repetera i rätt tid.',
        lang: 'sv',
        id: '/',
        scope: '/',
        start_url: '/',
        display: 'standalone',
        categories: ['education'],
        // Samma färg som sidans bakgrund i mörkt läge (--bg); manifestet har bara en. Ljust läge styrs av theme-color-metan i index.html.
        background_color: '#111315',
        theme_color: '#111315',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-mono-512.png', sizes: '512x512', type: 'image/png', purpose: 'monochrome' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
        ],
        // Genvägar (långtryck på ikonen, Android/skrivbord). Båda kräver inloggning och leder annars till inloggningen.
        shortcuts: [
          { name: 'Dagens runda', short_name: 'Dagens runda', url: '/runda/choice?smart=1', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Statistik', short_name: 'Statistik', url: '/statistik', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Startskärmsbilderna hämtas av iOS vid installation, inte av appen: de ska inte ligga i förhandscachen.
        globIgnores: ['splash/**', 'apple-touch-icon-*.png', 'brand/**', 'og-image.png', 'og-hueco.png'],
        // Appskalet förhämtas helt så att appen startar offline från hemskärmen; API-anrop cachas aldrig (offline-kön tar hand om svar).
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/audio\//, /^\/(robots\.txt|sitemap\.xml|og-image\.png)$/],
        cleanupOutdatedCaches: true,
        // Push-hanterare (ADR 0013). Egen fil, så att den kan ändras utan att röra genererad kod.
        importScripts: ['push-sw.js'],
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
  build: {
    // Uttryckligt mål: iOS/Safari 15 (Viten standard är Safari 16.4). Syntax som Safari 15 saknar skrivs om, och CSS får samma mål
    // (cssTarget följer target), så att lightningcss lägger -webkit-prefix och sänker nyare färgfunktioner. Se docs/IOS.md "WebKit-granskning (G3)".
    target: ['es2021', 'safari15', 'ios15', 'chrome100', 'firefox100'],
    rolldownOptions: {
      output: {
        // React och routern i en egen, sällan ändrad chunk: en ny version av appen ändrar bara appens chunkar, så webbläsarens cache (och
        // service workerns uppdatering) behåller ca 300 kB som inte ändrats.
        codeSplitting: { groups: [{ name: 'vendor', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ }] }
      }
    }
  },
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

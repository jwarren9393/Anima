/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'icons/anima-icon.png'],
      manifest: {
        name: 'Anima',
        short_name: 'Anima',
        description: 'Private AI character chat — offline-first PWA',
        theme_color: '#0b0b0d',
        background_color: '#0b0b0d',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: 'icons/anima-icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/anima-icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, './src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Fallback when a browser/extension blocks cross-origin NanoGPT calls.
    // Probe 2026-11-27: NanoGPT OPTIONS returns Access-Control-Allow-Origin: *
    // so direct https://nano-gpt.com usually works without this proxy.
    proxy: {
      '/nano-gpt': {
        target: 'https://nano-gpt.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/nano-gpt/, ''),
      },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: {
      '/nano-gpt': {
        target: 'https://nano-gpt.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/nano-gpt/, ''),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
  },
})

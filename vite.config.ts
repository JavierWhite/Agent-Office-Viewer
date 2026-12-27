import { gzipSync } from 'node:zlib'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { officeFeed } from './server/plugin.ts'
import { webPng } from './server/webPng.ts'

export default defineConfig({
  build: { assetsInlineLimit: 0 },
  plugins: [
    officeFeed(), react(), tailwind(),
    {
      name: 'office-model-transfer',
      apply: 'build',
      generateBundle(_options, bundle) {
        // Keep the unmodified GLBs available for static hosting and downloads.
        for (const asset of Object.values(bundle)) {
          if (asset.type === 'asset' && asset.fileName.endsWith('.png')) {
            asset.source = webPng(Buffer.from(asset.source))
          }
          if (asset.type === 'asset' && asset.fileName.endsWith('.glb')) {
            this.emitFile({
              type: 'asset', fileName: asset.fileName + '.gz',
              source: gzipSync(asset.source, { level: 4 }),
            })
          }
        }
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5180,
    cors: false,
    watch: { ignored: ['**/.agent-office/**', '**/.office-audio/**'] },
    fs: {
      deny: ['**/.tmp/**', '**/proofs.local/**', '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.agent-office/**', '**/.office-audio/**'],
    },
  },
  preview: { host: '127.0.0.1', cors: false },
})

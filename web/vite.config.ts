import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { furnitureModelAssets } from './scripts/furnitureModelAssets.ts'
import { precompressAssets } from './scripts/precompressAssets.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [furnitureModelAssets(), react(), tailwindcss(), precompressAssets()],
  worker: { plugins: () => [furnitureModelAssets()] },
  // Used by npm run dev:phone, where a phone reaches the web and the local backend through one address.
  // The iPhone app connects by the Mac's .local name, because iOS refuses plain http to some IP addresses.
  server: { allowedHosts: ['.local'], proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: false } } },
})

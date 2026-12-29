import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { furnitureModelAssets } from './scripts/furnitureModelAssets.ts'
import { precompressAssets } from './scripts/precompressAssets.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [furnitureModelAssets(), react(), tailwindcss(), precompressAssets()],
  worker: { plugins: () => [furnitureModelAssets()] },
})

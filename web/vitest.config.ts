import {defineConfig,mergeConfig} from 'vitest/config';
import viteConfig from './vite.config';
export default mergeConfig(viteConfig,defineConfig({test:{
  setupFiles:['./scripts/qa/furnitureAssetFetch.ts'],
  // Recommendation tests solve real rooms; this only stops hangs, so a slow CI runner cannot block a deploy.
  testTimeout:180_000,
}}));

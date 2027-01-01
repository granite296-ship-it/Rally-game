import { defineConfig } from 'vite';

// base './' — чтобы сборка открывалась из любой папки
export default defineConfig({
  base: './',
  build: { outDir: 'docs', target: 'es2022', chunkSizeWarningLimit: 6000, assetsInlineLimit: 0 },
  server: { host: true },
});

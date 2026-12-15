import { defineConfig } from 'vite';

import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  base: './',

  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-pdf-lib': ['pdf-lib'],
          'vendor-pdfjs': ['pdfjs-dist'],
          'vendor-xlsx': ['xlsx'],
          'vendor-doc': ['mammoth', 'marked'],
          'vendor-zip-yaml': ['jszip', 'js-yaml'],
        },
      },
    },
  },

  optimizeDeps: {
    exclude: ['heic2any'],
  },

  plugins: [cloudflare()]
});

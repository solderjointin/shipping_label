import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    // The PDF generator (jsPDF + html2canvas) is lazy-loaded on export.
    chunkSizeWarningLimit: 650,
  },
});

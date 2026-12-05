// Build the downloadable localhost preview without altering the suite's release configuration.
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  define: {'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1')},
  build: {outDir:'../backend/static',emptyOutDir:true,rollupOptions:{input:['index.html','experiments/optimization_study/review.html']}}
});

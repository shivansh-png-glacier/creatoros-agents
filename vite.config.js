import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev: the frontend calls /api/... and Vite forwards those requests
// to the Express backend on port 8787. In production the frontend talks to
// the deployed backend directly via VITE_API_URL.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8787'
    }
  }
});

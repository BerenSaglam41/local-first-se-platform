import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  define: { __SE_OS_API_URL__: JSON.stringify(loadEnv(mode, process.cwd(), 'VITE_').VITE_SE_OS_API_URL || '') },
  plugins: [react()],
  server: {
    port: 3000,
  },
}));

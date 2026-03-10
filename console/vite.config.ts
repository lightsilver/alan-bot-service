import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.ALAN_API_BASE_URL || 'http://127.0.0.1:7088';
  const serviceKey =
    env.ALAN_API_SERVICE_KEY
    || env.ALAN_SERVICE_KEY
    || env.CLAWTI_SERVICE_KEY
    || env.SOULVAI_SERVICE_KEY;

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api/v1': {
          target,
          changeOrigin: true,
          headers: serviceKey
            ? { 'x-service-key': serviceKey }
            : undefined,
        },
      },
    },
  };
});

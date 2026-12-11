import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const viteApiUrl = (env.VITE_API_URL || '').trim();
  if (
    command === 'build' &&
    (!viteApiUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(viteApiUrl))
  ) {
    console.warn(
      '[vite build] Warning: VITE_API_URL is unset or points to localhost. Set VITE_API_URL=https://your-render-url.onrender.com in .env before running npm run cap:sync for Android builds.'
    );
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
      },
    },
  };
});


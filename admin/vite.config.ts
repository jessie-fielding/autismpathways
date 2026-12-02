import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const LAMBDA = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5274,
    host: true,
    // In dev, relay /api/* to the Lambda from the server side (same as the provider portal).
    proxy: {
      '/api': { target: LAMBDA, changeOrigin: true, secure: true },
    },
  },
});

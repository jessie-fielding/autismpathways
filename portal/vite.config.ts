import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const LAMBDA = 'https://inu3nb5lrfvftfyiwprftqshpy0zcegu.lambda-url.us-east-2.on.aws';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5273,
    host: true,
    // In dev, relay /api/* to the Lambda from the server side, so the browser
    // only ever talks to localhost (avoids sandboxed-browser network limits).
    proxy: {
      '/api': { target: LAMBDA, changeOrigin: true, secure: true },
    },
  },
});

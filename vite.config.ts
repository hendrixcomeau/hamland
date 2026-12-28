import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the build works from any S3/CloudFront prefix.
  base: './',
  // Bind IPv4 loopback explicitly (plain 'localhost' can end up IPv6-only on macOS).
  server: { host: '127.0.0.1', port: 5173, open: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { main: resolve(__dirname, 'index.html') } },
  },
});

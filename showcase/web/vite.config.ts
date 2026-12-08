import { defineConfig } from 'vite';

const API_TARGET = 'http://127.0.0.1:3000';
const proxy = Object.fromEntries(
  ['/api', '/docs', '/openapi.json', '/health'].map((path) => [
    path,
    { target: API_TARGET, changeOrigin: true },
  ])
);

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }],
        },
      },
    },
  },
});

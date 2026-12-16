import { defineConfig } from 'vite';

// base './' så att appen fungerar från /local/claude-home/ i Home Assistant.
export default defineConfig({
  base: './',
  build: { target: 'es2020', sourcemap: false },
  test: { environment: 'node' },
} as never);

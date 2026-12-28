import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// O site abre em napalma.com/sysplan: os arquivos saem em dist/sysplan e o Napalma os busca no mesmo caminho.
export default defineConfig({
  base: '/sysplan/',
  build: { outDir: 'dist/sysplan', emptyOutDir: true },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
});

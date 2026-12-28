import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// O site abre no miolo de napalma.com/sysplan: os arquivos saem em dist/sysplan/app e o Napalma os busca no mesmo caminho.
export default defineConfig({
  base: '/sysplan/app/',
  build: { outDir: 'dist/sysplan/app', emptyOutDir: true },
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

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// O site abre no miolo de napalma.com/sysplan: os arquivos saem em dist/sysplan/app e o Napalma os busca no mesmo caminho.
export default defineConfig({
  base: '/sysplan/app/',
  build: {
    outDir: 'dist/sysplan/app',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // O que é baixado só na hora (Excel, PDF) fica separado do código das telas, com o apoio do build em "base": o nome só
        // muda quando a biblioteca muda, e a página aberta de antes de uma publicação continua achando o arquivo.
        manualChunks: (id) => {
          if (/commonjsHelpers|commonjs-dynamic-modules|preload-helper/.test(id)) return 'base';
          if (/node_modules[\\/]exceljs[\\/]/.test(id)) return 'exceljs';
        },
      },
    },
  },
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

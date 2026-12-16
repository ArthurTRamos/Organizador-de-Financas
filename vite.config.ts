/**
 * Propósito: Configura a compilação do React e o proxy local da API.
 * Fluxo: Na execução do frontend, o Vite serve o código e encaminha chamadas de API ao Express em desenvolvimento.
 */

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 3000}` },
  },
});

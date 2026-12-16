/**
 * Propósito: Inicia e encerra juntos os processos de desenvolvimento da Clara.
 * Fluxo: Na execução local, passa a configuração ao servidor Express e ao Vite.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

if (existsSync('.env')) loadEnvFile();

const env = {
  ...process.env,
  APP_ORIGIN: process.env.APP_ORIGIN || `http://localhost:${process.env.WEB_PORT ?? 5173}`,
  SERVE_WEB: 'false',
};
const children = ['dev:api', 'dev:web'].map((command) =>
  spawn(process.execPath, [process.env.npm_execpath, 'run', command], {
    env,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  }),
);

let stopped = false;
/**
 * Encerra os processos de desenvolvimento e propaga o status da saída.
 * @param {number} code Código retornado pelo orquestrador ao terminal.
 */
function stop(code) {
  if (stopped) return;
  stopped = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  }
}

for (const child of children) {
  child.on('exit', (code) => stop(code ?? 1));
  child.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
}
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));

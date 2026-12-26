import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frontendDir = path.join(root, 'frontend');
const viteBin = path.join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js');

if (!existsSync(path.join(root, 'node_modules'))) {
  console.error('Thiếu node_modules ở thư mục gốc. Chạy trước: npm ci');
  process.exit(1);
}
if (!existsSync(viteBin)) {
  console.error('Thiếu node_modules ở frontend. Chạy trước: cd frontend && npm ci');
  process.exit(1);
}

const port = process.env.PORT || '8090';
const env = {
  ...process.env,
  HOST: process.env.HOST || '127.0.0.1',
  PORT: port,
  MOPIDY_URL: process.env.MOPIDY_URL || 'http://127.0.0.1:6680',
  MOPIDY_EQ_URL: process.env.MOPIDY_EQ_URL || 'http://127.0.0.1:6681',
  YOUTUBE_AUTH_FILE: process.env.YOUTUBE_AUTH_FILE || path.join(os.tmpdir(), 'pao-music-youtube-auth.dev.json'),
  HISTORY_FILE: process.env.HISTORY_FILE || path.join(os.tmpdir(), 'pao-music-history.dev.json')
};

console.log('[dev] Backend API : http://127.0.0.1:' + port);
console.log('[dev] Web UI dev  : http://127.0.0.1:5173');
console.log('[dev] Mopidy local: ' + env.MOPIDY_URL + ' (không chạy Docker thì UI vẫn xem được Tìm kiếm & Đề xuất, phần phát nhạc báo offline)');
console.log('[dev] Nhấn Ctrl+C để dừng cả backend và frontend.\n');

const children = [];
let stopping = false;

function start(name, command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  children.push({ name, child });
  child.on('exit', code => {
    if (stopping) return;
    console.error(`\n[dev] ${name} đã dừng (exit ${code ?? 0}). Đang tắt tiến trình còn lại...`);
    shutdown(code ?? 1);
  });
  child.on('error', error => {
    if (stopping) return;
    console.error(`[dev] Không chạy được ${name}: ${error.message}`);
    shutdown(1);
  });
  return child;
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { child } of children) {
    if (child.exitCode === null) {
      try { child.kill(); } catch { /* ignore */ }
    }
  }
  setTimeout(() => process.exit(code), 150);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start('backend', process.execPath, ['src/index.js'], { cwd: root, env });
start('frontend', process.execPath, [viteBin, '--host', '127.0.0.1'], { cwd: frontendDir, env });

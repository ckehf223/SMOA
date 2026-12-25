import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { legacyDaily } from './legacyDaily.ts';
import { defineConfig, type ProxyOptions } from 'vite';

/** 로컬 Spring Boot(조회 전용)로만 전달한다. 브라우저에는 DB 접속 정보가 전혀 내려가지 않는다. */
const backend: ProxyOptions = {
  target: 'http://127.0.0.1:8081',
  configure(proxy) {
    proxy.on('error', (_error, _request, response) => {
      if (!('writeHead' in response) || response.headersSent) return;
      response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ code: 'BACKEND_DOWN', message: '로컬 조회 서버(8081)에 연결할 수 없습니다.' }));
    });
  },
};
const local = { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': backend } };

export default defineConfig({
  plugins: [legacyDaily(), react()],
  // 기존 화면의 CSS를 복사하지 않고 원본에서 그대로 불러온다.
  resolve: { alias: {
    '@legacy-css': fileURLToPath(new URL('../frontend/assets/css', import.meta.url)),
    // 계산 규칙이 갈라지지 않도록 DOM을 쓰지 않는 기존 계산 모듈만 그대로 가져온다.
    '@legacy': fileURLToPath(new URL('../frontend/assets/modules', import.meta.url)),
    '@design': fileURLToPath(new URL('../public/assets', import.meta.url)),
  } },
  server: { ...local, fs: { allow: ['..'] } },
  preview: local,
  build: { chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
});

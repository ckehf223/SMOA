import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

// 기존 로그인 양식과 OTP 처리를 그대로 사용한다. React와 별개로 빌드해
// 로그인 전에는 업무용 JS, 스타일, 한글 웹폰트를 내려받지 않는다.
export default defineConfig({
  root: path('../frontend'),
  publicDir: false,
  resolve: { alias: { '/assets/design': path('../public/assets') } },
  plugins: [{
    name: 'login-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(/<link rel="modulepreload"[^>]*>/g, '')
          .replace('<script src="/assets/design/theme.js"', '<script type="module" src="/assets/design/theme.js"');
      },
    },
  }],
  css: {
    postcss: {
      plugins: [{
        postcssPlugin: 'login-local-fonts',
        AtRule: { 'font-face': rule => { rule.remove(); } },
      }],
    },
  },
  build: {
    outDir: path('./dist-spring'),
    emptyOutDir: false,
    assetsDir: 'assets/entry',
    assetsInlineLimit: 0,
    rollupOptions: { input: path('../frontend/login.html') },
  },
});

import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Adds a strict Content-Security-Policy to the production HTML. */
function csp(supabaseUrl: string | undefined): Plugin {
  let realtime = '';
  if (supabaseUrl) {
    const host = new URL(supabaseUrl).host;
    realtime = ` https://${host} wss://${host}`;
  }
  const policy = [
    "default-src 'self'",
    // 'unsafe-inline': Cloudflare Bot Fight Mode adds a small inline bot-detection script to each page
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
    // only same-origin frames (Cloudflare's hidden bot-check frame); no third-party embeds
    "frame-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // Cloudflare Web Analytics
    `connect-src 'self'${realtime} https://cloudflareinsights.com`,
    "media-src 'self' blob:",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'pp-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  };
}

/**
 * Writes precache.json: every built JS/CSS file and the Latin font, so the service
 * worker can store the whole app on the first visit (offline works right away).
 */
function precacheList(): Plugin {
  return {
    name: 'pp-precache',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) || /inter-latin-wght.*\.woff2$/.test(f)).sort();
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
    },
  };
}

// `base: './'` keeps every asset path relative, so the same build works on
// any path or domain (local preview, vorstid.no).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    base: './',
    plugins: [react(), csp(env.VITE_SUPABASE_URL), precacheList()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: { target: 'es2020', sourcemap: false },
  };
});

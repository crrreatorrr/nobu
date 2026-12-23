import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { UNUSED } from './src/art/assetTiers.js';
import { runtimeManifest } from './src/audio/runtimeManifest.js';

// Shown in feedback notes (src/hub/feedback.js): package.json version plus the short commit.
function buildVersion() {
  const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  let sha = (process.env.GITHUB_SHA || '').slice(0, 7);
  if (!sha) {
    try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { sha = ''; }
  }
  return `${version}+${sha || 'dev'}`;
}

// Dev-only helper: POST a canvas data URL to /__shot to save a screenshot for playtesting.
const devShot = {
  name: 'dev-shot',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const name = (new URL(req.url, 'http://x').searchParams.get('n') || 'shot').replace(/[^\w-]/g, '');
        fs.mkdirSync('tools/_raw/shots', { recursive: true });
        fs.writeFileSync(`tools/_raw/shots/${name}.jpg`, Buffer.from(body.split(',')[1] || '', 'base64'));
        res.end('ok');
      });
    });
  },
};

// Build-only: dist/ gets a runtime manifest (id -> file; the authoring prompts and job ids stay in
// public/assets/manifest.json) and none of the authoring-only files in src/art/assetTiers.js UNUSED.
const shipAssets = {
  name: 'ship-assets',
  apply: 'build',
  writeBundle(options) {
    const out = path.join(options.dir || 'dist', 'assets');
    const src = JSON.parse(fs.readFileSync(new URL('./public/assets/manifest.json', import.meta.url), 'utf8'));
    const assets = {};
    for (const [id, a] of Object.entries(src.assets || {})) {
      if (UNUSED.has(id)) { fs.rmSync(path.join(out, a.file), { force: true }); continue; }
      assets[id] = { file: a.file };
      // Public character art keeps stable filenames. Refresh cached copies when the art changes.
      if (id === 'nobu_glb' || id === 'model_nobu_head' || id === 'concept_keyart' ||
          a.file.startsWith('nobu/') || a.file.startsWith('story/')) {
        const bytes = fs.readFileSync(path.join(out, a.file));
        assets[id].revision = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
      }
    }
    fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ assets }));
  },
};

// Build-only: the bundle gets the sound manifest without its generator prompts, job ids and notes.
const slimSounds = {
  name: 'slim-sounds',
  apply: 'build',
  enforce: 'pre', // before Vite turns the JSON into a module
  transform(code, id) {
    if (!/[\\/]src[\\/]audio[\\/]sound_manifest\.json$/.test(id)) return null;
    return { code: JSON.stringify(runtimeManifest(JSON.parse(code))), map: null };
  },
};

// Development values that metaverse-hub's deploy/scripts/check-dist-secrets.sh refuses in a dist.
const DEV_VALUES = ['defaultkey', 'localdb', 'localhttpkey', 'defaulthttpkey', 'defaultencryptionkey',
  'defaultrefreshencryptionkey', 'dev-ticket-hmac-key', 'dev-recovery-pepper', 'dev-audit-key'];

// Build-only: a build given a server key is a release, so it fails if any file of it holds one of
// those values. A build without a key keeps the practice key for localhost (src/hub/hubBridge.js).
let releaseBuild = false;
const noDevValues = {
  name: 'no-dev-values',
  apply: 'build',
  configResolved(config) { releaseBuild = !!config.env.VITE_NAKAMA_SERVER_KEY; },
  writeBundle: {
    order: 'post', // after ship-assets
    handler(options) {
      if (!releaseBuild) return;
      const out = options.dir || 'dist';
      const hits = [];
      for (const entry of fs.readdirSync(out, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        const bytes = fs.readFileSync(file);
        const found = DEV_VALUES.filter((value) => bytes.includes(value));
        if (found.length) hits.push(`${path.relative(out, file)}: ${found.join(', ')}`);
      }
      if (hits.length) throw new Error(`development values in a build with a server key:\n${hits.join('\n')}`);
    },
  },
};

// Production is served at /nobu/. Local `vite` dev is mounted at /play/nobu/.
// VITE_BASE overrides either one. It is not applied to VITE_HUB_URL: Exit to Hub
// stays on the hub origin path (default /hub/#from=nobu).
// `vite preview` serves the production build, whose pages point at /nobu/: it is a 'serve' command
// too, and under the dev base every script and stylesheet of the built page was a 404.
function viteBase(command, mode, isPreview) {
  const env = loadEnv(mode, process.cwd(), '');
  const fallback = command === 'serve' && !isPreview ? '/play/nobu/' : '/nobu/';
  const raw = String(env.VITE_BASE || fallback).trim() || fallback;
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export default defineConfig(({ command, mode, isPreview }) => ({
  base: viteBase(command, mode, isPreview),
  plugins: [devShot, shipAssets, slimSounds, noDevValues],
  define: { __NOBU_VERSION__: JSON.stringify(buildVersion()) },
  build: {
    rollupOptions: {
      output: {
        // three and the hub SDK change far less often than the game: separate chunks stay cached
        // across game releases.
        manualChunks(id) {
          if (/[\\/]node_modules[\\/]three[\\/]/.test(id)) return 'three';
          // third_party/ (modern-screenshot) stays the lazy chunk the feedback screenshot imports.
          if (/[\\/]third_party[\\/]/.test(id)) return undefined;
          if (/[\\/](vendor[\\/]hub-sdk|node_modules[\\/]@metaverse[\\/]hub-sdk)[\\/]/.test(id)) return 'hub-sdk';
          return undefined;
        },
      },
    },
  },
  server: {
    // Same-origin /v2 in dev. Production Caddy proxies Nakama; serverUrl stays ''.
    proxy: {
      '/v2': { target: 'http://127.0.0.1:7350', changeOrigin: true },
      '/ws': { target: 'http://127.0.0.1:7350', ws: true, changeOrigin: true },
    },
  },
}));

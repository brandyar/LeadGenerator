import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {buildExtensionZip} from './server/zipExtension';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          // Also emit a static public fallback ZIP inside dist/ in case a CDN or
          // reverse proxy serves dist/ directly for non-/api paths.
          const extDir = path.resolve(import.meta.dirname, 'chrome-extension');
          if (fs.existsSync(distDir) && fs.existsSync(extDir)) {
            const overrides: Record<string, string> = {};
            const envUrl = (process.env.APP_URL || '').trim();
            let appOrigin: string | null = null;
            if (envUrl && envUrl !== 'MY_APP_URL') {
              try {
                const parsed = new URL(envUrl);
                if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                  appOrigin = parsed.origin;
                }
              } catch {
                appOrigin = null;
              }
            }
            if (appOrigin) {
              const manifestPath = path.join(extDir, 'manifest.json');
              if (fs.existsSync(manifestPath)) {
                const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
                const originPattern = `${appOrigin}/*`;
                const hostPerms = Array.isArray(manifest.host_permissions)
                  ? [...manifest.host_permissions]
                  : [];
                if (!hostPerms.includes(originPattern)) hostPerms.push(originPattern);
                manifest.host_permissions = hostPerms;
                const contentScripts = Array.isArray(manifest.content_scripts)
                  ? [...manifest.content_scripts]
                  : [];
                contentScripts.push({
                  matches: [originPattern],
                  js: ['bridge.js'],
                  run_at: 'document_idle',
                });
                manifest.content_scripts = contentScripts;
                overrides['manifest.json'] = JSON.stringify(manifest, null, 2);
              }
              overrides['cloud-config.json'] = JSON.stringify(
                {apiBaseUrl: appOrigin},
                null,
                2
              );
            }
            const zipBuf = buildExtensionZip(extDir, 'megalead-chrome-extension', overrides);
            fs.writeFileSync(path.join(distDir, 'megalead-chrome-extension.zip'), zipBuf);
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

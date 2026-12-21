import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { devApiPlugin } from './server/devApiPlugin.js';

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const APP_VERSION = pkg.version || '1.0.5';

function otaManifestPlugin() {
  return {
    name: 'palucagada-ota-manifest',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;

      const files = [];
      const walk = (dir, relBase = '') => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(fullPath, relPath);
          } else if (entry.isFile()) {
            if (relPath === 'ota-manifest.json' || relPath === 'sw.js') continue;
            files.push(relPath);
          }
        }
      };

      walk(distDir);
      files.sort();

      const manifest = {
        version: APP_VERSION,
        builtAt: new Date().toISOString(),
        files,
      };

      fs.writeFileSync(
        path.join(distDir, 'ota-manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf8'
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), devApiPlugin(), otaManifestPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
});

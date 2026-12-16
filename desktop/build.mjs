/**
 * Baut alles, was die Desktop-App braucht:
 *  1. Client (Vite) → desktop/app/
 *  2. Server (esbuild-Bundle) → desktop/server.cjs
 * Danach: npx electron-builder (siehe package.json "dist").
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

console.log('› Client bauen …');
execSync('npx vite build', { cwd: ROOT, stdio: 'inherit' });
rmSync(path.join(HERE, 'app'), { recursive: true, force: true });
mkdirSync(path.join(HERE, 'app'), { recursive: true });
cpSync(path.join(ROOT, 'dist', 'client'), path.join(HERE, 'app'), { recursive: true });

console.log('› Server bündeln …');
await build({
  entryPoints: [path.join(ROOT, 'server', 'index.ts')],
  outfile: path.join(HERE, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  tsconfig: path.join(ROOT, 'tsconfig.json'),
  // Optionale Pakete, die in der App nie gebraucht werden (Vite nur in der Entwicklung,
  // Redis nur für Server-Cluster) → durch leere Module ersetzen, damit die App eigenständig läuft.
  plugins: [{
    name: 'stub-optional',
    setup(b) {
      const re = /^(vite|uWebSockets\.js|@colyseus\/redis-driver|@colyseus\/redis-presence|@colyseus\/uwebsockets-transport)$/;
      b.onResolve({ filter: re }, (a) => ({ path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({
        contents: `const e = () => { throw new Error(${JSON.stringify('nicht verfügbar: ')} + ${JSON.stringify(a.path)}); }; module.exports = new Proxy({}, { get: (_, k) => k === '__esModule' ? false : k === 'then' ? undefined : e });`,
        loader: 'js',
      }));
    },
  }],
  // ws nutzt diese nur, wenn vorhanden
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'warning',
  define: { 'import.meta.url': '"file:///"' },
});
console.log('✔ Fertig: desktop/app + desktop/server.cjs');

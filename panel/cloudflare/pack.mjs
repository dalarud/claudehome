// Packar dist/ in i Workern (cloudflare/assets.gen.ts), så att inga separata
// filuppladdningar behövs. Körs av "npm run cf:deploy".
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../dist/', import.meta.url).pathname;
const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8',
};
const out = {};
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const ext = f.split('.').pop();
      if (f === '_headers' || f === '_redirects') continue;
      // Taligenkänningens motor (onnxruntime) hämtas från jsDelivr av transformers.js, inte härifrån.
      if (ext === 'wasm') continue;
      out['/' + relative(root, p)] = [TYPES[ext] ?? 'application/octet-stream', readFileSync(p).toString('base64')];
    }
  }
};
walk(root);
writeFileSync(new URL('./assets.gen.ts', import.meta.url), `// Genererad av pack.mjs. Ändra inte.\nexport const FILES: Record<string, [string, string]> = ${JSON.stringify(out)};\n`);
console.log(`Packade ${Object.keys(out).length} filer.`);

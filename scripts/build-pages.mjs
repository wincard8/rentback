import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const docsDir = path.join(root, 'docs');

await mkdir(docsDir, { recursive: true });

// Keep the README screenshot while replacing the previous Pages build.
for (const entry of await readdir(docsDir)) {
  if (entry === 'preview.png') continue;
  await rm(path.join(docsDir, entry), { recursive: true, force: true });
}

for (const entry of await readdir(distDir)) {
  await cp(path.join(distDir, entry), path.join(docsDir, entry), { recursive: true });
}

// Tell GitHub Pages not to run Jekyll on the built Vite site.
await writeFile(path.join(docsDir, '.nojekyll'), '\n');

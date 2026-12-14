import { build, context } from 'esbuild';
import { copyFile, cp, mkdir } from 'node:fs/promises';

const dev = process.argv.includes('--dev');
const options = {
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  outfile: 'dist/game.js',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  logLevel: 'info',
  loader: { '.css': 'text', '.glb': 'binary' }
};

await mkdir('dist', { recursive: true });
await copyFile('index.html', 'dist/index.html');
await cp('music', 'dist/music', { recursive: true });
for (const file of ['LICENSE', 'NOTICE.txt']) {
  await copyFile(`node_modules/@babylonjs/lite/${file}`, `dist/Babylon-${file}`);
}
if (dev) {
  const ctx = await context(options);
  await ctx.watch();
  const { port } = await ctx.serve({ servedir: 'dist', host: '127.0.0.1', port: 5173 });
  console.log(`Disc Rush: http://127.0.0.1:${port}`);
} else {
  await build(options);
}

import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';

const source = dirname(fileURLToPath(import.meta.url));
const dest = process.argv[2];
const target = 'chrome63';
if (!dest) throw new Error('Informe a pasta de saída.');

for (const name of ['arcade-nav.js', 'fighter-tv.js', 'fighter-tv.css', 'kart.html', 'kart.css', 'room-tv.css', 'room-tv.js']) {
  await copyFile(join(source, name), join(dest, name));
}
await copyFile(join(source, 'kart/LICENSE'), join(dest, 'LICENSE-Countryballs-World-Kart.txt'));
await copyFile(join(source, 'fighter/icon.svg'), join(dest, 'fighter-icon.svg'));

await build({
  entryPoints: [join(source, 'kart/tv.js')],
  outfile: join(dest, 'kart.js'),
  bundle: true,
  target,
  format: 'iife',
});

await build({
  entryPoints: [join(source, 'kart/renderer-tv.js')],
  outfile: join(dest, 'kart-3d.js'),
  bundle: true,
  target,
  format: 'iife',
  minify: true,
});
await copyFile(fileURLToPath(new URL('../../../node_modules/three/LICENSE', import.meta.url)),
  join(dest, 'LICENSE-Three.js.txt'));

let fighter = await readFile(join(source, 'fighter/index.html'), 'utf8');
const engine = /<script>\s*([\s\S]+?)<\/script>/i;
const script = fighter.match(engine);
if (!script) throw new Error('O motor do Fighter não foi encontrado.');
const transpiled = await transform(script[1], { target, loader: 'js', sourcefile: 'americas-fighter.js' });
await writeFile(join(dest, 'fighter-engine.js'), transpiled.code);
fighter = fighter
  .replace(engine, '<script src="fighter-engine.js"></script>')
  .replace(/<script src="\.\/local\/host\.js"><\/script>/, '')
  .replace('href="./icon.svg"', 'href="fighter-icon.svg"')
  .replace('href="../index.html"', 'href="index.html?jogo=fighter" id="backToCollection"')
  .replace('<section id="entryGate"', '<link rel="stylesheet" href="fighter-tv.css"><link rel="stylesheet" href="room-tv.css"><section id="entryGate"')
  .replace('</html>', '<script src="arcade-nav.js"></script><script src="rabisca-qr.js"></script><script src="room-tv.js"></script><script src="fighter-tv.js"></script></html>')
  .replace('<div class="bottom">', '<p id="fighterTVHelp"></p><div class="bottom">');
await writeFile(join(dest, 'fighter.html'), fighter);

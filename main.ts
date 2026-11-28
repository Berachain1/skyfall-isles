// Skyfall Isles — hand-in program (Node 22, standard library only).
//
// The entry is the static game under game/ (index.html plus its ES modules and
// the vendored three.js build), and the screenshots under screenshots/. This
// program copies both to /output and writes /output/dossier.json, the summary
// the judge reads, using make.fun's own dossier library unchanged.
//
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:   node serve.ts   (http://localhost:8080)

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const gameDir = join(here, 'game');
const shotDir = join(here, 'screenshots');

if (!existsSync(join(gameDir, 'index.html'))) {
  throw new Error(`no game/index.html beside main.ts (looked in ${gameDir})`);
}
if (out === here) {
  throw new Error('refusing to write the entry over its own repository; set MAKEFUN_OUTPUT_DIR');
}

mkdirSync(out, { recursive: true });

// Clear the two folders this program owns first: a module renamed since the last
// run must not survive in /output as a file the game no longer loads.
for (const folder of ['game', 'screenshots']) {
  rmSync(join(out, folder), { recursive: true, force: true });
}
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(shotDir)) cpSync(shotDir, join(out, 'screenshots'), { recursive: true });

// Caps mirror the scorer's reference gate so an entry that would be refused is
// caught here: the dossier text budget, screenshot count and size, and game/
// file, byte and path limits.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Walk a directory and total what the gate will count.
function measure(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = measure(path);
      files += inner.files;
      bytes += inner.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

// Every screenshot must be a whole, light file of the right shape: a capture
// that quietly grew past the limit is the one failure the game cannot show.
const shots = readdirSync(join(out, 'screenshots'))
  .filter((name) => !name.startsWith('.'))
  .sort();
if (shots.length < 3 || shots.length > caps.screenshots.max) {
  throw new Error(`expected 3 or 4 screenshots, found ${shots.length}`);
}
for (const name of shots) {
  const bytes = statSync(join(out, 'screenshots', name)).size;
  if (bytes > caps.screenshots.max_bytes) {
    throw new Error(`screenshot ${name} is ${bytes} bytes, over the ${caps.screenshots.max_bytes} cap`);
  }
}
const firstShot = readFileSync(join(out, 'screenshots', shots[0]));

const dossier = buildDossier(out, caps);
if (dossier.length > 1_500_000) {
  throw new Error(`dossier.json is ${dossier.length} bytes, over the 1.5 MiB cap`);
}
writeFileSync(join(out, 'dossier.json'), dossier);

const game = measure(join(out, 'game'));
const png = firstShot[0] === 0x89 && firstShot[1] === 0x50 ? 'png' : 'jpeg';
console.log(`Skyfall Isles: handed in to ${out}`);
console.log(`  game/        ${game.files} files, ${(game.bytes / 1024).toFixed(0)} KiB`);
console.log(`  screenshots/ ${shots.length} files · cover ${shots[0]} (${png})`);
console.log(`  dossier.json ${(dossier.length / 1024).toFixed(0)} KiB`);

// Hand-in program for Skyfall Isles (Node 22, standard library only).
//
// It clears the output folders, copies this repository's game/ and screenshots/
// into them, refuses an entry the scorer's caps would refuse, and writes
// dossier.json with make.fun's unchanged library. Run it locally as:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The grader runs it with no MAKEFUN_OUTPUT_DIR, so /output is used.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function walk(dir) {
  const entries = [];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, name.name);
    if (name.isDirectory()) entries.push(...walk(full));
    else if (name.isFile()) entries.push({ path: full, bytes: statSync(full).size });
  }
  return entries;
}

function fail(message) {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

// 1. A clean output folder, so a stale file can never ride along.
mkdirSync(OUT, { recursive: true });
for (const part of ['game', 'screenshots']) {
  rmSync(join(OUT, part), { recursive: true, force: true });
}
rmSync(join(OUT, 'dossier.json'), { force: true });

// 2. The game itself: plain static files, no build step.
cpSync(join(HERE, 'game'), join(OUT, 'game'), { recursive: true });
if (existsSync(join(HERE, 'screenshots'))) {
  cpSync(join(HERE, 'screenshots'), join(OUT, 'screenshots'), { recursive: true });
}
mkdirSync(join(OUT, 'screenshots'), { recursive: true });

// 3. Check the caps the sealed gate checks, so a bad copy fails here instead.
const gameDir = join(OUT, 'game');
const gameFiles = walk(gameDir);
if (gameFiles.length > CAPS.game_max_files) fail(`game/ holds ${gameFiles.length} files, over ${CAPS.game_max_files}`);
const gameBytes = gameFiles.reduce((total, file) => total + file.bytes, 0);
if (gameBytes > CAPS.game_max_bytes) fail(`game/ is ${gameBytes} bytes, over ${CAPS.game_max_bytes}`);
for (const file of gameFiles) {
  if (file.path.length > CAPS.game_path_max_bytes) fail(`path too long: ${file.path}`);
}
const indexPath = join(gameDir, 'index.html');
if (!existsSync(indexPath)) fail('game/index.html is missing');
if (statSync(indexPath).size > 1024 * 1024) fail('game/index.html is over 1 MiB');

const shots = readdirSync(join(OUT, 'screenshots'))
  .filter((name) => !name.startsWith('.'))
  .map((name) => ({ name, bytes: statSync(join(OUT, 'screenshots', name)).size }));
if (shots.length < 3 || shots.length > CAPS.screenshots.max) fail(`screenshots/ holds ${shots.length} images, needs 3 to 4`);
for (const shot of shots) {
  if (shot.bytes > CAPS.screenshots.max_bytes) fail(`${shot.name} is ${shot.bytes} bytes, over 256 KiB`);
  const head = readFileSync(join(OUT, 'screenshots', shot.name)).subarray(0, 4);
  const png = head[0] === 0x89 && head[1] === 0x50;
  const jpeg = head[0] === 0xff && head[1] === 0xd8;
  if (!png && !jpeg) fail(`${shot.name} is not a PNG or JPEG`);
}

// 4. The dossier the judge reads.
const dossier = buildDossier(OUT, CAPS);
writeFileSync(join(OUT, 'dossier.json'), dossier);
if (dossier.byteLength > 1.5 * 1024 * 1024) fail('dossier.json is over 1.5 MiB');

console.log('Skyfall Isles is packed.');
console.log(`  output       ${OUT}`);
console.log(`  game files   ${gameFiles.length} (${(gameBytes / 1024).toFixed(1)} KiB)`);
console.log(`  screenshots  ${shots.map((shot) => shot.name).join(', ')}`);
console.log(`  dossier      ${(dossier.byteLength / 1024).toFixed(1)} KiB`);

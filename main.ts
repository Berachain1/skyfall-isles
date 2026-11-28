// Skyfall Isles — hand-in program (Node 22, standard library only).
//
// The entry is the static game under game/ (index.html plus its ES modules and
// the vendored three.js build), and the screenshots under screenshots/. This
// program copies both to /output and writes /output/dossier.json, the summary
// the judge reads, using make.fun's own dossier library unchanged.
//
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:   node serve.ts   (http://localhost:8080)

import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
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

mkdirSync(out, { recursive: true });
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

const dossier = buildDossier(out, caps);
writeFileSync(join(out, 'dossier.json'), dossier);
console.log(`Skyfall Isles: wrote ${join(out, 'dossier.json')} (${dossier.length} bytes)`);
console.log(`game/ ${statSync(gameDir).size} bytes, screenshots/ ${existsSync(shotDir) ? 'present' : 'missing'}`);

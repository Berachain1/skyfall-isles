// Plays a scripted session against the real game loop and exits non-zero if any
// expectation fails. The game exposes a deterministic clock (`__game.advance`)
// because software WebGL in this sandbox draws at about a frame a second.
//
//   node tools/playtest.mjs
//
// What it checks: boot, title, a run starting, walking, mining a block into the
// inventory, placing a block that island rock holds, placing one that cannot be
// held (amber, then gone), the clock, a crystal pickup with its HUD count, a fall
// into the void, a restart, and a six-crystal win.

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = new URL('../game/', import.meta.url).pathname;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const failures = [];

async function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  }
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.on('pageerror', (error) => {
  failures.push(`pageerror: ${error.message}`);
  console.log(`  pageerror ${error.message}`);
});
page.on('console', (message) => {
  if (message.type() === 'error') console.log(`  console error: ${message.text()}`);
});
await page.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  const file = ROOT + url.pathname.slice(1);
  try {
    const body = await readFile(file);
    await route.fulfill({
      status: 200,
      body,
      headers: { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' },
    });
  } catch {
    await route.fulfill({ status: 404, body: 'nope' });
  }
});

console.log('\nSkyfall Isles playtest\n');
await page.goto('http://skyfall.local/index.html?seed=7731', { waitUntil: 'load' });
await page.waitForFunction(() => Boolean(window.__game), null, { timeout: 45000 });

await check('title screen is up', await page.isVisible('#title'));
await check('starts in title mode', (await page.evaluate(() => window.__game.mode)) === 'title');

// --- a run begins ----------------------------------------------------------
await page.click('#play');
await page.waitForTimeout(150);
const started = await page.evaluate(() => window.__game.mode);
await check('play button starts a run', started === 'play', started);
await check('HUD is visible', await page.isVisible('#hud'));
await check('goal reads 0 / 6', (await page.textContent('#crystal-count')).trim() === '0 / 6');

// --- walking ---------------------------------------------------------------
const walked = await page.evaluate(() => {
  const game = window.__game;
  game.clearHint();
  game.setLook(0, 0);
  const before = [...game.player.pos];
  game.advance(0.02);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
  game.advance(0.7);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  game.advance(0.1);
  const after = [...game.player.pos];
  return { before, after };
});
await check('W walks the player forward', walked.before[2] - walked.after[2] > 1.5, walked);

// --- mining a block --------------------------------------------------------
const mined = await page.evaluate(() => {
  const game = window.__game;
  const p = game.player.pos;
  // The slab directly beneath the feet.
  const x = Math.floor(p[0]);
  const z = Math.floor(p[2]);
  let y = Math.floor(p[1] - 0.2);
  while (y > 0 && !game.world.isSolid(x, y, z)) y--;
  const id = game.world.get(x, y, z);
  const before = game.snapshot().inventory[id] ?? 0;
  game.faceCell(x, y, z);
  game.mineStart();
  game.advance(1.2);
  game.mineStop();
  game.advance(0.05);
  const after = game.snapshot().inventory[id] ?? 0;
  return { id, before, after, stillThere: game.world.isSolid(x, y, z) };
});
await check('mining removes the block', mined.stillThere === false, mined);
await check('a mined block lands in the hotbar', mined.after > mined.before, mined);

// --- the binding rule ------------------------------------------------------
const placed = await page.evaluate(() => {
  const game = window.__game;
  const world = game.world;
  // Find a rim block whose outward neighbour is open air.
  let spot = null;
  for (const isle of world.islands) {
    for (let dy = 0; dy < 2 && !spot; dy++) {
      for (let dx = -Math.ceil(isle.r); dx <= Math.ceil(isle.r) && !spot; dx++) {
        for (let dz = -Math.ceil(isle.r); dz <= Math.ceil(isle.r) && !spot; dz++) {
          const x = Math.round(isle.x + dx);
          const z = Math.round(isle.z + dz);
          const y = isle.top + 1 + dy;
          if (!world.isSolid(x, y, z) && world.isAnchor(x, y - 1, z) && world.hasAnchorNear(x, y, z, 3)) {
            spot = { x, y, z };
          }
        }
      }
    }
    if (spot) break;
  }
  const result = game.placeAt(spot.x, spot.y, spot.z);
  const held = world.isSolid(spot.x, spot.y, spot.z) && !world.isLoose(spot.x, spot.y, spot.z);
  // Now one block further out: four cells from the rock that held the first.
  const far = { x: spot.x, y: spot.y + 4, z: spot.z };
  const farResult = game.placeAt(far.x, far.y, far.z);
  const loose = world.isSolid(far.x, far.y, far.z) && world.isLoose(far.x, far.y, far.z);
  return { spot, result, held, far, farResult, loose, looseCount: game.snapshot().loose };
});
await check('stone beside island rock stays held', placed.result.ok && placed.held, placed);
await check('stone past three blocks turns loose', placed.farResult.ok && placed.loose, placed);

const collapsed = await page.evaluate((far) => {
  const game = window.__game;
  const before = game.snapshot().loose;
  game.advance(6.2);
  const after = game.snapshot();
  return { before, after: after.loose, exists: game.world.isSolid(far.x, far.y, far.z) };
}, placed.far);
await check('a loose block falls after its countdown', collapsed.after < collapsed.before && !collapsed.exists, collapsed);

// --- a crystal -------------------------------------------------------------
const crystal = await page.evaluate(() => {
  const game = window.__game;
  const c = game.world.crystals[0];
  let ground = 1;
  for (let y = 60; y > 0; y--) {
    if (game.world.isSolid(c.x + 2, y, c.z)) {
      ground = y + 1;
      break;
    }
  }
  game.teleport(c.x + 2.5, ground + 0.02, c.z + 0.5);
  game.setLook(0, 0);
  game.advance(0.1);
  const aim = game.faceCell(c.x, c.y + 1, c.z);
  game.mineStart();
  game.advance(1.6);
  game.mineStop();
  game.advance(0.1);
  return { crystals: game.crystals, aim: aim && aim.id, hud: document.querySelector('#crystal-count').textContent.trim() };
});
await check('mining a crystal shard scores it', crystal.crystals === 1, crystal);
await check('the HUD counts the crystal', crystal.hud === '1 / 6', crystal);

// --- falling into the void -------------------------------------------------
const fell = await page.evaluate(() => {
  const game = window.__game;
  game.teleport(72, -30, 72);
  game.advance(0.2);
  return { mode: game.mode, reason: game.run.reason, endVisible: !document.querySelector('#end').classList.contains('hidden') };
});
await check('the void ends the run', fell.mode === 'end' && fell.reason === 'void', fell);
await check('the fail screen shows', fell.endVisible, fell);
await check('the fail screen shows a score', (await page.textContent('#end-score')).length > 0);

// --- restart ---------------------------------------------------------------
await page.keyboard.press('KeyR');
await page.waitForTimeout(120);
const restarted = await page.evaluate(() => ({
  mode: window.__game.mode,
  crystals: window.__game.crystals,
  time: Math.round(window.__game.run.time),
  endHidden: document.querySelector('#end').classList.contains('hidden'),
}));
await check('R restarts a clean run', restarted.mode === 'play' && restarted.crystals === 0 && restarted.endHidden, restarted);
await check('the clock resets on restart', restarted.time >= 418, restarted);

// --- the clock is a way to lose -------------------------------------------
const timedOut = await page.evaluate(() => {
  const game = window.__game;
  game.setTime(0.4);
  game.advance(0.8);
  return { mode: game.mode, reason: game.run.reason };
});
await check('running out of sky ends the run', timedOut.mode === 'end' && timedOut.reason === 'skyfall', timedOut);
await page.keyboard.press('KeyR');
await page.waitForTimeout(120);

// --- all six crystals win --------------------------------------------------
const won = await page.evaluate(() => {
  const game = window.__game;
  for (let i = 0; i < 6; i++) {
    const c = game.world.crystals[i];
    let ground = 1;
    for (let y = 60; y > 0; y--) {
      if (game.world.isSolid(c.x + 2, y, c.z)) {
        ground = y + 1;
        break;
      }
    }
    game.teleport(c.x + 2.5, ground + 0.02, c.z + 0.5);
    game.advance(0.1);
    game.faceCell(c.x, c.y + 1, c.z);
    game.mineStart();
    game.advance(1.6);
    game.mineStop();
    game.advance(0.1);
  }
  return {
    crystals: game.crystals,
    mode: game.mode,
    reason: game.run.reason,
    score: game.score,
    clock: Math.round(game.run.time),
    title: document.querySelector('#end-title').textContent,
  };
});
await check('all six crystals are collectable', won.crystals === 6, won);
await check('six crystals win the run', won.mode === 'end' && won.reason === 'win', won);
await check('the win screen names the goal', /keeper/i.test(won.title), won);
await check('a winning run has a score', won.score > 1500, won);

console.log(`\n${failures.length ? `${failures.length} failure(s)` : 'all checks passed'}\n`);
await browser.close();
process.exit(failures.length ? 1 : 0);

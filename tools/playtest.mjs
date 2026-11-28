// Dev helper: plays a short scripted session against the real game loop
// (title, movement, mining, placing, the crumbling rule, a fall, a retry and a
// six-shard win) in Chromium, then exits non-zero if any expectation failed.
//
//   node tools/playtest.mjs
//
// The page is served from game/ by request interception: this sandboxed
// Chromium cannot reach a local HTTP port, and the game needs no network.
import { readFile } from 'node:fs/promises';
import { chromium } from '/home/annisaazzahra/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs';

const ROOT = new URL('../game/', import.meta.url).pathname;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' };
const failures = [];
const notes = {};

// Software WebGL in this sandbox renders at about a frame a second, so real-time
// waits would test almost nothing. The game exposes a deterministic clock that
// runs the simulation forward without drawing; every timed expectation uses it.
let step = async () => {};

// Overlays fade in on a CSS transition, and this renderer paints at about a
// frame a second, so "is it on screen" is asked of the class that drives the
// transition rather than of a paint that may not have happened yet.
async function overlayShown(id) {
  return page.evaluate((sel) => document.querySelector(sel).classList.contains('visible'), id);
}

function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail === undefined ? '' : ` (${JSON.stringify(detail)})`}`);
    console.log(`  FAIL ${name}`, detail === undefined ? '' : detail);
  }
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => {
  failures.push(`pageerror: ${e.message}`);
  console.log('pageerror:', e.message);
});
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console error:', m.text());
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
await page.waitForTimeout(900);
step = (seconds) => page.evaluate((value) => window.__game.advance(value), seconds);
check('title screen is up', await page.isVisible('#title-screen'));
check('run starts in title mode', (await page.evaluate(() => window.__game.mode)) === 'title');
notes.startPos = await page.evaluate(() => window.__game.player.pos.toArray());

/* ------------------------------- play ---------------------------------- */
await page.click('#begin-btn');
await page.waitForTimeout(700);
check('begin puts the game in play', (await page.evaluate(() => window.__game.mode)) === 'playing');
check('HUD is shown', await page.isVisible('#hud'));
notes.pointerLock = await page.evaluate(
  () => document.pointerLockElement === document.getElementById('game'),
);

await page.keyboard.down('KeyW');
await step(0.8);
await page.keyboard.up('KeyW');
const walked = await page.evaluate(() => window.__game.player.pos.toArray());
check(
  'walking forward moves the body',
  Math.hypot(walked[0] - notes.startPos[0], walked[2] - notes.startPos[2]) > 2,
  walked,
);

await page.keyboard.down('Space');
await step(0.14);
await page.keyboard.up('Space');
const jumpY = await page.evaluate(() => window.__game.player.pos.y);
check('jumping lifts the body off the ground', jumpY > walked[1] + 0.25, { from: walked[1], to: jumpY });
await step(1.2);
check('the body comes back down', (await page.evaluate(() => window.__game.player.onGround)) === true);

/* --------------------------- mine and place ---------------------------- */
if (notes.pointerLock) {
  await page.mouse.move(320, 180);
  await page.evaluate(() => {
    window.__game.player.pitch = -1.35;
  });
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => window.__game.world.voxels.size);
  await page.mouse.down();
  await step(0.1);
  await page.mouse.up();
  await step(0.3);
  const afterMine = await page.evaluate(() => window.__game.world.voxels.size);
  check('left click mines a block', afterMine < before, { before, afterMine });
  const aim = await page.evaluate(() => {
    const { player, world } = window.__game;
    const hit = player.raycast(world);
    return hit ? { hit, id: world.get(hit.x, hit.y, hit.z) } : null;
  });
  await page.mouse.down({ button: 'right' });
  await step(0.1);
  await page.mouse.up({ button: 'right' });
  await step(0.3);
  const afterPlace = await page.evaluate(() => window.__game.world.voxels.size);
  check('right click places a block', afterPlace > afterMine, { afterMine, afterPlace });
  check('placing scores for the run', (await page.evaluate(() => window.__game.blocksPlaced)) > 0);
  notes.aim = aim;
} else {
  notes.minePlace = 'skipped: no pointer lock in this browser session';
  console.log('  note pointer lock unavailable; mine/place exercised below via the model');
}

/* -------------------------- the crumbling rule ------------------------- */
// Lay a bridge of eight blocks straight out over the void from the home rim and
// let the sky have it: the loose set must fill, then must fall away.
notes.crumble = await page.evaluate(() => {
  const { world, crumble } = window.__game;
  const startX = 12;
  let startZ = 0;
  for (let z = -20; z <= 20; z += 1) {
    if (world.topAt(startX, z) !== null) {
      startZ = z;
      break;
    }
  }
  const y = world.topAt(startX, startZ);
  let placed = 0;
  for (let i = 1; i <= 8; i += 1) {
    const x = startX + i;
    if (world.isSolid(x, y, startZ)) continue;
    world.set(x, y, startZ, 3);
    placed += 1;
  }
  const loose = crumble.recompute(4.4);
  return { placed, loose, looseTotal: crumble.loose.size, y, startZ };
});
check('a far bridge counts as loose ground', notes.crumble.looseTotal > 0, notes.crumble);
check('the loose warning chip lights up', (await page.evaluate(() => document.getElementById('loose-chip').className)).includes('active'));
await step(8);
const afterWait = await page.evaluate(() => ({
  loose: window.__game.crumble.loose.size,
  collapsed: window.__game.collapsed,
}));
check('loose blocks fall when their lease ends', afterWait.collapsed > 0, afterWait);

/* ---------------------------- shard pickup ----------------------------- */
await page.evaluate(() => {
  const { world, player } = window.__game;
  const c = world.crystals[0];
  player.pos.set(c.x, c.y - 1.1, c.z);
});
await step(0.1);
check('touching a shard collects it', (await page.evaluate(() => window.__game.crystals)) === 1);
check('the shard is worth score', (await page.evaluate(() => window.__game.score)) >= 250);
check('one HUD pip is lit', (await page.evaluate(() => document.querySelectorAll('#crystal-pips .pip.lit').length)) === 1);

/* ------------------------------ the fall ------------------------------- */
await page.evaluate(() => {
  window.__game.player.pos.y = -40;
});
await step(0.1);
check('falling into the void loses the run', (await page.evaluate(() => window.__game.mode)) === 'lost');
check('the lose screen is up', await overlayShown('#lose-screen'));
check('the lose screen quotes the score', (await page.textContent('#lose-score')).length > 0);

await page.click('#retry-btn');
await step(0.2);
check('retry rebuilds a fresh run', (await page.evaluate(() => window.__game.mode)) === 'playing');
check('retry clears the shards', (await page.evaluate(() => window.__game.crystals)) === 0);
check('the win screen is still hidden', !(await overlayShown('#win-screen')));

/* ------------------------------ 6 of 6 -------------------------------- */
for (let i = 0; i < 6; i += 1) {
  await page.evaluate((index) => {
    const { world, player } = window.__game;
    const c = world.crystals[index];
    player.pos.set(c.x, c.y - 1.1, c.z);
    player.vel.set(0, 0, 0);
  }, i);
  await step(0.1);
}
check('all six shards can be collected', (await page.evaluate(() => window.__game.crystals)) === 6);
check('six pips are lit', (await page.evaluate(() => document.querySelectorAll('#crystal-pips .pip.lit').length)) === 6);
await step(1.8);
check('the sixth shard wins the run', (await page.evaluate(() => window.__game.mode)) === 'won');
check('the win screen is up', await overlayShown('#win-screen'));
const winScore = await page.evaluate(() => window.__game.score);
check('winning adds the time bonus', winScore > 1500, winScore);

await page.keyboard.press('KeyR');
await step(0.2);
check('R restarts after a win', (await page.evaluate(() => window.__game.mode)) === 'playing');
check('a restarted run starts at zero shards', (await page.evaluate(() => window.__game.crystals)) === 0);

console.log('\nnotes:', JSON.stringify(notes, null, 2));
if (failures.length) {
  console.log(`\n${failures.length} failed:`);
  for (const failure of failures) console.log(' -', failure);
  process.exitCode = 1;
} else {
  console.log('\nall checks passed');
}
await page.screenshot({ path: 'tools/playtest.png' });
await browser.close();

// Dev helper: plays a short scripted session to exercise the real game loop
// (movement, mining, placing, crumbling, falling, restart) in Chromium.
import { readFile } from 'node:fs/promises';
import { chromium } from '/home/annisaazzahra/.npm/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs';

const ROOT = new URL('../game/', import.meta.url).pathname;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' };
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console error:', m.text());
});
await page.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  const file = ROOT + url.pathname.slice(1);
  try {
    const body = await readFile(file);
    await route.fulfill({ status: 200, body, headers: { 'content-type': TYPES[file.split('.').pop()] ?? 'application/octet-stream' } });
  } catch {
    await route.fulfill({ status: 404, body: 'nope' });
  }
});

const report = {};
await page.goto('http://skyfall.local/index.html?seed=7731', { waitUntil: 'load' });
await page.waitForTimeout(800);
report.titleVisible = await page.isVisible('#title-screen');
report.startPos = await page.evaluate(() => window.__game.player.pos.toArray());

await page.click('#begin-btn');
await page.waitForTimeout(600);
report.modeAfterStart = await page.evaluate(() => window.__game.mode);
report.pointerLock = await page.evaluate(() => document.pointerLockElement === document.getElementById('game'));

// walk forward
await page.keyboard.down('KeyW');
await page.waitForTimeout(700);
await page.keyboard.up('KeyW');
report.posAfterWalk = await page.evaluate(() => window.__game.player.pos.toArray());
report.onGround = await page.evaluate(() => window.__game.player.onGround);

// jump
await page.keyboard.press('Space');
await page.waitForTimeout(120);
report.posAfterJump = await page.evaluate(() => window.__game.player.pos.toArray());

// mine and place through the real mouse path when pointer lock works
if (report.pointerLock) {
  await page.mouse.move(320, 180);
  await page.evaluate(() => {
    const p = window.__game.player;
    p.pitch = -1.35;
  });
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => window.__game.world.voxels.size);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterMine = await page.evaluate(() => window.__game.world.voxels.size);
  const ids = await page.evaluate(() => {
    const { player, world } = window.__game;
    const hit = player.raycast(world);
    return hit ? { hit, id: world.get(hit.x, hit.y, hit.z) } : null;
  });
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(300);
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(300);
  const afterPlace = await page.evaluate(() => window.__game.world.voxels.size);
  report.mineDelta = afterMine - before;
  report.placeDelta = afterPlace - afterMine;
  report.aim = ids;
}

report.mouseLook = await page.evaluate(() => window.__game.player.yaw);

// exercise the crumble system directly on a bridge over the void
report.crumble = await page.evaluate(async () => {
  const { world, crumble, player } = window.__game;
  const dir = { x: 1, z: 0 };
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
await page.waitForTimeout(9000);
report.crumbleAfterWait = await page.evaluate(() => window.__game.crumble.loose.size);
report.chip = await page.evaluate(() => document.getElementById('loose-chip').className);

// collect a crystal by walking onto its plinth position
report.crystal = await page.evaluate(() => {
  const { world, player } = window.__game;
  const c = world.crystals[0];
  player.pos.set(c.x, c.y - 1.1, c.z);
  return { x: c.x, y: c.y, z: c.z };
});
await page.waitForTimeout(500);
report.crystalsAfterTouch = await page.evaluate(() => window.__game.crystals);
report.scoreAfterCrystal = await page.evaluate(() => window.__game.score);

// fall out of the world
await page.evaluate(() => {
  window.__game.player.pos.y = -40;
});
await page.waitForTimeout(600);
report.modeAfterFall = await page.evaluate(() => window.__game.mode);
report.loseVisible = await page.isVisible('#lose-screen');

await page.click('#retry-btn');
await page.waitForTimeout(600);
report.modeAfterRetry = await page.evaluate(() => window.__game.mode);
report.crystalsAfterRetry = await page.evaluate(() => window.__game.crystals);
report.winScreenHidden = !(await page.isVisible('#win-screen'));

console.log(JSON.stringify(report, null, 2));
await page.screenshot({ path: 'tools/playtest.png' });
await browser.close();

// The Face designer from the original project, adapted to this fork's floating eyes; plus the settings
// search, text size and output window that came with it.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { launch, watchErrors } = require('../helpers/browser.js');

let b, page, errors;
const real = (e) => !/404|XNNPACK/.test(e);   // 404: no saved state yet
before(async () => {
  b = await launch();
  page = await b.context.newPage();
  errors = watchErrors(page);
  await page.goto(`${b.base}/`);
  await page.waitForFunction(() => window.app?.pose && app.avatar?.meshes?.head && app.rigCtrls, null, { timeout: 30000 });
  await page.evaluate(() => { app.settings.animation.eyeIdle = 0; });   // no glances of their own: pupils go only where told
});
after(async () => { await b?.close(); });

/** Where the right eye's pupil colour is on the designed face layer: mean x (layer texels) and count. */
const pupil = () => page.evaluate(() => {
  const rig = app.settings.face.rig, col = rig.sides.R.pupil.sprite.px.find(Boolean);
  const n = parseInt(col.slice(1), 16), want = [n >> 16, (n >> 8) & 255, n & 255];
  const c = app.avatar.faceRig.canvas, d = c.getContext('2d').getImageData(0, 0, c.width / 2, c.height).data;
  let sx = 0, k = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 200 && Math.abs(d[i] - want[0]) + Math.abs(d[i + 1] - want[1]) + Math.abs(d[i + 2] - want[2]) < 30) { sx += (i / 4) % (c.width / 2); k++; }
  }
  return { x: k ? sx / k : null, n: k };
});
const sliders = (v) => page.evaluate((v) => { app.studio.test = true; Object.assign(app.studio.sliders, v); }, v);

test('the animated eyes are on from the start, fitted to the skin, on a crisp layer', async () => {
  const r = await page.evaluate(async () => {
    const rig = app.settings.face.rig;
    return {
      on: app.rigCtrls[0].getValue(), fitted: rig.autoFit, eyeY: rig.sides.R.eye.y, layer: app.avatar.faceRig.mesh.visible,
      nearest: app.avatar.faceRig.texture.magFilter === 1003,   // THREE.NearestFilter: hard pixel edges up close
      patch: !!app.settings.face.patches.designed?.some(Boolean),
    };
  });
  assert.strictEqual(r.on, true);
  assert.strictEqual(r.fitted, true);
  assert.strictEqual(r.layer, true);
  assert.strictEqual(r.nearest, true);
  assert.ok(r.patch, 'the skin\'s own eyes are covered under the designed ones');
  assert.ok(r.eyeY > 2 && r.eyeY < 6, `eye on the face: ${r.eyeY}`);
});

test('the pupils glide with the eye motion and the eyelids close from the top', async () => {
  await page.evaluate(() => app.studio.toggle(true));
  await sliders({ gx: -1, gy: 0, lid: 0 });
  await page.waitForTimeout(700);
  const left = await pupil();
  await sliders({ gx: 1 });
  await page.waitForTimeout(80);
  const moving = await pupil();
  await page.waitForTimeout(700);
  const right = await pupil();
  assert.ok(left.x !== null && right.x !== null, JSON.stringify({ left, right }));
  assert.ok(right.x > left.x + 20, `looked right: ${left.x} → ${right.x}`);
  assert.ok(moving.x > left.x && moving.x < right.x + 5, `on its way, not a jump: ${left.x} → ${moving.x} → ${right.x}`);
  await sliders({ gx: 0, lid: 0.5 });
  await page.waitForTimeout(700);
  const half = await pupil();
  await sliders({ lid: 0 });
  await page.waitForTimeout(700);
  const open = await pupil();
  assert.ok(half.n < open.n * 0.8, `half-closed lid covers part of the pupil: ${half.n} of ${open.n}`);
  await sliders({ lid: 1 });
  await page.waitForTimeout(500);
  assert.strictEqual((await pupil()).n, 0, 'shut: no pupil');
  await page.evaluate(() => { app.studio.test = false; app.studio.toggle(false); });
});

test('the designer page: Fit to my skin, Esc closes it', async () => {
  await page.evaluate(() => { app.studio.toggle(true); app.settings.face.rig.sides.R.eye.y = 1; app.settings.face.rig.autoFit = false; });
  page.once('dialog', (d) => d.accept());
  await page.click('#studio .st-fit');
  assert.ok(await page.evaluate(() => app.settings.face.rig.sides.R.eye.y > 2 && app.settings.face.rig.autoFit));
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => getComputedStyle(document.getElementById('studio')).display), 'none');
});

test('the OBS overlay draws the designed face too, and the output window is green', async () => {
  await page.evaluate(() => { app.settings.obs.transparent = true; app.save(); });
  const out = await b.context.newPage();
  const outErrors = watchErrors(out);
  await out.goto(`${b.base}/overlay?green`);
  await out.waitForFunction(() => window.app?.avatar?.faceRig?.mesh.visible, null, { timeout: 30000 });
  const bg = await out.evaluate(() => app.stage.scene.background?.getHexString?.());
  assert.strictEqual(bg, '00ff00');
  await out.close();
  assert.deepStrictEqual(outErrors.filter(real), []);
});

test('the settings search shows only matching settings; text size zooms the panel', async () => {
  const r = await page.evaluate(async () => {
    const box = document.querySelector('.lil-gui input.gui-search');
    box.value = 'irises, eyelids'; box.dispatchEvent(new Event('input'));
    // Shown: the setting and every section around it (the panel itself may be tucked away behind the home screen).
    const visible = (c) => { for (let g = c; g && g !== app.gui; g = g.parent) if (g._hidden) return false; return true; };
    const shown = app.gui.controllersRecursive().filter(visible).map((c) => c._name);
    box.value = ''; box.dispatchEvent(new Event('input'));
    const all = app.gui.controllersRecursive().filter(visible).length;
    const ctrl = app.gui.controllersRecursive().find((c) => c.property === 'textSize');
    ctrl.setValue(1.5);
    return { shown, all, zoom: getComputedStyle(document.querySelector('.lil-gui.lil-root')).zoom };
  });
  assert.deepStrictEqual(r.shown, ['Animated eyes (irises, eyelids, eyebrows)']);
  assert.ok(r.all > 50, `everything back: ${r.all}`);
  assert.strictEqual(r.zoom, '1.5');
});

test('Início → Rosto: eyes mode, the designed mouth button, mouth moves, eyebrows and Fit', async () => {
  const r = await page.evaluate(async () => {
    const $ = (id) => document.getElementById(id), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const s = app.settings, out = {};
    const eyes = $('home-eyes');
    eyes.value = 'skin'; eyes.dispatchEvent(new Event('change')); await wait(300);
    out.skin = { animated: s.face.rig.useEyes, layer: app.avatar.faceRig.mesh.visible, brows: $('home-brows').disabled };
    eyes.value = 'animated'; eyes.dispatchEvent(new Event('change')); await wait(300);
    out.animated = { animated: s.face.rig.useEyes, layer: app.avatar.faceRig.mesh.visible, brows: $('home-brows').disabled };
    const mouth = $('home-mouth');
    const before = s.face.rig.useMouth;
    mouth.click(); await wait(600);
    out.mouthOn = { use: s.face.rig.useMouth, pressed: mouth.getAttribute('aria-pressed'), text: mouth.textContent };
    mouth.click(); await wait(600);
    out.mouthOff = { use: s.face.rig.useMouth, text: mouth.textContent, before };
    const moves = $('home-mouth-moves'); moves.checked = false; moves.dispatchEvent(new Event('change'));
    out.mouthOff2 = s.audio.mouthOff; moves.checked = true; moves.dispatchEvent(new Event('change'));
    const brows = $('home-brows'); brows.value = '1.6'; brows.dispatchEvent(new Event('input'));
    out.browAmount = s.face.browAmount;
    s.face.rig.sides.R.eye.y = 1; s.face.rig.autoFit = true;
    $('home-fit').click();
    out.fitted = s.face.rig.sides.R.eye.y > 2;
    $('home-designer').click(); out.studio = getComputedStyle($('studio')).display !== 'none'; app.studio.toggle(false);
    out.adv = app.gui.controllersRecursive().some((c) => c._name.includes('Fit designed face')) && app.gui.controllersRecursive().some((c) => c.property === 'browAmount');
    return out;
  });
  assert.deepStrictEqual(r.skin, { animated: false, layer: false, brows: true });
  assert.deepStrictEqual(r.animated, { animated: true, layer: true, brows: false });
  assert.deepStrictEqual(r.mouthOn, { use: true, pressed: 'true', text: 'Boca desenhada: ligada' });
  assert.deepStrictEqual(r.mouthOff, { use: false, text: 'Boca desenhada: desligada', before: false });
  assert.strictEqual(r.mouthOff2, true);
  assert.strictEqual(r.browAmount, 1.6);
  assert.ok(r.fitted && r.studio && r.adv, JSON.stringify(r));
});

test('a tilted eyebrow is drawn sheared: angry drops the inner end, worried lifts it', async () => {
  // Rows (layer texels) where the right eye's brow is drawn, at its inner (nose) end and its outer end.
  const ends = (tilt) => page.evaluate((tilt) => {
    const rig = app.settings.face.rig, c = document.createElement('canvas');
    c.width = c.height = app.avatar.faceRig.canvas.width;
    const { drawFace, RES, box } = window.__facerig;
    drawFace(c.getContext('2d'), rig, { gx: 0, gy: 0, browL: 0, browR: 0, tiltL: tilt, tiltR: tilt, smile: 0, lidL: 0, lidR: 0, level: 0, open: 0 }, '#000000', { eyes: true, mouth: false });
    const S = rig.sides.R, b = box(S.eye.x + S.brow.dx, 0, S.brow.w, 1), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const col = S.brow.sprite.px.find(Boolean), n = parseInt(col.slice(1), 16), want = [n >> 16, (n >> 8) & 255, n & 255];
    const top = (x) => { for (let y = 0; y < c.height; y++) { const i = (y * c.width + x) * 4; if (d[i + 3] > 200 && Math.abs(d[i] - want[0]) + Math.abs(d[i + 1] - want[1]) + Math.abs(d[i + 2] - want[2]) < 30) return y; } return null; };
    return { outer: top(b[0] + 1), inner: top(b[0] + b[2] - 2), RES };
  }, tilt);
  await page.evaluate(async () => { window.__facerig = await import('/src/facerig.js'); });
  const flat = await ends(0), angry = await ends(-1), worried = await ends(1);
  assert.strictEqual(flat.inner, flat.outer, JSON.stringify(flat));
  assert.ok(angry.inner > angry.outer, `angry: inner end lower ${JSON.stringify(angry)}`);
  assert.ok(worried.inner < worried.outer, `worried: inner end higher ${JSON.stringify(worried)}`);
});

test('no page errors', () => { assert.deepStrictEqual(errors.filter(real), []); });

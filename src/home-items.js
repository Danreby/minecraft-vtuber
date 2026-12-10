// "Itens" step of the home screen: head accessories, the item shown in the closed hand,
// user PNGs and fine tuning. See items/ for how items are built and attached.
import { CATALOG, catalogItem } from './items/catalog.js';
import { voxelsFromLayers } from './items/voxels.js';
import { checkPngFile, decodePng, MAX_CUSTOM, MAX_PNG_SIDE } from './items/png.js';
import { removeCustom } from './settings.js';

const SLOT_NAMES = { topo: 'Topo da cabeça', rosto: 'Rosto', nuca: 'Nuca', mao: 'Mão' };

export const ITEMS_HTML = `
    <section class="home-step" data-step="items">
      <div class="home-step-head"><h2>Itens</h2><span class="home-state" id="home-items-state"></span></div>
      <div class="home-field">
        <span class="home-label" id="home-items-label">Na cabeça</span>
        <div class="home-items" id="home-items" role="group" aria-labelledby="home-items-label"></div>
      </div>
      <div class="home-field">
        <label for="home-hand-item">Na mão fechada</label>
        <div class="home-inline">
          <select id="home-hand-item"></select>
          <select id="home-hand-side" aria-label="Qual mão">
            <option value="right">Mão direita</option>
            <option value="left">Mão esquerda</option>
            <option value="both">As duas</option>
          </select>
        </div>
        <span class="home-state home-hand-state" id="home-hand-state" aria-live="polite"></span>
      </div>
      <div class="home-field">
        <label for="home-png-slot">Seu próprio item (PNG)</label>
        <div class="home-inline">
          <select id="home-png-slot">
            ${Object.entries(SLOT_NAMES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
          </select>
          <button type="button" id="home-png">Enviar PNG</button>
          <input type="file" id="home-png-file" accept="image/png" hidden>
        </div>
        <p class="home-note" id="home-png-note" role="status">Até ${MAX_PNG_SIDE}×${MAX_PNG_SIDE} pixels, com fundo transparente.</p>
      </div>
      <details class="home-adjust" id="home-adjust-box">
        <summary id="home-adjust">Ajuste fino</summary>
        <div class="home-adjust-body">
          <div class="home-field">
            <label for="home-adjust-item">Item</label>
            <select id="home-adjust-item"></select>
          </div>
          <div class="home-sliders">
            ${slider('x', 'Para os lados', -8, 8, 0.5)}
            ${slider('y', 'Altura', -8, 8, 0.5)}
            ${slider('z', 'Frente e trás', -8, 8, 0.5)}
            ${slider('rx', 'Inclinar', -180, 180, 5)}
            ${slider('ry', 'Girar', -180, 180, 5)}
            ${slider('rz', 'Tombar', -180, 180, 5)}
            ${slider('scale', 'Tamanho', 0.25, 3, 0.05)}
          </div>
          <div class="home-inline">
            <button type="button" id="home-adjust-reset">Voltar ao padrão</button>
            <button type="button" id="home-adjust-remove" hidden>Apagar este PNG</button>
          </div>
        </div>
      </details>
    </section>`;

function slider(key, label, min, max, step) {
  return `<div class="home-field home-slider">
              <label for="home-adjust-${key}">${label} <output id="home-adjust-${key}-out" for="home-adjust-${key}"></output></label>
              <input id="home-adjust-${key}" type="range" min="${min}" max="${max}" step="${step}">
            </div>`;
}

/** Front view of a voxel grid: the frontmost colour of each column, one pixel per cell. */
function gridThumb(grid) {
  const c = document.createElement('canvas');
  c.width = grid.w; c.height = grid.h;
  const g = c.getContext('2d');
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
    for (let z = grid.d - 1; z >= 0; z--) {
      const v = grid.cells[(y * grid.d + z) * grid.w + x];
      if (!v) continue;
      g.fillStyle = `#${(v - 1).toString(16).padStart(6, '0')}`;
      g.fillRect(x, grid.h - 1 - y, 1, 1);
      break;
    }
  }
  return c;
}

const thumbs = new Map();
function thumbFor(def) {
  if (def.png) {
    const img = new Image();
    img.src = def.png;
    img.alt = '';
    return img;
  }
  if (!thumbs.has(def.id)) thumbs.set(def.id, gridThumb(voxelsFromLayers(def.layers, def.palette)));
  const src = thumbs.get(def.id), c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

const DEFAULT_ADJUST = { pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 };

export function mountItems(app, root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const items = () => app.settings.items;
  const defOf = (id) => catalogItem(id) || items().custom.find((c) => c.id === id);
  let customKey = '';

  const commit = () => app.applyItems().then(refresh);

  // ---- Head accessories: one toggle tile per item (catalog, then user PNGs).
  function buildGrid() {
    const grid = $('home-items');
    grid.replaceChildren();
    const heads = [...CATALOG.filter((c) => c.slot !== 'mao'), ...items().custom.filter((c) => c.slot !== 'mao')];
    for (const def of heads) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'home-item';
      b.dataset.item = def.id;
      if (def.png) b.dataset.custom = '';
      b.setAttribute('aria-pressed', 'false');
      b.title = `${def.name} (${SLOT_NAMES[def.slot]})`;
      const name = document.createElement('span');
      name.textContent = def.name;
      b.append(thumbFor(def), name);
      b.addEventListener('click', () => {
        const it = items(), on = it.head.includes(def.id);
        it.head = on ? it.head.filter((h) => h !== def.id) : [...it.head, def.id];
        commit();
      });
      grid.append(b);
    }
    // Hand items: catalog + user PNGs for the hand.
    const hand = $('home-hand-item');
    hand.replaceChildren(new Option('Nenhum', ''));
    for (const def of [...CATALOG, ...items().custom].filter((c) => c.slot === 'mao')) hand.add(new Option(def.name, def.id));
    customKey = items().custom.map((c) => c.id).join();
  }

  $('home-hand-item').addEventListener('change', (e) => { items().hand = e.target.value || null; commit(); });
  $('home-hand-side').addEventListener('change', (e) => { items().handSide = e.target.value; commit(); });

  // ---- User PNGs
  const note = $('home-png-note'), defaultNote = note.textContent;
  const say = (text, err = false) => { note.textContent = text; note.classList.toggle('err', err); };
  $('home-png').addEventListener('click', () => $('home-png-file').click());
  $('home-png-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (items().custom.length >= MAX_CUSTOM) return say(`Você já tem ${MAX_CUSTOM} PNGs. Apague um no Ajuste fino para enviar outro.`, true);
    const bad = checkPngFile(file);
    if (bad === 'tipo') return say('Esse arquivo não é PNG. Salve a imagem como PNG e envie de novo.', true);
    if (bad === 'tamanho') return say('O arquivo passa de 16 KB. Use uma imagem menor, de até 32×32 pixels.', true);
    let png;
    try {
      png = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
    } catch { return say('Não consegui ler esse arquivo. Tente enviar de novo.', true); }
    try { await decodePng(png); } catch (err) { return say(`${err.message}. Reduza a imagem e envie de novo.`, true); }
    const slot = $('home-png-slot').value;
    const id = `png-${Date.now().toString(36)}`;
    const name = file.name.replace(/\.png$/i, '').slice(0, 40) || 'Meu item';
    const it = items();
    it.custom = [...it.custom, { id, name, slot, png }];
    if (slot === 'mao') it.hand = id; else it.head = [...it.head, id];
    say(`"${name}" adicionado em ${SLOT_NAMES[slot]}.`);
    setTimeout(() => say(defaultNote), 5000);
    await commit();
  });

  // ---- Fine tuning of one item at a time.
  const adjustSel = $('home-adjust-item');
  const keys = ['x', 'y', 'z', 'rx', 'ry', 'rz', 'scale'];
  const current = () => {
    const id = adjustSel.value, def = id && defOf(id);
    if (!def) return null;
    return { id, def, a: { ...DEFAULT_ADJUST, ...(def.adjust || {}), ...(items().adjust[id] || {}) } };
  };
  const fmt = (k, v) => (k === 'scale' ? `${Math.round(v * 100)}%` : k.startsWith('r') ? `${v}°` : String(v));
  function syncSliders() {
    const c = current();
    for (const k of keys) {
      const input = $(`home-adjust-${k}`);
      input.disabled = !c;
      if (!c) continue;
      const v = k === 'scale' ? c.a.scale : k.startsWith('r') ? c.a.rot['xyz'.indexOf(k[1])] : c.a.pos['xyz'.indexOf(k)];
      if (document.activeElement !== input) input.value = v;
      $(`home-adjust-${k}-out`).textContent = fmt(k, Number(input.value));
    }
    $('home-adjust-reset').disabled = !c;
    $('home-adjust-remove').hidden = !c?.def.png;
  }
  function fillAdjustList() {
    const it = items(), ids = [...it.head, ...(it.hand ? [it.hand] : [])];
    const keep = adjustSel.value;
    adjustSel.replaceChildren(...(ids.length ? ids.map((id) => new Option(defOf(id)?.name || id, id)) : [new Option('Ligue um item primeiro', '')]));
    adjustSel.value = ids.includes(keep) ? keep : (ids[0] || '');
    adjustSel.disabled = !ids.length;
  }
  adjustSel.addEventListener('change', syncSliders);
  let pending = 0;
  for (const k of keys) {
    $(`home-adjust-${k}`).addEventListener('input', () => {
      const c = current();
      if (!c) return;
      const v = (key) => Number($(`home-adjust-${key}`).value);
      items().adjust[c.id] = { pos: [v('x'), v('y'), v('z')], rot: [v('rx'), v('ry'), v('rz')], scale: v('scale') };
      $(`home-adjust-${k}-out`).textContent = fmt(k, v(k));
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => app.applyItems());   // at most once a frame while dragging
    });
  }
  $('home-adjust-reset').addEventListener('click', () => {
    const c = current();
    if (!c) return;
    delete items().adjust[c.id];
    commit().then(syncSliders);
  });
  $('home-adjust-remove').addEventListener('click', () => {
    const c = current();
    if (!c?.def.png) return;
    app.settings.items = removeCustom(items(), c.id);
    say(`"${c.def.name}" apagado.`);
    commit();
  });

  function setState(el, kind, text) {
    if (el.dataset.kind === kind && el.textContent === text) return;
    el.dataset.kind = kind;
    el.textContent = text;
  }

  function handState() {
    const it = items(), t = app.tracker;
    if (!it.hand) return ['off', 'Nenhum item na mão'];
    if (!t.running) return ['off', 'Ligue a câmera para usar'];
    if (!t.handsOn) return ['warn', 'Carregando o detector de mãos…'];
    const sides = it.handSide === 'both' ? ['left', 'right'] : [it.handSide];
    const h = app.pose?.hands;
    if (!h || !sides.some((s) => h[s]?.seen)) return ['warn', 'Mão fora da câmera'];
    return sides.some((s) => h[s].closed) ? ['ok', 'Mão fechada: item à mostra'] : ['off', 'Mão aberta'];
  }

  function refresh() {
    const it = items();
    if (customKey !== it.custom.map((c) => c.id).join()) buildGrid();
    for (const b of root.querySelectorAll('#home-items .home-item')) b.setAttribute('aria-pressed', String(it.head.includes(b.dataset.item)));
    const hand = $('home-hand-item'), side = $('home-hand-side');
    if (document.activeElement !== hand) hand.value = it.hand || '';
    if (document.activeElement !== side) side.value = it.handSide;
    side.disabled = !it.hand;
    const n = it.head.length + (it.hand ? 1 : 0);
    setState($('home-items-state'), n ? 'ok' : 'off', n ? `${n} ${n === 1 ? 'item' : 'itens'}` : 'Opcional');
    setState($('home-hand-state'), ...handState());
    const listKey = [...it.head, it.hand].join();
    if (listKey !== fillAdjustList.key) { fillAdjustList.key = listKey; fillAdjustList(); }
    syncSliders();
  }

  buildGrid();
  refresh();
  return { refresh };
}

// Tela Início: guided setup in Portuguese (skin, camera, mic, items, poses, Streamlabs) on the left.
// The full lil-gui panel is still there behind "Avançado". Never shown on /overlay.
import { FaceTracker } from './tracking.js';
import { Mic } from './audio.js';
import { ITEMS_HTML, mountItems } from './home-items.js';
import { POSES } from './poses.js';

/** The built-in poses' names on the Início screen. */
const POSE_NAMES = {
  wave: 'Acenar', behindHead: 'Susto', cheer: 'Comemorar', heart: 'Coração',
  think: 'Pensando', facepalm: 'Mão na testa', shrug: 'Sei lá', clap: 'Aplaudir',
  dab: 'Dab', dance: 'Dançar', flex: 'Muque', bow: 'Reverência',
};

/** Performance tiers: what each choice in the footer sets. */
export const PERF_TIERS = {
  leve:        { label: 'Leve',        perf: { cameraFps: 30, cameraRes: '480p', bodyEvery: 3, renderScale: 0.75, shadowSize: 1024 }, shadows: false, armsQuality: 'lite' },
  equilibrado: { label: 'Equilibrado', perf: { cameraFps: 30, cameraRes: '480p', bodyEvery: 2, renderScale: 1, shadowSize: 2048 }, shadows: true, armsQuality: 'lite' },
  qualidade:   { label: 'Qualidade',   perf: { cameraFps: 60, cameraRes: '720p', bodyEvery: 1, renderScale: 1, shadowSize: 2048 }, shadows: true, armsQuality: 'full' },
};

// Mic sensitivity 0..1 <-> the "talking" threshold in dB (more sensitive = lower threshold).
const LOUD_GAP_DB = 17;
const sensToDb = (v) => Math.round(-30 - 30 * v);
const dbToSens = (db) => Math.max(0, Math.min(1, (-30 - db) / 30));

const html = String.raw;

export function buildHome(app) {
  const s = app.settings;
  const root = document.createElement('aside');
  root.id = 'home';
  root.setAttribute('aria-label', 'Configuração');
  root.innerHTML = html`
    <div class="home-body">
    <header class="home-head">
      <h1 translate="no">Minecraft VTuber</h1>
      <p>Siga os passos de cima para baixo. A tecla H esconde tudo.</p>
    </header>

    <section class="home-step" data-step="skin">
      <div class="home-step-head"><h2>Skin</h2><span class="home-state" id="home-skin-state"></span></div>
      <div class="home-skin">
        <canvas id="home-face" width="8" height="8" aria-hidden="true"></canvas>
        <div class="home-field">
          <label for="home-username">Nome no Minecraft</label>
          <div class="home-inline">
            <input id="home-username" name="minecraft-username" type="text" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="ex.: Notch…">
            <button type="button" id="home-load">Carregar</button>
          </div>
        </div>
      </div>
      <button type="button" class="home-link" id="home-upload">Enviar um arquivo PNG</button>
    </section>

    <section class="home-step" data-step="camera">
      <div class="home-step-head"><h2>Câmera</h2><span class="home-state" id="home-cam-state"></span></div>
      <div class="home-field">
        <label for="home-cam">Qual câmera</label>
        <select id="home-cam"><option value="">Câmera padrão</option></select>
      </div>
      <div class="home-inline">
        <button type="button" id="home-cam-toggle" class="primary">Ligar câmera</button>
        <button type="button" id="home-calibrate">Calibrar</button>
      </div>
      <p class="home-note" id="home-cal-note" aria-live="polite">Calibre olhando reto para a câmera, com os olhos abertos.</p>
      <div id="home-preview-slot"></div>
      <div class="home-field">
        <label for="home-stability">Estabilidade <span class="home-hint">mais firme parado</span></label>
        <input id="home-stability" type="range" min="0" max="1" step="0.01">
      </div>
      <div class="home-field">
        <label for="home-response">Resposta <span class="home-hint">acompanha movimentos rápidos</span></label>
        <input id="home-response" type="range" min="0" max="1" step="0.01">
      </div>
    </section>

    <section class="home-step" data-step="mic">
      <div class="home-step-head"><h2>Microfone</h2><span class="home-state" id="home-mic-state"></span></div>
      <div class="home-field">
        <label for="home-mic">Qual microfone</label>
        <select id="home-mic"><option value="">Microfone padrão</option></select>
      </div>
      <button type="button" id="home-mic-toggle">Ligar microfone</button>
      <div id="home-meter-slot"></div>
      <div class="home-field">
        <label for="home-mic-sens">Sensibilidade <span class="home-hint">suba se a boca não abrir</span></label>
        <input id="home-mic-sens" type="range" min="0" max="1" step="0.01">
      </div>
    </section>

    <section class="home-step" data-step="face">
      <div class="home-step-head"><h2>Rosto</h2><span class="home-state" id="home-face-state"></span></div>
      <div class="home-field">
        <label for="home-eyes">Olhos</label>
        <select id="home-eyes">
          <option value="floating">Íris flutuantes</option>
          <option value="designed">Olhos desenhados</option>
          <option value="skin">Pixels da skin</option>
        </select>
      </div>
      <div class="home-inline home-wrap">
        <button type="button" id="home-mouth" aria-pressed="false">Boca desenhada: desligada</button>
        <label class="home-check"><input type="checkbox" id="home-mouth-moves"> A boca mexe quando eu falo</label>
      </div>
      <div class="home-field">
        <label for="home-brows">Sobrancelhas <span class="home-hint">só nos olhos desenhados</span></label>
        <input id="home-brows" type="range" min="0" max="2" step="0.05" aria-describedby="home-brows-note">
        <p class="home-note" id="home-brows-note">0 deixa paradas. Acima de 1 elas sobem, descem e se inclinam mais.</p>
      </div>
      <div class="home-inline home-wrap">
        <button type="button" id="home-fit">Ajustar à minha skin</button>
        <button type="button" id="home-designer">Editar rosto desenhado</button>
        <button type="button" id="home-painter">Pintar rostos</button>
      </div>
    </section>
${ITEMS_HTML}

    <section class="home-step" data-step="poses">
      <div class="home-step-head"><h2>Poses</h2><span class="home-state" id="home-pose-state"></span></div>
      <div class="home-poses" id="home-poses" role="group" aria-label="Poses prontas"></div>
      <p class="home-note">Clique de novo para soltar. No teclado, a tecla aparece no canto de cada botão.</p>
    </section>

    <section class="home-step" data-step="obs">
      <div class="home-step-head"><h2 translate="no">Streamlabs</h2><span class="home-state" id="home-obs-state"></span></div>
      <div class="home-field">
        <label for="home-url">Link do overlay</label>
        <div class="home-inline">
          <input id="home-url" name="overlay-url" type="text" readonly translate="no">
          <button type="button" id="home-copy">Copiar link</button>
        </div>
      </div>
      <ol class="home-howto">
        <li>No Streamlabs Desktop, clique em <b>+</b> em Fontes e escolha <b>Navegador</b>.</li>
        <li>Cole o link e use 1920 × 1080.</li>
        <li>Deixe desmarcado <b>Desligar a fonte quando não estiver visível</b>.</li>
      </ol>
      <p class="home-note">Esta janela precisa ficar aberta durante a live, mesmo minimizada.</p>
      <button type="button" class="home-link" id="home-output">Abrir janela de saída (fundo verde, para Discord ou Zoom)</button>
    </section>
    </div>

    <footer class="home-foot">
      <div class="home-field">
        <label for="home-tier">Desempenho</label>
        <select id="home-tier">
          ${Object.entries(PERF_TIERS).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('')}
          <option value="custom" hidden>Personalizado</option>
        </select>
      </div>
      <button type="button" id="home-advanced" aria-pressed="false" aria-controls="advanced-panel">Avançado</button>
      <label class="home-check"><input type="checkbox" id="home-perf-numbers"> Mostrar números de desempenho</label>
    </footer>`;
  document.body.appendChild(root);
  document.body.classList.add('has-home');

  const $ = (id) => root.querySelector(`#${id}`);
  // The webcam preview and the mouth meter live inside their steps here.
  $('home-preview-slot').appendChild(document.getElementById('preview'));
  $('home-meter-slot').appendChild(document.getElementById('mic'));
  const itemsStep = mountItems(app, root);

  // ---- Skin
  const username = $('home-username');
  username.value = s.skin.username || '';
  username.addEventListener('input', () => { s.skin.username = username.value.trim(); app.save(); app.refreshGui?.(); });
  username.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('home-load').click(); });
  $('home-load').addEventListener('click', async () => {
    if (!s.skin.username) { app.toast('Digite o nome no Minecraft primeiro', true); username.focus(); return; }
    await busy($('home-load'), 'Carregando…', () => app.loadUsername());
    refresh();
  });
  $('home-upload').addEventListener('click', () => app.pickSkinFile());

  // ---- Camera
  const camSelect = $('home-cam');
  camSelect.addEventListener('change', () => {
    s.tracking.deviceId = camSelect.value; app.save(); app.refreshGui?.();
    if (app.tracker.running) app.startCamera().then(refresh);
  });
  $('home-cam-toggle').addEventListener('click', async () => {
    if (app.tracker.running) app.stopCamera();
    else await busy($('home-cam-toggle'), 'Ligando…', () => app.startCamera());
    refresh();
    listDevices();
  });
  $('home-calibrate').addEventListener('click', () => countdownCalibrate());
  bindRange($('home-stability'), () => s.tracking.stability, (v) => { s.tracking.stability = v; });
  bindRange($('home-response'), () => s.tracking.response, (v) => { s.tracking.response = v; });

  // ---- Mic
  const micSelect = $('home-mic');
  micSelect.addEventListener('change', () => {
    s.audio.deviceId = micSelect.value; app.save(); app.refreshGui?.();
    if (app.mic.running) app.startMic().then(refresh);
  });
  $('home-mic-toggle').addEventListener('click', async () => {
    if (app.mic.running) app.stopMic();
    else await busy($('home-mic-toggle'), 'Ligando…', () => app.startMic());
    refresh();
    listDevices();
  });
  bindRange($('home-mic-sens'), () => dbToSens(s.audio.quietDb), (v) => {
    s.audio.quietDb = sensToDb(v);
    s.audio.loudDb = s.audio.quietDb + LOUD_GAP_DB;
  });

  // ---- Face: which eyes, the designed mouth, how much the eyebrows move, and the face tools.
  const eyesSelect = $('home-eyes');
  const eyesMode = () => (s.face.rig.useEyes ? 'designed' : s.model.floatingEyes ? 'floating' : 'skin');
  eyesSelect.addEventListener('change', () => {
    const v = eyesSelect.value, floating = v !== 'skin';
    s.face.rig.useEyes = v === 'designed';
    if (s.model.floatingEyes !== floating) { s.model.floatingEyes = floating; app.rebuildModel(); }
    app.designedFaceToggled(); app.refreshGui?.(); refresh();
  });
  $('home-mouth').addEventListener('click', () => {
    s.face.rig.useMouth = !s.face.rig.useMouth;
    app.designedFaceToggled(); app.refreshGui?.(); refresh();
  });
  $('home-mouth-moves').addEventListener('change', (e) => { s.audio.mouthOff = !e.target.checked; app.save(); app.refreshGui?.(); refresh(); });
  bindRange($('home-brows'), () => s.face.browAmount ?? 1, (v) => { s.face.browAmount = v; });
  $('home-fit').addEventListener('click', () => {
    if (!s.face.rig.autoFit && !confirm('Trocar o rosto desenhado por um feito a partir da sua skin? O que você editou à mão será perdido.')) return;
    if (app.fitDesignedFace(true)) app.toast('Rosto desenhado ajustado à skin');
  });
  $('home-designer').addEventListener('click', () => app.studio.toggle(true));
  $('home-painter').addEventListener('click', () => app.editor.toggle(true));

  // ---- Streamlabs
  $('home-url').value = app.overlayUrl;
  $('home-url').addEventListener('focus', (e) => e.target.select());
  $('home-copy').addEventListener('click', async () => {
    await app.copyOverlayUrl();
    const b = $('home-copy');
    b.textContent = 'Copiado';
    setTimeout(() => { b.textContent = 'Copiar link'; }, 1600);
  });

  $('home-output').addEventListener('click', () => window.open('/overlay?green', 'output', 'width=1280,height=720'));

  // ---- Footer
  const tier = $('home-tier');
  tier.addEventListener('change', () => applyTier(tier.value));
  $('home-advanced').addEventListener('click', () => app.showAdvanced(!app.advancedVisible));
  $('home-perf-numbers').addEventListener('change', (e) => { s.perf.showFps = e.target.checked; app.applyPerf(); app.save(); app.refreshGui?.(); });

  function bindRange(input, get, set) {
    input.value = get();
    input.addEventListener('input', () => { set(Number(input.value)); app.save(); app.refreshGui?.(); });
    input._sync = () => { if (document.activeElement !== input) input.value = get(); };
  }

  async function busy(button, text, fn) {
    const old = button.textContent;
    button.disabled = true; button.textContent = text;
    try { return await fn(); } finally { button.disabled = false; button.textContent = old; }
  }

  let counting = false;
  async function countdownCalibrate() {
    if (counting || !app.tracker.running) return;
    counting = true;
    const note = $('home-cal-note'), btn = $('home-calibrate');
    btn.disabled = true;
    for (const n of [3, 2, 1]) {
      note.textContent = `Olhe para a câmera com os olhos abertos… ${n}`;
      await new Promise((r) => setTimeout(r, 1000));
    }
    const ok = app.calibrate();
    note.textContent = ok ? 'Pronto. Essa é a sua posição neutra.' : 'Não achei seu rosto. Fique de frente para a câmera e tente de novo.';
    counting = false;
    refresh();
  }

  function applyTier(key) {
    const t = PERF_TIERS[key];
    if (!t) return;
    const camChanged = s.perf.cameraFps !== t.perf.cameraFps || s.perf.cameraRes !== t.perf.cameraRes;
    Object.assign(s.perf, t.perf, { tier: key });
    s.lighting.shadows = t.shadows;
    s.arms.quality = t.armsQuality;
    app.applyPerf(); app.applyLighting(); app.applyArms(); app.save(); app.refreshGui?.();
    if (camChanged && app.tracker.running) app.startCamera();
    app.toast(`Desempenho: ${t.label}`);
  }

  async function listDevices() {
    // Labels come from the system, so they are set as text, never as HTML.
    const fill = (select, devices, fallback, noun, current) => {
      select.replaceChildren(new Option(fallback, ''));
      devices.filter((d) => d.deviceId).forEach((d, i) => select.add(new Option(d.label || `${noun} ${i + 1}`, d.deviceId)));
      select.value = [...select.options].some((o) => o.value === current) ? current : '';
    };
    try {
      fill(camSelect, await FaceTracker.cameras(), 'Câmera padrão', 'Câmera', s.tracking.deviceId);
      fill(micSelect, await Mic.devices(), 'Microfone padrão', 'Microfone', s.audio.deviceId);
    } catch (e) { console.warn(e); }
  }

  function drawFace() {
    const skin = app.skin, c = $('home-face');
    if (!skin?.canvas || skin === drawFace.last) return;
    drawFace.last = skin;
    const g = c.getContext('2d'), k = skin.scale || 1;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 8, 8);
    g.drawImage(skin.canvas, 8 * k, 8 * k, 8 * k, 8 * k, 0, 0, 8, 8);      // face
    g.drawImage(skin.canvas, 40 * k, 8 * k, 8 * k, 8 * k, 0, 0, 8, 8);     // hat layer
  }

  function setState(id, kind, text) {
    const el = $(id);
    if (el.dataset.kind === kind && el.textContent === text) return;
    el.dataset.kind = kind;   // off | ok | warn | err
    el.textContent = text;
  }

  // ---- Poses: one button per built-in pose; the avatar holds it until pressed again.
  const poseList = $('home-poses');
  poseList.innerHTML = POSES.map((p) => `<button type="button" class="home-pose" data-pose="${p.id}" aria-pressed="false"><span>${POSE_NAMES[p.id] || p.short}</span><kbd></kbd></button>`).join('');
  poseList.addEventListener('click', (e) => { const id = e.target.closest('[data-pose]')?.dataset.pose; if (id) app.togglePose(id); });
  const drawPoses = () => {
    for (const b of poseList.children) {
      const on = app.poses.active === b.dataset.pose, key = s.poses.keys[b.dataset.pose];
      b.setAttribute('aria-pressed', String(on));
      const k = b.querySelector('kbd');
      if (k.textContent !== (key || '').toUpperCase()) k.textContent = (key || '').toUpperCase();
    }
    const active = POSES.find((p) => p.id === app.poses.active);
    setState('home-pose-state', active ? 'ok' : 'off', active ? POSE_NAMES[active.id] || active.short : 'Nenhuma');
  };
  app.homePoses = drawPoses;

  function refresh() {
    itemsStep.refresh();
    drawPoses();
    drawFace();
    const custom = !!(app.skin && localStorage.getItem('mcvt.skin.v1'));
    setState('home-skin-state', custom ? 'ok' : 'off', custom ? 'Carregada' : 'Skin padrão');

    const t = app.tracker, camOn = t.running;
    const statusErr = document.getElementById('status')?.classList.contains('err') && !camOn;
    setState('home-cam-state', statusErr ? 'err' : !camOn ? 'off' : t.raw ? 'ok' : 'warn',
      statusErr ? 'Erro' : !camOn ? 'Desligada' : t.raw ? 'Rastreando' : 'Procurando rosto');
    $('home-cam-toggle').textContent = camOn ? 'Desligar câmera' : 'Ligar câmera';
    $('home-cam-toggle').classList.toggle('primary', !camOn);
    if (!counting) $('home-calibrate').disabled = !camOn || !t.raw;

    const micOn = app.mic.running;
    setState('home-mic-state', micOn ? 'ok' : 'off', micOn ? 'Ligado' : 'Opcional');
    $('home-mic-toggle').textContent = micOn ? 'Desligar microfone' : 'Ligar microfone';

    const rig = s.face.rig;
    if (document.activeElement !== eyesSelect) eyesSelect.value = eyesMode();
    const mouthBtn = $('home-mouth'), mouthText = `Boca desenhada: ${rig.useMouth ? 'ligada' : 'desligada'}`;
    if (mouthBtn.textContent !== mouthText) { mouthBtn.textContent = mouthText; mouthBtn.setAttribute('aria-pressed', String(!!rig.useMouth)); }
    $('home-mouth-moves').checked = !s.audio.mouthOff;
    $('home-brows').disabled = !rig.useEyes;
    const faceText = { designed: 'Olhos desenhados', floating: 'Íris flutuantes', skin: 'Pixels da skin' }[eyesMode()];
    setState('home-face-state', rig.useEyes || rig.useMouth ? 'ok' : 'off', faceText);

    const linked = app.link?.connected;
    setState('home-obs-state', !linked ? 'err' : app.overlays ? 'ok' : 'off',
      !linked ? 'Servidor fora do ar' : app.overlays ? 'Streamlabs conectado' : 'Aguardando o Streamlabs…');

    tier.value = PERF_TIERS[s.perf.tier] ? s.perf.tier : 'custom';
    for (const r of root.querySelectorAll('input[type=range]')) r._sync?.();
    $('home-advanced').setAttribute('aria-pressed', String(!!app.advancedVisible));
    $('home-perf-numbers').checked = !!s.perf.showFps;
  }

  listDevices();
  refresh();
  setInterval(refresh, 500);   // cheap: only touches the DOM when something changed
  return { refresh };
}

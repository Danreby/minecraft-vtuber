// Tela Início: guided setup in Portuguese (skin, camera, mic, items, poses, Streamlabs) on the left.
// The full lil-gui panel is still there behind "Avançado". Never shown on /overlay.
import { FaceTracker } from './tracking.js';
import { Mic } from './audio.js';
import { ITEMS_HTML, mountItems } from './home-items.js';
import { POSES } from './poses.js';
import { ALERTS, thanks } from './reactions.js';
import { ACTIONS, COMMANDS, channelName } from './chat.js';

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
          <option value="animated">Animados (íris, pálpebras e sobrancelhas)</option>
          <option value="skin">Pixels da skin (pulam um pixel ao olhar)</option>
        </select>
      </div>
      <div class="home-inline home-wrap">
        <button type="button" id="home-mouth" aria-pressed="false">Boca desenhada: desligada</button>
        <label class="home-check"><input type="checkbox" id="home-mouth-moves"> A boca mexe quando eu falo</label>
      </div>
      <div class="home-field">
        <label for="home-brows">Sobrancelhas <span class="home-hint">só nos olhos animados</span></label>
        <input id="home-brows" type="range" min="0" max="2" step="0.05" aria-describedby="home-brows-note">
        <p class="home-note" id="home-brows-note">0 deixa paradas. Acima de 1 elas sobem, descem e se inclinam mais.</p>
      </div>
      <div class="home-inline home-wrap">
        <button type="button" id="home-fit">Ajustar à minha skin</button>
        <button type="button" id="home-designer">Editar olhos e boca</button>
        <button type="button" id="home-painter">Pintar rostos</button>
      </div>
    </section>
${ITEMS_HTML}

    <section class="home-step" data-step="poses">
      <div class="home-step-head"><h2>Poses</h2><span class="home-state" id="home-pose-state"></span></div>
      <div class="home-poses" id="home-poses" role="group" aria-label="Poses prontas"></div>
      <p class="home-note">Cada pose toca uma vez e termina sozinha. Clique de novo para parar antes. No teclado, a tecla aparece no canto de cada botão.</p>
      <label class="home-check" id="home-global-row" hidden><input type="checkbox" id="home-global" aria-describedby="home-global-note"> Atalhos durante o jogo</label>
      <p class="home-note" id="home-global-note" hidden>Ctrl+Alt com a tecla da pose funciona com qualquer programa na frente. Ctrl+Alt+B é o Já volto e Ctrl+Alt+C calibra. No Stream Deck, use uma ação de tecla de atalho.</p>
      <div class="home-field">
        <label for="home-action">Link para Stream Deck e outros programas</label>
        <div class="home-inline">
          <select id="home-action">${Object.entries(ACTIONS).map(([id, name]) => `<option value="${name}">${POSE_NAMES[id] || { away: 'Já volto', calibrate: 'Calibrar' }[id]}</option>`).join('')}</select>
          <button type="button" id="home-action-copy">Copiar link</button>
        </div>
        <p class="home-note">Quando o programa abre o link, o modelo faz a ação. No Stream Deck, use Site com a opção de abrir em segundo plano.</p>
      </div>
    </section>

    <section class="home-step" data-step="away">
      <div class="home-step-head"><h2>Já volto</h2><span class="home-state" id="home-away-state"></span></div>
      <p class="home-note">O modelo dorme em pé, de boca fechada, enquanto você sai. A tecla B liga e desliga.</p>
      <div class="home-inline"><button type="button" id="home-away" aria-pressed="false">Já volto</button></div>
      <div class="home-field">
        <label for="home-away-text">Balão enquanto dorme</label>
        <input id="home-away-text" type="text" maxlength="60" placeholder="Sem balão" autocomplete="off">
      </div>
      <div class="home-field">
        <label for="home-away-after">Dormir sozinho quando eu sair da câmera</label>
        <select id="home-away-after">
          <option value="0">Nunca</option>
          <option value="10">Depois de 10 segundos</option>
          <option value="30">Depois de 30 segundos</option>
          <option value="60">Depois de 1 minuto</option>
          <option value="120">Depois de 2 minutos</option>
        </select>
      </div>
    </section>

    <section class="home-step" data-step="obs">
      <div class="home-step-head"><h2 translate="no">Streamlabs</h2><span class="home-state" id="home-obs-state"></span></div>
      <div class="home-pair">
        <div class="home-field">
          <label for="home-frame">Enquadramento</label>
          <select id="home-frame">
            <option value="">Igual a esta janela</option>
            <option value="head">Rosto</option>
            <option value="upper">Meio corpo</option>
            <option value="full">Corpo inteiro</option>
          </select>
        </div>
        <div class="home-field">
          <label for="home-turn">Virado para</label>
          <select id="home-turn">
            <option value="">Frente</option>
            <option value="left">Esquerda</option>
            <option value="right">Direita</option>
          </select>
        </div>
      </div>
      <p class="home-note" id="home-frame-note">Dá para usar um link diferente em cada cena, como rosto no jogo e corpo inteiro na conversa.</p>
      <div class="home-field">
        <label for="home-url">Link do overlay</label>
        <div class="home-inline">
          <input id="home-url" name="overlay-url" type="text" readonly translate="no">
          <button type="button" id="home-copy">Copiar link</button>
        </div>
      </div>
      <ol class="home-howto">
        <li>No Streamlabs Desktop, clique em <b>+</b> em Fontes e escolha <b>Navegador</b>.</li>
        <li>Cole o link e use 1920 × 1080. Para um movimento mais suave, use FPS personalizado em 60.</li>
        <li>Deixe desmarcado <b>Desligar a fonte quando não estiver visível</b>.</li>
      </ol>
      <p class="home-note">Esta janela precisa ficar aberta durante a live, mesmo minimizada.</p>
      <button type="button" class="home-link" id="home-output">Abrir janela de saída (fundo verde, para Discord ou Zoom)</button>
    </section>

    <section class="home-step" data-step="alerts">
      <div class="home-step-head"><h2>Alertas</h2><span class="home-state" id="home-alerts-state"></span></div>
      <p class="home-note">O modelo faz uma pose e agradece num balão quando alguém segue, se inscreve, doa, manda bits ou faz raid.</p>
      <form class="home-field" id="home-token-form">
        <label for="home-token">Token do Streamlabs</label>
        <div class="home-inline">
          <input id="home-token" type="password" autocomplete="off" spellcheck="false" aria-describedby="home-token-note">
          <button type="submit">Conectar</button>
        </div>
        <p class="home-note" id="home-token-note">Em <a href="https://streamlabs.com/dashboard#/settings/api-settings" target="_blank" rel="noopener noreferrer">streamlabs.com, API Settings</a>, abra API Tokens e copie <b translate="no">Your Socket API Token</b>. Ele é como uma senha: não mostre na live. Fica só neste computador.</p>
      </form>
      <button type="button" class="home-link" id="home-token-forget" hidden>Desconectar e apagar o token</button>
      <label class="home-check"><input type="checkbox" id="home-react"> Reagir aos alertas</label>
      <label class="home-check"><input type="checkbox" id="home-bubble"> Agradecer num balão com o nome da pessoa</label>
      <div class="home-field">
        <label for="home-react-seconds">Duração de cada reação <span class="home-hint" id="home-react-time"></span></label>
        <input id="home-react-seconds" type="range" min="2" max="15" step="1">
      </div>
      <div class="home-alerts" role="group" aria-label="Pose de cada alerta">
        ${ALERTS.map((a) => `<label for="home-alert-${a.kind}">${a.label}</label>
        <select id="home-alert-${a.kind}" data-alert="${a.kind}"><option value="">Sem pose</option>${POSES.map((p) => `<option value="${p.id}">${POSE_NAMES[p.id] || p.short}</option>`).join('')}</select>
        <button type="button" data-test="${a.kind}" aria-label="Testar ${a.label}">Testar</button>`).join('')}
      </div>
      <p class="home-note">Os testes também aparecem no Streamlabs. A mensagem que a pessoa escreveu nunca aparece no balão.</p>
      <details class="home-adjust">
        <summary>Escrever meus textos</summary>
        <div class="home-adjust-body">
        <p class="home-note">Use <b>{nome}</b>, <b>{valor}</b> e <b>{quantidade}</b>. Em branco, vale o texto de exemplo.</p>
        ${ALERTS.map((a) => `<div class="home-field"><label for="home-text-${a.kind}">${a.label}</label>
        <input id="home-text-${a.kind}" data-text="${a.kind}" type="text" maxlength="80" autocomplete="off" placeholder="${thanks({ ...a.sample, kind: a.kind, name: '{nome}', amount: a.sample.amount && '{valor}', count: a.sample.count && '{quantidade}' })}"></div>`).join('')}
        </div>
      </details>
    </section>

    <section class="home-step" data-step="chat">
      <div class="home-step-head"><h2>Chat</h2><span class="home-state" id="home-chat-state"></span></div>
      <p class="home-note">Quem está assistindo digita um comando no chat da Twitch e o modelo faz a pose. Não precisa de senha nem token.</p>
      <form class="home-field" id="home-chat-form">
        <label for="home-channel">Seu canal da Twitch</label>
        <div class="home-inline">
          <input id="home-channel" type="text" autocomplete="off" spellcheck="false" placeholder="twitch.tv/seucanal">
          <button type="submit" id="home-chat-toggle">Conectar</button>
        </div>
      </form>
      <div class="home-field">
        <label for="home-chat-wait">Espera entre dois comandos</label>
        <select id="home-chat-wait">
          <option value="5">5 segundos</option>
          <option value="10">10 segundos</option>
          <option value="30">30 segundos</option>
          <option value="60">1 minuto</option>
        </select>
      </div>
      <p class="home-note" id="home-commands" translate="no">${Object.values(COMMANDS).map((c) => `!${c}`).join(' ')}</p>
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
  const eyesMode = () => (s.face.rig.useEyes ? 'animated' : 'skin');
  eyesSelect.addEventListener('change', () => {
    s.face.rig.useEyes = eyesSelect.value === 'animated';
    app.designedFaceToggled(); app.refreshGui?.(); refresh();
  });
  $('home-mouth').addEventListener('click', () => {
    s.face.rig.useMouth = !s.face.rig.useMouth;
    app.designedFaceToggled(); app.refreshGui?.(); refresh();
  });
  $('home-mouth-moves').addEventListener('change', (e) => { s.audio.mouthOff = !e.target.checked; app.save(); app.refreshGui?.(); refresh(); });
  bindRange($('home-brows'), () => s.face.browAmount ?? 1, (v) => { s.face.browAmount = v; });
  $('home-fit').addEventListener('click', () => {
    if (!s.face.rig.autoFit && !confirm('Refazer os olhos e a boca a partir da sua skin? O que você editou à mão será perdido.')) return;
    if (app.fitDesignedFace(true)) app.toast('Olhos e boca ajustados à skin');
  });
  $('home-designer').addEventListener('click', () => app.studio.toggle(true));
  $('home-painter').addEventListener('click', () => app.editor.toggle(true));

  // ---- Já volto and the shortcuts that work during a game (desktop app only)
  $('home-away').addEventListener('click', () => { app.setAway(!app.away); refresh(); });
  $('home-away-text').addEventListener('input', (e) => { s.stream.awayText = e.target.value; app.save(); });
  $('home-away-after').addEventListener('change', (e) => { s.stream.awayAfter = Number(e.target.value); app.save(); });
  $('home-global-row').hidden = $('home-global-note').hidden = !window.desktop?.setHotkeys;
  $('home-global').addEventListener('change', (e) => { s.stream.globalKeys = e.target.checked; app.save(); });

  $('home-action-copy').addEventListener('click', () => app.copyLink(`${location.origin}/api/acao/${$('home-action').value}`, 'Cole na ação do outro programa.'));

  // ---- Chat commands
  $('home-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const field = $('home-channel'), name = s.stream.chatChannel ? '' : channelName(field.value);
    if (!s.stream.chatChannel && !name) { app.toast('Digite o nome do canal, como aparece depois de twitch.tv/', true); return field.focus(); }
    s.stream.chatChannel = name;
    app.save(); refresh();
  });
  $('home-chat-wait').addEventListener('change', (e) => { s.stream.chatWait = Number(e.target.value); app.save(); });

  // ---- Streamlabs alerts
  for (const f of root.querySelectorAll('[data-text]')) f.addEventListener('input', () => { s.stream.texts[f.dataset.text] = f.value; app.save(); });
  const saveToken = async (method, token) => {
    try {
      const r = await fetch('/api/streamlabs', { method, body: token && JSON.stringify({ token }) });
      if (r.status === 400) return app.toast('Isso não parece um token. Copie de novo no Streamlabs, sem espaços no meio.', true);
      if (!r.ok) throw new Error(r.status);
    } catch { app.toast('Não consegui salvar o token. Feche e abra o app e tente de novo.', true); }
  };
  $('home-token-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = $('home-token').value.trim();
    if (!token) return $('home-token').focus();
    $('home-token').value = '';   // never left on screen
    await saveToken('PUT', token);
  });
  $('home-token-forget').addEventListener('click', () => saveToken('DELETE'));
  $('home-react').addEventListener('change', (e) => { s.stream.reactions = e.target.checked; app.save(); });
  $('home-bubble').addEventListener('change', (e) => { s.stream.bubble = e.target.checked; app.save(); });
  const showSeconds = () => { $('home-react-time').textContent = `${s.stream.seconds} s`; };
  bindRange($('home-react-seconds'), () => s.stream.seconds, (v) => { s.stream.seconds = v; showSeconds(); });
  for (const sel of root.querySelectorAll('[data-alert]')) sel.addEventListener('change', () => { s.stream.poses[sel.dataset.alert] = sel.value; app.save(); });
  for (const b of root.querySelectorAll('[data-test]')) b.addEventListener('click', () => app.reactions.push({ kind: b.dataset.test, ...ALERTS.find((a) => a.kind === b.dataset.test).sample }, s, true));

  // ---- Streamlabs
  const linkUrl = () => {
    const cam = $('home-frame').value, turn = $('home-turn').value;
    return app.overlayUrl + (cam ? `?cam=${cam}${turn ? `&turn=${turn}` : ''}` : '');
  };
  const showLink = () => { $('home-turn').disabled = !$('home-frame').value; $('home-url').value = linkUrl(); };
  $('home-frame').addEventListener('change', showLink);
  $('home-turn').addEventListener('change', showLink);
  showLink();
  $('home-url').addEventListener('focus', (e) => e.target.select());
  $('home-copy').addEventListener('click', async () => {
    await app.copyOverlayUrl(linkUrl());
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

  // ---- Poses: one button per built-in pose.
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
    $('home-away').setAttribute('aria-pressed', String(app.away));
    setState('home-away-state', app.away ? 'ok' : 'off', app.away ? 'Dormindo' : 'Acordado');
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
    // Animated eyes on a skin whose eyes could not be read show its pixel eyes: say so.
    const faceText = !rig.useEyes ? 'Pixels da skin' : rig.unfitted ? 'Olhos não encontrados' : 'Olhos animados';
    setState('home-face-state', !rig.useEyes ? 'off' : rig.unfitted ? 'warn' : 'ok', faceText);

    const linked = app.link?.connected, { fps, live } = app.overlayReport();
    const blind = live && !camOn;   // on air with a model that doesn't move
    setState('home-obs-state', !linked ? 'err' : !app.overlays ? 'off' : blind ? 'warn' : 'ok',
      !linked ? 'Servidor fora do ar' : !app.overlays ? 'Aguardando o Streamlabs…' : blind ? 'Ao vivo sem câmera'
        : `${live ? 'Ao vivo' : 'Streamlabs conectado'}${fps ? ` · ${fps} fps` : ''}`);

    const st = s.stream, alerts = linked ? app.streamlabs : 'off';
    setState('home-alerts-state', { off: 'off', connecting: 'warn', on: 'ok', 'bad-token': 'err' }[alerts],
      { off: 'Desconectado', connecting: 'Conectando…', on: 'Conectado', 'bad-token': 'Token recusado' }[alerts]);
    $('home-token-form').hidden = alerts === 'on' || alerts === 'connecting';
    $('home-token-forget').hidden = alerts === 'off';
    $('home-react').checked = st.reactions;
    $('home-bubble').checked = st.bubble;
    showSeconds();
    for (const sel of root.querySelectorAll('[data-alert]')) if (document.activeElement !== sel) sel.value = st.poses[sel.dataset.alert];
    $('home-global').checked = st.globalKeys;
    for (const f of root.querySelectorAll('[data-text]')) if (document.activeElement !== f) f.value = st.texts[f.dataset.text];
    const chat = app.chat.status, field = $('home-channel');
    setState('home-chat-state', { off: 'off', connecting: 'warn', on: 'ok', 'not-found': 'err' }[chat],
      { off: 'Desligado', connecting: 'Conectando…', on: 'Lendo o chat', 'not-found': 'Canal não encontrado' }[chat]);
    field.readOnly = !!st.chatChannel;
    if (st.chatChannel) field.value = st.chatChannel;
    $('home-chat-toggle').textContent = st.chatChannel ? 'Desligar' : 'Conectar';
    const wait = $('home-chat-wait');
    if (document.activeElement !== wait) wait.value = [...wait.options].some((o) => +o.value === st.chatWait) ? st.chatWait : 10;
    if (document.activeElement !== $('home-away-text')) $('home-away-text').value = st.awayText;
    const after = $('home-away-after');
    if (document.activeElement !== after) after.value = [...after.options].some((o) => +o.value === st.awayAfter) ? st.awayAfter : 30;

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

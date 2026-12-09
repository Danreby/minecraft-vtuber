# App de desktop, rastreamento melhor e tela Início: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar o Minecraft VTuber num app de Windows (Electron) com rastreamento fora da thread de desenho, filtros adaptativos e uma tela Início em português para configurar e ligar ao Streamlabs.

**Architecture:** O `server.js` vira um módulo que o Electron sobe no mesmo processo. A janela de controle continua carregando `http://localhost:8417`. O MediaPipe passa para um Web Worker que recebe `ImageBitmap`s e devolve resultados, e a lógica de filtro (One Euro, piscada) fica em módulos puros testados com `node --test`. A tela Início é HTML/CSS próprio por cima do app atual, e o `lil-gui` passa a ficar atrás de um botão "Avançado".

**Tech Stack:** Node 18+ (ambiente atual: v24), Electron (versão estável mais recente), electron-builder (NSIS), three.js 0.187, @mediapipe/tasks-vision, lil-gui, ws, `node:test`, Playwright (só dev, para smoke tests).

**Spec:** `docs/superpowers/specs/2026-12-09-electron-app-design.md`

## Global Constraints

- Porta fixa **8417**. A URL do overlay continua `http://localhost:8417/overlay`, transparente por padrão.
- `npm start` (navegador) e `start.bat` continuam funcionando.
- Texto novo de interface em **português do Brasil**. O painel `lil-gui` (Avançado) segue em inglês, sem tradução.
- Só Windows no empacotamento (NSIS). Sem assinatura nem atualização automática.
- Electron: `contextIsolation: true`, `nodeIntegration: false`, permissão `media` só para a origem `http://localhost:8417`.
- Dados: `app.getPath('userData')/data` no app empacotado, `data/` do repositório no `npm start` e no `npm run app` em desenvolvimento.
- Configurações salvas antigas precisam carregar sem erro. Campos novos entram pelo `merge` de `src/settings.js`.
- Mudanças só no fork. Não é preciso manter compatibilidade de merge com o upstream.
- Testes de módulos de `src/` rodam com `node --test`. Crie `src/package.json` com `{"type":"module"}` para que o Node trate `src/*.js` como ESM (a raiz continua `commonjs`, por causa do `server.js`).

## Review Focus

1. **A webcam cai no meio da live** (Discord pegou a câmera, cabo solto). O worker não pode ficar preso em "ocupado": se não houver resposta em 1 s, o tracker libera e segue. A reconexão automática que já existe continua funcionando. Teste na Task 4.
2. **A porta 8417 já está em uso** (um `npm start` esquecido aberto). O app mostra uma caixa de diálogo em português e fecha, sem travar. Teste na Task 6.
3. **O worker não inicia** (GPU indisponível num worker, WebGL bloqueado). O tracker cai para a thread principal e a linha de FPS mostra "modo: principal". Teste na Task 4.
4. **Configurações antigas** (um `state.json` ou localStorage sem os campos novos) carregam com os padrões novos e sem exceção. Teste na Task 3.
5. **O overlay é aberto no Streamlabs antes da janela de controle.** Ele mostra o modelo parado, transparente e sem tela Início, e passa a se mexer quando o controle conecta. Teste na Task 7.

---

### Task 1: Servidor como módulo e correções de segurança

**Files:**
- Modify: `server.js`
- Create: `tests/server.test.js`
- Modify: `package.json` (script `test`)

**Interfaces:**
- Produces: `const { start } = require('./server.js')`, onde `start({ port = 8417, dataDir = path.join(__dirname, 'data'), host = '127.0.0.1' } = {}) => Promise<{ server: http.Server, close(): Promise<void>, port: number }>`. A promessa rejeita com o erro original (`err.code === 'EADDRINUSE'`) se a porta estiver ocupada. Ao rodar `node server.js` direto (`require.main === module`), chama `start({ port: Number(process.env.PORT) || 8417 })` e imprime as mensagens de hoje.
- Também: `allowedHost(hostHeader, port) => boolean`, interno.

- [ ] **Step 1: Instalar dependências.** Run: `npm install`. Expected: `node_modules/` criado, sem erros.
- [ ] **Step 2: Escrever os testes que falham** em `tests/server.test.js`. Use `node:test` e `fetch`, com o servidor iniciado em `start({ port: 0, dataDir: <pasta temporária> })` (porta 0 = livre; use `res.port`). Para enviar caminhos crus, use `http.request` com `path` literal. Para o Host, defina o cabeçalho `Host`.
  - `GET /` → 200, `content-type` contém `text/html`
  - `GET /overlay` → 200
  - `GET /api/state` sem estado → 404
  - `GET /%E0` → 400 e o servidor continua respondendo (`GET /` → 200 depois)
  - `GET /data/state.json`, `/DATA/state.json`, `/x/../data/state.json`, `/Data/browser/x` → 404
  - `GET /.git/config` → 404
  - `GET /package.json` → 404 (só `index.html`, `src/`, `assets/`, `models/`, `node_modules/` são servidos)
  - `GET /` com `Host: evil.example:8417` → 403
  - WebSocket em `/ws` com `Host: evil.example` → conexão recusada
- [ ] **Step 3: Rodar e ver falhar.** Run: `node --test tests/`. Expected: FAIL (`start` não exportado).
- [ ] **Step 4: Implementar.** No `server.js`: envolver o código atual em `start()`. Fazer o `decodeURIComponent` com `try/catch` → 400. Checar o `Host` antes de tudo (aceitar `localhost:PORT` e `127.0.0.1:PORT`, comparando com a porta efetiva). Normalizar o caminho primeiro e depois liberar só se o caminho relativo, em minúsculas, começar por `index.html`, `src/`, `assets/`, `models/` ou `node_modules/`. No `verifyClient`, checar também `req.headers.host`. Trocar `DATA` pelo `dataDir` recebido.
- [ ] **Step 5: Rodar e ver passar.** Run: `node --test tests/`. Expected: PASS. Também `npm start` → abre em `http://localhost:8417`.
- [ ] **Step 6: Escapar as cores do editor.** Em `src/editor.js:155`, filtrar `cols` para aceitar só `/^#[0-9a-f]{6}$/i` antes do `innerHTML`.
- [ ] **Step 7: Commit.** `git add server.js tests/ package.json package-lock.json src/editor.js && git commit -m "Make server importable and harden path, host and URL handling"`

### Task 2: Filtro One Euro

**Files:**
- Create: `src/filters.js`, `src/package.json`, `tests/filters.test.js`

**Interfaces:**
- Produces:
  - `class OneEuro { constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}); filter(x: number, tSeconds: number): number; reset(): void; set(params) }`. A primeira amostra devolve o próprio valor. Se `t` não avançar, devolve o último valor.
  - `class OneEuroVec3 { constructor(params); filter(v: {x,y,z}, t): {x,y,z}; reset() }`: três `OneEuro`, um por eixo, com `params.zScale` opcional (o z usa `minCutoff * zScale`).
  - `stabilityToMinCutoff(s: number /*0..1*/): number`, mapeamento log entre 4,0 (s=0) e 0,3 (s=1).
  - `responseToBeta(r: number /*0..1*/): number`, linear entre 0 (r=0) e 1,5 (r=1).

- [ ] **Step 1: Escrever os testes que falham** em `tests/filters.test.js`:
  - `constante converge`: sinal 1,0 com ruído uniforme ±0,05 a 30 Hz por 3 s e `minCutoff=0.5, beta=0`; desvio-padrão das últimas 30 saídas < 0,01.
  - `degrau com beta segue rápido`: 0 por 1 s, depois 1 a 30 Hz, com `minCutoff=0.5, beta=1.5`. Saída > 0,9 até 150 ms depois do degrau.
  - `sem beta atrasa mais`: mesmo degrau com `beta=0`. Saída em 150 ms < a do caso anterior.
  - `primeira amostra passa direto`: `filter(7, 0) === 7`.
  - `mapeamentos`: `stabilityToMinCutoff(0) ≈ 4`, `(1) ≈ 0.3`, `(0.5)` entre os dois. `responseToBeta(0) === 0`, `(1) === 1.5`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --test tests/filters.test.js`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implementar** `src/filters.js` seguindo Casiez et al. 2012: `alpha = 1 / (1 + tau/dt)` com `tau = 1/(2π·cutoff)`; derivada filtrada com `dCutoff`; `cutoff = minCutoff + beta·|dx|`. Criar `src/package.json` = `{"type":"module"}`.
- [ ] **Step 4: Rodar e ver passar.** Run: `node --test tests/`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add One Euro filter"`

### Task 3: Qualidade do rastreamento (cabeça, braços, piscada, boca)

**Files:**
- Create: `src/blink.js`, `tests/blink.test.js`, `tests/settings.test.js`
- Modify: `src/tracking.js` (`PoseFilter`), `src/arms.js` (`ArmFilter.update`), `src/audio.js` (`FaceMouthGate`), `src/settings.js` (padrões), `src/main.js` (`calibrate`)

**Interfaces:**
- Consumes: `OneEuro`, `OneEuroVec3`, `stabilityToMinCutoff`, `responseToBeta` (Task 2).
- Produces:
  - `class BlinkDetector { update(score: number, { threshold, base, pitchDelta }): boolean; reset() }`. Limiar efetivo: `th = base + (1 - base) * threshold + max(0, -pitchDelta) * 0.6`, limitado a 0,95. Fecha quando `score > th` e só reabre quando `score < th - 0.12`.
  - Settings novos: `tracking.stability = 0.6`, `tracking.response = 0.5`, `tracking.blinkBase = { L: 0, R: 0 }`, `arms.stability = 0.7`, `arms.response = 0.3`. O `tracking.blinkThreshold` passa a ser a sensibilidade relativa (padrão 0,45; mesma faixa no `lil-gui`).
  - `PoseFilter.update(raw, settings, dt, now, seq)`: mesma assinatura. Aplica One Euro a `yaw`, `pitch`, `roll` e `x` só quando `seq` muda, com `t = now/1000`. A suavização exponencial e o `maxSpeed` atuais continuam por cima.
  - `raw` ganha `pitchDelta`, que é o pitch medido menos o neutro, usado pelo `BlinkDetector`.

- [ ] **Step 1: Escrever os testes que falham:**
  - `tests/blink.test.js`:
    - `histerese`: com `threshold 0.45, base 0`, a sequência `[0.3, 0.5, 0.4, 0.34, 0.32]` dá `[false, true, true, true, false]` (fecha acima de 0,45, só abre abaixo de 0,33).
    - `base desloca o limiar`: com `base 0.3, threshold 0.45`, `th = 0.615`, então 0,6 → aberto e 0,62 → fechado.
    - `olhar para baixo sobe o limiar`: com `pitchDelta -0.2`, `th = 0.45 + 0.12`, então 0,5 → aberto.
  - `tests/settings.test.js`: `mergeImported({ tracking: { smoothing: 0.3 } })` mantém `smoothing === 0.3` e traz `tracking.stability === 0.6` e `arms.response === 0.3`. Também `mergeImported({})` não lança. (Se `settings.js` acessar `localStorage` no import, proteja com `typeof localStorage !== 'undefined'`.)
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --test tests/`. Expected: FAIL.
- [ ] **Step 3: Implementar** `src/blink.js` e os campos novos em `src/settings.js`.
- [ ] **Step 4: Ligar no app:**
  - `PoseFilter`: dois `BlinkDetector` (L e R). Com `winks` desligado, use um único detector com a média dos scores e `base` igual à média das bases. O One Euro da cabeça usa os parâmetros de `stability` e `response`, atualizados via `set()` a cada chamada.
  - `ArmFilter.update`: antes do `vec()`, filtrar com `OneEuroVec3` (`zScale = 0.5`) os pontos 11–22 de `world`, um filtro por índice, com `t = performance.now()/1000`. Reset quando o braço sai de vista. O `alpha` do `slerp` passa a usar `arms.smoothing * 0.5`.
  - `FaceMouthGate`: histerese de 0,04, em que o nível só cai quando `jaw` fica abaixo do limiar do nível menos 0,04.
  - `main.js calibrate()`: além do neutro, gravar `tracking.blinkBase = { L: raw.blinkL, R: raw.blinkR }` limitado a 0,6. Sem rosto, mostra o toast "Nenhum rosto encontrado. Olhe para a câmera e tente de novo." e não altera nada.
  - `ui.js`: adicionar no `lil-gui` os controles Stability e Response (cabeça e braços).
- [ ] **Step 5: Rodar os testes.** Run: `node --test tests/`. Expected: PASS.
- [ ] **Step 6: Conferir no navegador.** `npm start`, abra a página e veja que não há erro no console ao carregar (Playwright: `page.on('pageerror')` vazio). O rastreamento real com rosto fica para o teste manual do dono.
- [ ] **Step 7: Commit.** `git commit -m "Adaptive filtering for head and arms, blink hysteresis and calibration"`

### Task 4: Rastreamento num Web Worker

**Files:**
- Create: `src/tracker-worker.js`
- Modify: `src/tracking.js` (`FaceTracker`), `src/main.js` (linha de FPS, sonda de desempenho)

**Interfaces:**
- Protocolo (thread principal ⇄ worker):
  - `→ { type: 'init', wasm, faceModel, poseModel: string|null, bodyEvery }` / `← { type: 'ready', delegate: 'GPU'|'CPU' }` ou `← { type: 'error', message }`
  - `→ { type: 'pose', model: string|null }` (troca o modelo de corpo ou o desliga) / `→ { type: 'bodyEvery', n }`
  - `→ { type: 'frame', seq, ts, bitmap }` (o bitmap vai transferido) / `← { type: 'result', seq, ts, face: { matrix: number[16]|null, blendshapes: {name: score}, landmarks }|null, pose: { image, world }|null, faceMs, poseMs }`
- `FaceTracker` mantém a interface pública atual (`init`, `setPose`, `start`, `stop`, `poll`, `raw`, `landmarks`, `lastLandmarks`, `poseImage`, `poseWorld`, `fps`, `seq`, `faceMs`, `poseMs`, `cameraInfo`, `running`, `bodyEvery`) e ganha `mode: 'worker'|'main'` e `dropped` (frames descartados por segundo).
- `poll()` passa a só **enviar** frames (se o worker estiver livre) e **aplicar** o último resultado recebido. Retorna `true` quando um resultado novo foi aplicado desde a última chamada.

- [ ] **Step 1: Medir o estado atual.** Adicione em `main.js` uma sonda ativada por `?perfprobe`: guarda a duração de cada `frame()` em `window.__perf` (array, últimos 600). Rode Playwright no Chrome com `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`, abra `/?autostart&perfprobe`, ligue braços com qualidade `lite`, espere 15 s e registre p50/p95 de `__perf` e `tracker.fps`. Anote os números na mensagem do commit da Task 4.
- [ ] **Step 2: Implementar** `src/tracker-worker.js` (worker de módulo; `import` de `/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs` por caminho absoluto, porque workers não usam o importmap). Ele cria os landmarkers com GPU e cai para CPU, roda `detectForVideo(bitmap, ts)`, fecha o bitmap e responde.
- [ ] **Step 3: Adaptar** o `FaceTracker`: `init()` tenta o worker (`new Worker('/src/tracker-worker.js', { type: 'module' })`) e, se ele não responder `ready` em 15 s ou responder `error`, usa o caminho atual na thread principal (`mode = 'main'`). Em `poll()`, com um frame novo e o worker livre, faz `createImageBitmap(video)` e `postMessage(..., [bitmap])`. Um frame ocupado conta em `dropped`. **Watchdog:** se o worker estiver ocupado há mais de 1000 ms, libera e conta o frame como descartado. Ao receber o resultado, monta `raw` exatamente como hoje (decompor a matriz no main thread).
- [ ] **Step 4: Linha de FPS**: adicionar `Modo ${mode === 'worker' ? 'worker' : 'principal'}` e `Descartados ${dropped}/s`.
- [ ] **Step 5: Verificar.** Repetir a medição do Step 1. Expected: `tracker.mode === 'worker'`, `tracker.fps > 0`, p95 do frame menor ou igual ao de antes. Forçar o fallback com `?noworker` (flag de teste que pula o worker): `mode === 'main'` e `fps > 0`. Para o watchdog, parar a câmera no meio (`tracker.stop()` e `start()` de novo) e conferir que `fps` volta a ser maior que 0.
- [ ] **Step 6: Commit.** `git commit -m "Run MediaPipe in a Web Worker" -m "Antes: p50 X / p95 Y ms. Depois: ..."`

### Task 5: Separar rastreamento de desenho

**Files:**
- Modify: `src/main.js` (`frame`, `setupBackgroundTicks`, nova `trackTick`)

**Interfaces:**
- Produces: `app.renderMode: 'full'|'slow'|'off'` e `app.setRenderMode(mode)`. `trackTick(now)` faz poll, filtros, boca e envio da pose ao overlay. `frame()` chama `trackTick` e desenha conforme o modo. No modo `off`, o ticker do worker chama `trackTick` a 30 Hz. No modo `slow`, o desenho fica limitado a 10 fps e o rastreamento segue a cada frame.
- No navegador, `document.hidden` → `off`. No Electron, o modo vem do processo principal (Task 6): minimizada ou na bandeja → `off`; sem foco → `slow`; com foco → `full`.

- [ ] **Step 1: Refatorar** `frame()` em `trackTick(now)` (tudo até o `link.send`) + desenho, e o ticker passa a chamar `trackTick` quando `renderMode === 'off'`. O cálculo de `dt` fica dentro de `trackTick`.
- [ ] **Step 2: Verificar com Playwright** (câmera falsa): `setRenderMode('off')` → `renderFps` cai para 0 em 2 s e `tracker.fps` continua maior que 0. Com um overlay aberto em outra página, ele continua recebendo mensagens `pose` (contar no `onLink` do overlay).
- [ ] **Step 3: Commit.** `git commit -m "Decouple tracking from rendering; pause drawing when hidden"`

### Task 6: App Electron

**Files:**
- Create: `electron/main.js`, `electron/preload.js`, `electron/icon.png` (256×256, rosto em pixel art como o favicon), `scripts/fetch-models.js`, `tests/electron.smoke.test.js`
- Modify: `package.json` (`main` continua `server.js`; scripts `app`, `dist`, `models`; `devDependencies` `electron`, `electron-builder`, `playwright`; bloco `build` do electron-builder)
- Modify: `.gitignore` (`dist/`)

**Interfaces:**
- Consumes: `start()` (Task 1), `setRenderMode()` (Task 5).
- Produces: `window.desktop` (preload) = `{ isApp: true, copyOverlayUrl(): Promise<void>, onRenderMode(cb: (mode) => void) }`. O `main.js` da página chama `desktop.onRenderMode(m => app.setRenderMode(m))` se existir.
- Scripts: `npm run app` = `electron electron/main.js`; `npm run models` = `node scripts/fetch-models.js`; `npm run dist` = `npm run models && electron-builder --win nsis`.

- [ ] **Step 1: Escrever o smoke test** `tests/electron.smoke.test.js` com `_electron` do Playwright: abre o app, espera a janela, verifica `document.title === 'Minecraft VTuber'` e `window.desktop.isApp === true`, e que `http://127.0.0.1:8417/overlay` responde 200. Segundo teste: com um `start({ port: 8417 })` ocupando a porta, o app sai com código ≠ 0 em até 10 s (o diálogo deve ser pulado quando `process.env.MCVT_TEST === '1'`).
- [ ] **Step 2: Rodar e ver falhar.** Run: `npm i -D electron electron-builder playwright && node --test tests/electron.smoke.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar** `electron/main.js`:
  - `app.requestSingleInstanceLock()`. Na segunda instância, mostra e foca a janela existente.
  - `app.commandLine.appendSwitch` para `disable-renderer-backgrounding`, `disable-background-timer-throttling`, `disable-backgrounding-occluded-windows` e `disable-features=CalculateNativeWinOcclusion`.
  - `await start({ port: 8417, dataDir })`, com `dataDir = app.isPackaged ? join(app.getPath('userData'), 'data') : join(__dirname, '..', 'data')`. Em `EADDRINUSE`, mostra `dialog.showErrorBox('Minecraft VTuber', 'A porta 8417 já está em uso. Feche a outra cópia do Minecraft VTuber (ou o terminal do npm start) e abra de novo.')` e chama `app.exit(1)`.
  - `BrowserWindow` 1400×860, `backgroundColor '#1d2230'`, `webPreferences: { preload, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false }`, carregando `http://localhost:8417`.
  - `session.defaultSession.setPermissionRequestHandler` e `setPermissionCheckHandler`: liberam `media` e `clipboard-sanitized-write` só se a origem for `http://localhost:8417`.
  - Modo de desenho: `minimize`/`hide` → `off`; `restore`/`show` + `focus` → `full`; `blur` → `slow`. Enviado por `webContents.send('render-mode', mode)`.
  - Bandeja (`Tray` com o `icon.png`): Mostrar janela, Copiar URL do overlay (`clipboard.writeText`), Sair. Na primeira vez que a janela é fechada, `dialog.showMessageBox` pergunta "Continuar rodando na bandeja?" (botões "Continuar na bandeja" e "Sair") e a resposta fica salva em `userData/prefs.json` como `{ closeToTray: boolean }`.
  - Links externos abrem no navegador padrão (`setWindowOpenHandler` → `shell.openExternal`, só `https:`).
- [ ] **Step 4: Implementar** `electron/preload.js` com `contextBridge.exposeInMainWorld('desktop', …)` e `ipcRenderer.on('render-mode')`.
- [ ] **Step 5: Implementar** `scripts/fetch-models.js`, que baixa as 3 URLs do README para `models/` e pula os arquivos que já existem.
- [ ] **Step 6: Bloco `build`** no `package.json`: `appId: "com.danreby.minecraftvtuber"`, `productName: "Minecraft VTuber"`, `files: ["server.js", "index.html", "src/**", "assets/**", "electron/**", "node_modules/**"]`, `extraResources` não é preciso (os modelos entram por `files: models/**`), `win.target: nsis`, `win.icon: electron/icon.png`, `nsis.oneClick: false`. Excluir de `node_modules` o que não é usado em runtime (`!node_modules/electron*/**`, `!node_modules/playwright*/**`). O `server.js` precisa servir os arquivos a partir de `__dirname` também dentro do `app.asar`. Teste isso no Step 8.
- [ ] **Step 7: Rodar os testes.** Run: `node --test tests/`. Expected: PASS.
- [ ] **Step 8: Gerar o instalador.** Run: `npm run dist`. Expected: `dist/Minecraft VTuber Setup *.exe` gerado. Instale e abra o app instalado: a página carrega, a câmera pede permissão só uma vez (ou nenhuma), e os modelos carregam de `/models/` (aba de rede: sem `storage.googleapis.com`).
- [ ] **Step 9: Commit.** `git commit -m "Electron desktop app with tray, permissions and installer"`

### Task 7: Tela Início

**Files:**
- Create: `src/home.js`, `src/home.css`
- Modify: `index.html` (link do CSS, contêiner `#home`), `src/main.js` (montar a tela Início, mensagens de status em português), `src/ui.js` (painel começa escondido; `app.showAdvanced(bool)`), `src/settings.js` (`perf.tier = 'equilibrado'`)
- Test: `tests/home.e2e.test.js` (Playwright + servidor de `start()`)

**Interfaces:**
- Consumes: métodos existentes do `App`: `pickSkinFile()`, `loadUsername()`, `startCamera()`, `stopCamera()` (ou equivalente existente), `calibrate()`, `startMic()`, `copyOverlayUrl()`, `overlayUrl`, `overlays`, `obsStatus`, `applyPerf()`, `applyArms()`, `save()`. Confira os nomes exatos em `main.js` antes.
- Produces: `buildHome(app) => { refresh(): void }`, chamado em `init()` (fora do overlay) e a cada mudança de estado (câmera, mic, overlays, skin). `PERF_TIERS = { leve: {...}, equilibrado: {...}, qualidade: {...} }` exportado de `home.js`, onde cada nível define `perf.cameraFps`, `perf.cameraRes`, `perf.bodyEvery`, `perf.renderScale`, `perf.shadowSize`, `lighting.shadows` e `arms.quality`. Leve = `30/480p/3/0.75/1024/false/lite`; Equilibrado = `30/480p/2/1/2048/true/lite`; Qualidade = `60/720p/1/1/2048/true/full`.

- [ ] **Step 1: Escrever o teste e2e que falha** `tests/home.e2e.test.js` (Chrome com câmera falsa):
  - `/` mostra `#home` com 4 cartões cujos títulos são "Skin", "Câmera", "Microfone" e "Streamlabs".
  - O `lil-gui` (`.lil-gui.root`) não aparece; clicar em "Avançado" faz ele aparecer; clicar de novo esconde.
  - "Copiar link" coloca `http://localhost:<porta>/overlay` na área de transferência (conceda `clipboard-read`).
  - Abrir `/overlay` numa segunda página muda o estado do cartão Streamlabs para "Streamlabs conectado ✔" em até 3 s. O overlay **não** tem `#home` visível e o `body` tem fundo transparente.
  - Escolher "Leve" no seletor de desempenho grava `perf.bodyEvery === 3` em `localStorage['mcvt.settings.v1']`.
  - A tecla H esconde `#home`.
- [ ] **Step 2: Rodar e ver falhar.** Run: `node --test tests/home.e2e.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar** a tela Início com os skills de front-end (`impeccable`, no padrão visual escuro atual: fundo `#161922ee`, destaques `#7fd4c4`/`#f2c57c`, raio 8 px) e o `humanizer` para os textos. Um painel fixo à esquerda, com 340 px de largura, rolável. Conteúdo, nesta ordem:
  1. **Skin**: campo "Nome no Minecraft" + "Carregar", botão "Enviar PNG", miniatura do rosto (recorte 8×8 da skin escalado com `image-rendering: pixelated`).
  2. **Câmera**: seletor de câmera, Ligar/Desligar, "Calibrar" com contagem regressiva de 3 s ("Olhe para a câmera com os olhos abertos… 3, 2, 1") e os controles "Estabilidade" e "Resposta" (0–1) ligados a `tracking.stability` e `tracking.response`.
  3. **Microfone**: seletor, Ligar/Desligar, o medidor existente (`#mic`) e "Sensibilidade", que move `audio.quietDb` entre −60 e −30.
  4. **Streamlabs**: a URL num campo só leitura + "Copiar link", o estado ("Aguardando o Streamlabs…" ou "Streamlabs conectado ✔") e o passo a passo: *No Streamlabs Desktop: Fontes → + → Navegador. Cole o link, use 1920×1080 e deixe desmarcado "Desligar a fonte quando não estiver visível".*
  - Rodapé: seletor **Desempenho** (Leve / Equilibrado / Qualidade) e botão **Avançado**.
  - Cada cartão tem um indicador (cinza = pendente, verde = ok, vermelho = problema), atualizado por `refresh()`.
- [ ] **Step 4: Rodar e ver passar.** Run: `node --test tests/`. Expected: PASS.
- [ ] **Step 5: Revisão de interface.** Rode o skill `web-design-guidelines` sobre `src/home.js`, `src/home.css` e `index.html`. Corrija o que for de acessibilidade (rótulos, foco visível, contraste).
- [ ] **Step 6: Commit.** `git commit -m "Add Portuguese home screen with guided setup and Streamlabs card"`

### Task 8: Documentação e verificação final

**Files:**
- Modify: `README.md` (nova seção no topo, em português: "Usando o app no Windows" e "Streamlabs Desktop")

- [ ] **Step 1: README.** Seção em português com: instalar pelo `.exe` (`npm run dist` gera o instalador), abrir o app, os 4 passos da tela Início, adicionar ao Streamlabs, onde ficam os dados (`%APPDATA%/Minecraft VTuber/data`) e o que fazer se a porta 8417 estiver ocupada. Passe pelo `humanizer`.
- [ ] **Step 2: Rodar tudo.** Run: `node --test tests/`. Expected: tudo PASS.
- [ ] **Step 3: Checklist manual para o dono** (no fim do README ou na mensagem final): com o rosto real, a piscada não dispara à toa olhando para baixo; com o Minecraft em tela cheia, o overlay no Streamlabs continua se mexendo; com a janela minimizada, o uso de GPU cai.
- [ ] **Step 4: Commit e push.** `git commit -m "Document desktop app and Streamlabs setup" && git push -u origin feat/electron-app`

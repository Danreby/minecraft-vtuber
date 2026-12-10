# Acessórios e item na mão fechada: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Acessórios de voxel e PNG presos à cabeça, e um item que aparece na mão escolhida do modelo quando a mão real fecha.

**Architecture:** Um construtor de voxels gera geometrias para o catálogo (desenhado em código) e para PNGs extrudados. Um `ItemRig` prende essas geometrias à cabeça e ao antebraço do `Avatar`. O worker de rastreamento ganha um HandLandmarker opcional; uma regra pura (`src/hands.js`) transforma os 21 pontos em aberta/fechada com histerese e decide o lado. O estado vai na pose para o overlay.

**Tech Stack:** three.js 0.187, MediaPipe tasks-vision 1.2.3 (HandLandmarker), Electron 45, `node --test`, Playwright 1.65 com o Chrome instalado.

**Spec:** `docs/superpowers/specs/2026-12-10-accessories-hand-items-design.md`

## Global Constraints

- Commits **sem** linha `Co-Authored-By` (pedido do dono em 2026-12-10).
- Textos de interface em português do Brasil, revisados com `humanizer:humanizer`.
- Os arquivos usam CRLF: scripts de edição precisam detectar `\r\n` (ou usar a ferramenta Edit).
- `npm test` = `node --test tests/*.test.js`; `npm run test:e2e` = `node --test --test-concurrency=1 tests/e2e/*.test.js`. Os testes e2e da câmera falsa precisam do laço de nova tentativa já usado em `tests/e2e/render-mode.test.js`.
- `src/*.js` é ESM (há `src/package.json` com `"type":"module"`); testes de unidade importam com `await import()` ou `import` dinâmico a partir de CJS.
- PNG: até 32×32 pixels e 16 KB; no máximo 20 PNGs guardados.
- Histerese da mão: fecha abaixo de `handThreshold` (padrão 1,3), abre acima de `handThreshold + 0,25`; retenção de 400 ms quando a mão some.
- Orçamento: com item de mão ligado (Equilibrado, CPU), o FPS de rastreamento cai no máximo 15%.
- Detector de mãos carregado só quando `items.hand` não é `null`.

## Review Focus

1. **Settings antigas ou corrompidas:** `items` ausente, `items.custom` com PNG inválido ou id repetido, `items.head` citando um id que não existe. Esperado: carrega sem exceção e ignora o que não existe. Teste na Task 3.
2. **Trocar a skin ou ligar/desligar cotovelos com item na mão:** `Avatar.build` recria os ossos. Esperado: o item continua na mão certa. Teste na Task 4.
3. **Hand item escolhido, depois "Nenhum":** o worker descarrega o modelo e para de rodar a mão; nenhum item fica preso visível. Teste na Task 6.
4. **Espelhamento ligado/desligado:** fechar a mão direita real mostra o item na mão do modelo que o usuário vê como direita (mesma convenção de `src/arms.js`). Teste de unidade na Task 5.
5. **Overlay aberto antes do controle, com PNGs:** o overlay monta os itens a partir do estado do servidor e só reconstrói quando `items` muda. Teste na Task 4.

---

### Task 1: Construtor de voxels e catálogo

**Files:**
- Create: `src/items/voxels.js`, `src/items/catalog.js`
- Test: `tests/items.test.js`

**Interfaces:**
- Produces:
  - `voxelsFromLayers(layers: string[][], palette: Record<string,string>) => { w, h, d, cells: Uint32Array /* 0 = vazio, senão 0xRRGGBB+1 */ }` — `layers[y][z]` é uma linha de x; `y = 0` é a base, `z = 0` é o fundo; `.` é vazio.
  - `buildVoxelGeometry(grid, { anchor: 'bottom'|'center' }) => THREE.BufferGeometry` com `position`, `normal`, `color` (sRGB→linear como `srgb()` em `model.js`) e índice; só faces com vizinho vazio; unidade = 1 pixel de skin; origem na âncora (centro da base ou centro do volume).
  - `CATALOG: Array<{ id, name, slot: 'topo'|'rosto'|'nuca'|'mao', layers, palette, adjust: { pos:[x,y,z], rot:[x,y,z], scale } }>` com: `cartola`, `bone`, `coroa`, `chifres`, `orelhas-gato`, `oculos`, `oculos-escuros`, `aureola` (cabeça) e `microfone`, `espada`, `varinha` (mão).
  - `catalogItem(id) => item | undefined`.

- [ ] **Step 1: Write the failing tests** em `tests/items.test.js`:
  - `voxelsFromLayers` de um cubo 2×2×2 de uma cor dá `w=h=d=2` e 8 células cheias.
  - `buildVoxelGeometry` desse cubo tem 24 faces visíveis → `index.count === 24 * 6` (faces internas removidas); um voxel único dá `6 * 6`.
  - Âncora `bottom`: menor y da posição = 0 e centro x/z = 0; âncora `center`: bounding box centrada em 0.
  - Todo item de `CATALOG` tem id único, slot válido, todas as letras das camadas existem na paleta, e gera geometria com `index.count > 0`.
- [ ] **Step 2: Run** `node --test tests/items.test.js` — Expected: FAIL, "Cannot find module".
- [ ] **Step 3: Implement** `voxels.js` (reaproveite a ideia de `GeoBuffer.boxFace` de `src/model.js`; pode extrair `GeoBuffer` e `srgb` de `model.js` para `src/items/geo.js` e importar nos dois) e desenhe o catálogo em `catalog.js`. Itens de cabeça cabem em 10×8×10; itens de mão têm o "cabo" na base (âncora `bottom`).
- [ ] **Step 4: Run** `node --test tests/items.test.js` e `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/items tests/items.test.js src/model.js && git commit -m "Add voxel item builder and item catalog"`

### Task 2: PNG extrudado

**Files:**
- Create: `src/items/png.js`
- Test: `tests/items.test.js` (acrescentar)

**Interfaces:**
- Consumes: `buildVoxelGeometry`, formato `grid` da Task 1.
- Produces:
  - `MAX_PNG_BYTES = 16384`, `MAX_PNG_SIDE = 32`, `MAX_CUSTOM = 20`.
  - `checkPngFile({ type, size }) => null | 'tipo' | 'tamanho'`.
  - `gridFromRgba(rgba: Uint8ClampedArray, w, h) => grid` — alfa < 128 vira vazio; profundidade 1; imagem com algum lado > 16 é reduzida pela metade (amostra o pixel superior esquerdo de cada bloco 2×2); `y = 0` é a última linha da imagem (a imagem fica de pé).
  - `async decodePng(dataUrl) => { rgba, w, h }` (navegador: `createImageBitmap` + `OffscreenCanvas`; recusa lados > 32).
  - `async gridFromPng(dataUrl) => grid`.

- [ ] **Step 1: Write the failing tests:** `gridFromRgba` de 2×2 com um pixel transparente dá 3 células; 32×32 opaco dá grid 16×16×1; `checkPngFile` recusa `image/jpeg` ('tipo') e 20000 bytes ('tamanho').
- [ ] **Step 2: Run** `node --test tests/items.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `png.js`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Extrude user PNGs into voxel items"`

### Task 3: Configurações dos itens

**Files:**
- Modify: `src/settings.js` (`DEFAULTS`, nova função)
- Test: `tests/settings.test.js`

**Interfaces:**
- Produces:
  - `DEFAULTS().items = { head: [], hand: null, handSide: 'right', adjust: {}, custom: [], handThreshold: 1.3 }`.
  - `cleanItems(items, knownIds: Set<string>) => items` — remove ids desconhecidos de `head`/`hand`/`adjust`, custom com id repetido ou `png` que não começa com `data:image/png;base64,`, corta `custom` em 20, força `handSide` válido. Chamada em `loadSettings`/`mergeImported` e ao aplicar estado remoto.
  - `removeCustom(items, id) => items` — tira o PNG e o id de `head`, `hand`, `adjust`.
  - `itemsSignature(items) => string` — muda só quando algo que afeta geometria/encaixe muda (ids ligados, `custom`, `adjust`, `hand`, `handSide`).

- [ ] **Step 1: Write the failing tests:** settings antigas sem `items` recebem os padrões; `cleanItems` com `head: ['xyz']`, custom duplicado e png `javascript:` limpa tudo; `removeCustom` tira o id de `head`, `hand` e `adjust`; `itemsSignature` igual para objetos iguais e diferente quando `adjust` muda.
- [ ] **Step 2: Run** `node --test tests/settings.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement.** `knownIds` = ids do `CATALOG` + ids de `custom`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Add item settings with cleanup for old and broken data"`

### Task 4: Itens presos ao modelo

**Files:**
- Create: `src/items/rig.js`
- Modify: `src/main.js` (criar o rig, reconstruir após `rebuildModel`, aplicar `items` remotos), `src/model.js` (expor ponta do antebraço)
- Test: `tests/e2e/items.test.js`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `Avatar.handAnchor(side: 'left'|'right') => THREE.Object3D` — o osso do cotovelo quando há cotovelos, senão o grupo do braço; e `Avatar.handOffsetY(side) => number` (y da ponta da mão nesse nó: `-10 - splitY` com cotovelo, `-10` sem).
  - `class ItemRig { constructor(avatar); async apply(items) /* reconstrói só se itemsSignature mudou */; reattach() /* após Avatar.build */; setHand(side, closed: boolean); get nodes /* para testes */ }`.
  - Encaixes na cabeça: `topo` (0,8,0), `rosto` (0,4,4), `nuca` (0,4,−4); `ajuste` aplicado por cima (pos em pixels, rot em graus, escala).
  - Itens de mão: um nó por lado, escondido; `setHand` só mostra no lado permitido por `items.handSide`.
  - `?testhooks` em `main.js` expõe `window.__mcvt = { rig, setHand(side, closed) }`.
- [ ] **Step 1: Write the failing e2e test** `tests/e2e/items.test.js`: abre o overlay e o controle; no controle, liga `cartola` via `app.settings.items.head = ['cartola']; app.applyItems()`; espera que `__mcvt.rig.nodes.head.length === 1` no controle e que o overlay (aberto com `?testhooks`) também tenha 1 nó de cabeça em até 3 s; troca `model.elbows` e chama `app.rebuildModel()`: o nó da mão continua filho do `handAnchor` novo; com `hand='microfone'`, `handSide='right'`, `__mcvt.setHand('left', true)` deixa os dois nós de mão escondidos e `setHand('right', true)` mostra só o direito.
- [ ] **Step 2: Run** `node --test tests/e2e/items.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `rig.js` e a integração (`app.applyItems()` chama `rig.apply`; `rebuildModel` chama `rig.reattach`; o overlay aplica em `applyRemoteState`). Materiais: os mesmos do avatar (`applyMaterial` também troca os dos itens).
- [ ] **Step 4: Run** `npm run test:e2e` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Attach accessories and hand items to the avatar"`

### Task 5: Regra da mão fechada e lado

**Files:**
- Create: `src/hands.js`
- Test: `tests/hands.test.js`

**Interfaces:**
- Produces:
  - `openness(lm: {x,y,z}[21]) => number` — média, nos dedos 8/12/16/20 (pontas) com 5/9/13/17 (MCP), de `dist(ponta, pulso 0) / dist(MCP, pulso 0)`.
  - `class HandGate { constructor(); update(open: number|null, t: number /* s */, threshold) => boolean /* closed */; reset() }` — fecha abaixo de `threshold`, abre acima de `threshold + 0.25`; `open === null` mantém o estado por 0,4 s e depois volta para aberta.
  - `handSide(hand: {x,y}[] /* image coords */, poseImage, { mirror, minVisibility }) => 'left'|'right'` — usa pulsos 15/16 visíveis e a mesma convenção de `src/arms.js` (`IDX` e troca por espelho); sem pulso visível, usa o x do centro da mão.
  - `class HandTracker { update(hands /* [{landmarks}] | null */, poseImage, settings, t) => { left: { closed, seen }, right: { closed, seen } } }` — junta tudo; duas mãos no mesmo lado: a de maior confiança (mais perto do pulso) fica.
- [ ] **Step 1: Write the failing tests** com mãos sintéticas: mão aberta (dedos esticados) tem `openness > 1.7`; punho tem `< 1.15`; `HandGate` não volta a abrir em 1,45 depois de fechar com 1,2, abre em 1,6; `null` por 0,3 s mantém fechada, por 0,5 s abre; `handSide` com espelho ligado e desligado bate com o lado que `ArmFilter` usa para o mesmo pulso (importe `IDX`/convenção exportada de `src/arms.js` em vez de duplicar); sem pose, mão em x=0,2 vai para um lado e x=0,8 para o outro, invertendo com o espelho.
- [ ] **Step 2: Run** `node --test tests/hands.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `src/hands.js` (exporte de `src/arms.js` o mapeamento de lado se ainda não estiver exportado).
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Detect open and closed hands with hysteresis"`

### Task 6: HandLandmarker no worker e na pose

**Files:**
- Modify: `scripts/fetch-models.js` (`hand_landmarker.task`: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`), `src/tracker-worker.js` (mensagem `hands {model|null}`, roda a cada `max(2, bodyEvery)` quadros, resultado `hands: [{landmarks, score}] | null`, `handsRan`), `src/tracking.js` (`setHands(on)`, `handsImage`, fallback no modo principal), `src/main.js` (`HandTracker` no `trackTick`, `pose.hands`, `rig.setHand`, overlay), `src/sync.js` (`packPose` leva `hands`)
- Test: `tests/e2e/items.test.js` (acrescentar), `tests/sync.test.js` (novo, unidade de `packPose`)

**Interfaces:**
- Consumes: `HandTracker` (Task 5), `ItemRig.setHand` (Task 4).
- Produces: `FaceTracker.setHands(on: boolean) => Promise<void>`, `FaceTracker.handsImage` (último resultado ou `null`), `FaceTracker.handsOn`; `pose.hands = { left: { closed, seen }, right: { closed, seen } }`; `packPose(p).hands`.
- [ ] **Step 1: Write the failing tests:** `packPose` com `hands` leva `{ left:{closed:true,seen:true}, right:{closed:false,seen:false} }`; e2e: escolher `hand='microfone'` faz `app.tracker.handsOn === true` em até 20 s (modelo carregado no worker) e `hand=null` volta para `false`; com `?noworker` o mesmo vale (fallback); com `?testhooks`, `__mcvt.setHand('right', true)` no controle aparece no overlay (nó da mão direita visível) em até 3 s.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `main.js`: `applyItems()` chama `tracker.setHands(!!items.hand)`. O gancho de teste força o estado por 2 s, depois o rastreio real volta a mandar.
- [ ] **Step 4: Run** `npm test` e `npm run test:e2e` — Expected: PASS. Rode `node scripts/fetch-models.js` antes.
- [ ] **Step 5: Medir** com `?perfprobe` (como na Task 4 do plano anterior) o FPS de rastreamento com e sem `hand='microfone'`, delegate CPU, Equilibrado. Expected: queda ≤ 15%. Se passar, rode a mão a cada 3 quadros e meça de novo; registre os números no ledger.
- [ ] **Step 6: Commit** `git commit -m "Run hand tracking in the worker and send hand state to the overlay"`

### Task 7: Seção Itens na tela Início e ajuste fino

**Files:**
- Modify: `src/home.js`, `src/home.css`, `src/ui.js` (pasta "Itens": Sensibilidade da mão, Remover PNG enviado)
- Test: `tests/e2e/home.test.js` (acrescentar)

**Interfaces:**
- Consumes: `CATALOG`, `checkPngFile`, `decodePng`, `removeCustom`, `app.applyItems()`, `pose.hands`.
- Produces: seção `section.home-step[data-step="items"]` com `h2` "Itens", entre Microfone e Streamlabs; grade `#home-items` de botões `aria-pressed` (um por item de cabeça); `#home-hand-item` (select), `#home-hand-side` (select: Direita/Esquerda/As duas), `#home-hand-state` (Mão fechada / Mão aberta / Mão fora da câmera), `#home-png` (botão Enviar PNG + escolha de encaixe), `#home-adjust` (abre ajuste fino do item selecionado: sliders de posição, rotação, tamanho e "Voltar ao padrão").
- [ ] **Step 1: Write the failing tests:** títulos passam a ser `['Skin','Câmera','Microfone','Itens','Streamlabs']`; clicar o botão da cartola deixa `aria-pressed="true"` e salva `items.head` com `cartola` em até 600 ms; escolher `microfone` em `#home-hand-item` salva `items.hand`; enviar um PNG de 64×64 mostra erro e não salva; enviar um PNG 16×16 válido como `topo` cria um item novo na grade.
- [ ] **Step 2: Run** `node --test tests/e2e/home.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** com o skill `impeccable` (modo Operate, estilo atual da tela Início). Miniaturas: renderize cada item uma vez num canvas pequeno (`THREE.WebGLRenderer` compartilhado fora da tela, ou vista frontal 2D desenhada das camadas) — escolha a mais barata que fique legível.
- [ ] **Step 4: Run** `npm run test:e2e`, veja capturas de tela, rode `impeccable detect --json` nos arquivos de UI e a revisão `web-design-guidelines`; corrija o que aparecer. Textos pelo `humanizer`.
- [ ] **Step 5: Commit** `git commit -m "Add Items section to the home screen"`

### Task 8: README, suíte e entrega

**Files:**
- Modify: `README.md` (seção em português: Itens, Enviar PNG, item na mão fechada, limites, dica de enquadrar a mão)
- [ ] **Step 1:** Escrever a seção, revisar com `humanizer`.
- [ ] **Step 2: Run** `npm test && npm run test:e2e` — Expected: tudo PASS.
- [ ] **Step 3:** Checklist manual do dono no README: abrir e fechar a mão real com e sem espelho; item no overlay do Streamlabs; FPS com item de mão.
- [ ] **Step 4: Commit** `git commit -m "Document items and hand gestures"` e `git push -u origin feat/items-and-hand-gestures`.

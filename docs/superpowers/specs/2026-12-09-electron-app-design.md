# Design: app de desktop, rastreamento melhor e interface simples

Data: 2026-12-09 · Branch: `feat/electron-app` · Fork: `Danreby/minecraft-vtuber` (upstream `niam-n/minecraft-vtuber`)

## Por que

O dono usa o Minecraft VTuber em lives pelo **Streamlabs Desktop**, com o jogo rodando no mesmo PC. Ele quer três coisas:

1. **Desempenho:** o app não pode pesar no jogo nem engasgar a renderização do modelo.
2. **Qualidade do rastreamento:** cabeça, piscadas, boca e braços mais estáveis e responsivos.
3. **Uma interface simples** para configurar o necessário e ligar o app ao Streamlabs sem passar pelo painel técnico inteiro.

Ele sugeriu Python e Electron, mas deixou a escolha da tecnologia comigo.

## Situação atual

- Tudo roda no navegador. `server.js` (Node) serve a página, guarda o estado em `data/` e repassa a pose para a página `/overlay` por WebSocket. O OBS ou o Streamlabs mostra essa página como fonte "Navegador", com fundo transparente.
- `start.bat` abre o Chrome ou o Edge com flags que impedem a página de ser pausada quando um jogo em tela cheia cobre a janela.
- O MediaPipe (rosto e corpo) roda **na thread principal**, dentro do loop de renderização (`src/tracking.js`, `poll()` → `detectForVideo`). Cada frame da webcam bloqueia o desenho pelo tempo dos dois detectores somados.
- A suavização da cabeça é exponencial, com limite de velocidade (`PoseFilter`), então ou treme ou atrasa. A piscada é um corte seco no valor 0,45, sem histerese e sem calibração. Os pontos do braço vão crus para o cálculo das rotações (`ArmFilter`), que só faz `slerp` no fim.
- A interface é um único painel `lil-gui` em inglês, com cerca de 80 controles (`src/ui.js`).

## Objetivos

- Um app de Windows instalável (`.exe`) que sobe o servidor, abre a janela de controle e continua rodando a toda velocidade com um jogo em tela cheia por cima.
- O rastreamento roda fora da thread de renderização. O loop de desenho nunca espera o MediaPipe.
- Filtros adaptativos (One Euro) na cabeça e nos pontos dos braços, piscada com histerese e calibração por pessoa.
- Uma tela "Início" simples, em português, que guia o usuário: skin → câmera e calibração → microfone → Streamlabs (copiar o link, ver se está conectado). O painel completo continua disponível como "Avançado".
- Corrigir as três falhas do `server.js` encontradas na análise.
- `npm start` com o navegador continua funcionando como hoje, para quem não usa o app.

## Fora de escopo

- Python. O MediaPipe em Python, no Windows, não usa a GPU. Seria mais lento e traria um segundo runtime e uma ponte até o 3D.
- Saída por Spout2 ou NDI. A fonte "Navegador" já entrega a transparência ao Streamlabs.
- Rastreamento de dedos (o braço do Minecraft não tem dedos) e olhar/pupilas.
- Instaladores para macOS e Linux, assinatura de código e atualização automática.
- Traduzir o painel avançado. Ele segue em inglês.

## O que seria um fracasso

- A janela de controle volta a ficar lenta ou parar quando o Minecraft está em tela cheia.
- O app pesa mais no jogo do que a versão atual no Chrome.
- O overlay no Streamlabs muda de URL ou de comportamento. Ele continua em `http://localhost:8417/overlay`, transparente.
- As configurações salvas (skin, faces pintadas, fundo) se perdem na atualização.

## Abordagens consideradas

| | Descrição | Prós | Contras |
|---|---|---|---|
| **A (escolhida)** | Electron embrulhando o app atual, rastreamento num Web Worker, filtros novos e tela Início | Reaproveita todo o código JS. O controle de throttling é oficial (`backgroundThrottling: false`), sem flags de navegador. Gera um `.exe` com ícone na bandeja | Download de cerca de 100 MB por causa do Chromium embutido |
| B | As mesmas melhorias, mas continuando no navegador com o `start.bat` | Menos trabalho, sem empacotamento | Continua dependendo das flags do Chrome e do Chrome instalado, sem um app de verdade |
| C | Rastreamento em Python, com o 3D no navegador | Nenhum | Sem GPU no Windows, então mais lento que hoje. Exige dois runtimes e uma ponte. Descartada |

O dono escolheu a **A**.

## Design

### 1. App Electron (`electron/`)

- `electron/main.js` (processo principal):
  - Trava de instância única (`app.requestSingleInstanceLock`). Abrir o app de novo traz a janela existente para a frente.
  - Sobe o servidor **no mesmo processo**: `server.js` passa a exportar `start({ port, dataDir })` e só se auto-inicia quando executado direto (`require.main === module`). Assim o `npm start` continua igual.
  - Pasta de dados: `app.getPath('userData')/data` no app empacotado, `data/` no modo de desenvolvimento.
  - Porta 8417 fixa, porque o Streamlabs guarda essa URL. Se a porta estiver ocupada, uma caixa de diálogo explica o problema e o app fecha.
  - A janela de controle (`BrowserWindow`) carrega `http://localhost:8417` com `webPreferences.backgroundThrottling: false`. Por garantia, o app também liga os switches equivalentes às flags do `start.bat`: `disable-renderer-backgrounding`, `disable-background-timer-throttling`, `disable-backgrounding-occluded-windows` e `disable-features=CalculateNativeWinOcclusion`.
  - Permissões: `session.setPermissionRequestHandler` libera `media` (câmera e microfone) só para a origem `http://localhost:8417`. Todo o resto é negado.
  - Ícone na bandeja com as opções Mostrar janela, Copiar URL do overlay e Sair. Fechar a janela pergunta uma vez se o app deve continuar na bandeja, e a escolha fica salva.
  - Sem `nodeIntegration`, com `contextIsolation` ligado. Um `preload.js` mínimo expõe `window.desktop = { isApp: true, copyOverlayUrl() }`, se a página precisar.
- Empacotamento: `electron-builder`, alvo NSIS (instalador) para Windows. O script `npm run dist` gera o instalador e `npm run app` roda em modo de desenvolvimento.
- Modelos do MediaPipe: o script `scripts/fetch-models.js` baixa os três `.task` para `models/`, e o build os inclui. O app instalado funciona offline. O comportamento atual de cair para o download do Google quando o arquivo falta continua valendo.
- `start.bat` continua existindo para quem usa o navegador.

### 2. Rastreamento num Web Worker

- Arquivo novo `src/tracker-worker.js` (worker de módulo). Ele carrega o `FilesetResolver`, o `FaceLandmarker` e, quando pedido, o `PoseLandmarker`, com delegado GPU e queda para a CPU, igual a hoje.
- A thread principal continua dona da webcam (`getUserMedia`, `requestVideoFrameCallback`). A cada frame novo, **se o worker estiver livre**, ela cria um `createImageBitmap(video)`, transfere o bitmap e marca o worker como ocupado. Se o worker estiver ocupado, ela descarta o frame. Nunca se forma fila, então a latência fica limitada a um frame.
- O worker responde com `{ seq, ts, face: { matrix, blendshapes, landmarks }, pose: { image, world } | null, faceMs, poseMs }`. O `FaceTracker` mantém a mesma interface pública (`raw`, `landmarks`, `poseImage`, `poseWorld`, `fps`, `seq`, `faceMs`, `poseMs`), então `main.js` e `overlay.js` quase não mudam.
- O corpo continua rodando a cada N frames (`perf.bodyEvery`), decidido dentro do worker.
- Fallback: se o worker não iniciar (por exemplo, sem suporte a WebGL em OffscreenCanvas), o tracker volta para o caminho atual na thread principal e registra isso no console e na linha de FPS.
- A linha de FPS ganha "frames descartados por segundo", para ver se o worker dá conta.

### 3. Filtros e qualidade

- `src/filters.js`, novo: implementação do **One Euro Filter** (Casiez et al., 2012) para escalares e vetores 3D, com `minCutoff`, `beta` e `dCutoff`, usando o tempo real entre amostras.
- **Cabeça:** `PoseFilter` aplica One Euro a yaw, pitch, roll e x **nas medições** (uma vez por amostra nova, não por frame de renderização). A interpolação suave por frame e o limite de velocidade (`maxSpeed`) continuam por cima. A rejeição de saltos e o comportamento ao perder o rosto continuam iguais.
- **Braços:** One Euro aplicado aos pontos de mundo usados (ombro, cotovelo, pulso, indicador e mindinho, dos dois lados) antes do `ArmFilter`. O eixo z ganha um `minCutoff` menor, ou seja, mais suavização. O `slerp` final fica mais leve.
- **Piscada:** histerese, em que o olho fecha acima de `limiar` e só abre abaixo de `limiar − 0,12`. O **Calibrar** passa a registrar também o valor de piscada de olho aberto de cada olho, e o limiar efetivo vira `base + (1 − base) × sensibilidade`. Isso corrige quem tem o olho mais fechado naturalmente. Também há compensação para olhar para baixo: quando o pitch está abaixo do neutro, o limiar sobe proporcionalmente, porque olhar para baixo infla o `eyeBlink`.
- **Boca:** histerese parecida no `jawOpen` do `FaceMouthGate`.
- Configurações: dois controles simples substituem os parâmetros técnicos na tela Início, **Estabilidade** (mapeada para `minCutoff`) e **Resposta** (mapeada para `beta`), para a cabeça. Os equivalentes dos braços ficam no painel Avançado. Os campos antigos `tracking.smoothing` e `arms.smoothing` continuam existindo e passam a controlar só a interpolação por frame. A migração das configurações salvas é feita pelo `merge` atual, porque os campos novos entram com valores padrão.

### 4. Tela Início (interface simples)

- Novo `src/home.js`: um painel fixo à esquerda, em português, com HTML e CSS próprios (sem `lil-gui`), seguindo o visual escuro atual. Ele mostra quatro cartões em sequência, cada um com um indicador de estado (pendente, ok ou problema):
  1. **Skin:** nome de usuário do Minecraft + botão Carregar, ou Enviar PNG. Mostra uma miniatura.
  2. **Câmera:** escolher a câmera, Ligar, Calibrar (com contagem regressiva de 3 s: "olhe para a câmera com os olhos abertos") e os controles Estabilidade e Resposta. Mostra a prévia da webcam que já existe.
  3. **Microfone:** escolher o microfone, Ligar e o medidor que já existe, com um único controle de sensibilidade.
  4. **Streamlabs:** a URL do overlay com botão Copiar, o estado ("Streamlabs conectado ✔" quando há overlay ligado; isso já vem de `overlays` no WebSocket) e um passo a passo curto: Fontes → + → Navegador → colar a URL → 1920×1080 → deixar desmarcado "Desligar quando não visível".
- Rodapé com **Desempenho**: um seletor de três níveis (Leve, Equilibrado, Qualidade) que aplica combinações prontas de `perf` e `arms.quality`, e a linha de FPS.
- Botão **Avançado** abre o painel `lil-gui` atual, sem mudanças, que deixa de abrir por padrão. A tecla H continua escondendo tudo.
- Na página `/overlay`, a tela Início nunca aparece.

### 5. Correções no `server.js`

- `decodeURIComponent` dentro de `try/catch`; uma URL inválida responde 400.
- Bloquear `data/` **depois** do `path.normalize`, comparando sem diferenciar maiúsculas. Bloquear também `.git/`. Servir só `index.html`, `src/`, `assets/`, `models/` e `node_modules/`.
- Rejeitar requisições (HTTP e WebSocket) cujo `Host` não seja `localhost:PORT` ou `127.0.0.1:PORT`, para fechar a brecha de DNS rebinding.
- Escapar ou validar as cores que entram em `innerHTML` no editor (`src/editor.js:155`), aceitando só `#rrggbb`.

## Como verificar

- **Testes automatizados** (`node --test`): One Euro (sinal parado converge sem tremer, degrau é seguido com pouco atraso), histerese da piscada, limiar calibrado e as rotas do servidor (URL inválida, `/DATA/...`, `/x/../data/...`, `Host` estranho → bloqueados; `/`, `/overlay` e `/api/state` → ok).
- **Desempenho, antes e depois**, no mesmo PC: tempo de frame de renderização (p95) e FPS de rastreamento, com o corpo ligado, medidos pela linha de FPS ou por um log temporário. A meta é o p95 do frame de renderização não subir quando o rastreamento liga.
- **Manual:** o app abre e rastreia; com o Minecraft em tela cheia por cima, o FPS de rastreamento se mantém; o overlay no Streamlabs (ou no OBS) aparece transparente e segue o controle; as configurações antigas continuam lá depois de atualizar.
- **Interface:** Playwright na página de controle (fluxo da tela Início: copiar a URL, Avançado abre o painel). Revisão com `web-design-guidelines`.

## Decisão do dono: só no fork

As mudanças ficam só em `Danreby/minecraft-vtuber`. Não há intenção de enviar para o upstream. Por isso:
- A estrutura pode mudar livremente, sem precisar manter compatibilidade de merge com o `niam-n`.
- A tela Início fica só em português e abre por padrão também no navegador (`npm start`).
- O README ganha uma seção em português sobre o app e o Streamlabs.

## Decisões tomadas na revisão (escolhas do Claude)

- **Migração de dados:** a pasta `data/` não existe neste clone, ou seja, o app nunca foi usado aqui e não há nada para migrar. O app instalado usa `userData`, e o `npm start` continua usando `data/` do repositório. Para levar configurações de um lado para o outro, existe o Exportar/Importar JSON. "Não perder configurações" vale para as atualizações do app.
- **Renderização com a janela escondida:** o rastreamento sai do loop de desenho e passa a ser movido por `requestVideoFrameCallback`, com o ticker em Worker (que já existe em `main.js`) como reserva. Quando a janela de controle está minimizada, na bandeja ou coberta, ela **para de desenhar o 3D** e só rastreia e envia a pose. Quem desenha para a live é o overlay no Streamlabs. Isso evita desenhar o modelo duas vezes enquanto o jogo roda.

## Decisões deixadas ao construtor

- Os valores padrão exatos de `minCutoff`, `beta` e da histerese. Comece pelos valores do artigo do One Euro e ajuste olhando o modelo.
- O ícone do app e da bandeja (um rosto em pixel art, como o favicon atual).
- A estrutura interna do worker e o formato exato das mensagens.
- Os valores de cada nível de desempenho.

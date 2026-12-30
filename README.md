# Minecraft VTuber Engine

Webcam face and arm tracking that drives a 3D voxel model built from any Minecraft skin.

## Em português: app para Windows e Streamlabs

Esta versão (fork `Danreby/minecraft-vtuber`) roda como um app de Windows. O rastreamento do rosto e dos braços fica numa thread separada, então o modelo não engasga quando o MediaPipe trabalha, e a janela continua rastreando com o Minecraft em tela cheia por cima.

### Instalar

1. Instale o [Node.js](https://nodejs.org/) 18 ou mais novo.
2. Na pasta do projeto, gere o instalador:
   ```powershell
   npm install
   npm run dist
   ```
   O comando baixa os modelos de rastreamento e cria `dist\Minecraft VTuber Setup 1.0.0.exe`. O app instalado funciona sem internet.
3. Rode o instalador e abra o **Minecraft VTuber** pelo menu Iniciar.

Para testar sem instalar, use `npm run app`. A versão de navegador continua funcionando com `npm start` e http://localhost:8417.

### Primeiro uso

A tela Início, à esquerda, tem cinco passos:

1. **Skin:** digite seu nome no Minecraft e clique em Carregar, ou envie um PNG.
2. **Câmera:** clique em Ligar câmera, olhe reto para ela e clique em Calibrar. A calibração também aprende como seus olhos ficam abertos, o que evita piscadas falsas. Se o modelo tremer parado, suba a Estabilidade. Se ele demorar a acompanhar, suba a Resposta.
3. **Microfone (opcional):** ligue para a boca abrir quando você fala. Se ela não abrir, suba a Sensibilidade.
4. **Itens (opcional):** chapéus, óculos e outros acessórios, e um item que aparece na mão quando você fecha o punho. Veja abaixo.
5. **Streamlabs:** copie o link do overlay.

No rodapé, **Desempenho** escolhe entre Leve, Equilibrado e Qualidade. Se o jogo ficar pesado, use Leve. **Avançado** abre o painel completo, com iluminação, nametag, editor de rostos e o resto. A tecla H esconde tudo.

### Itens e a mão fechada

Em **Na cabeça**, clique num item para colocar ou tirar. Dá para usar vários ao mesmo tempo, como cartola e óculos.

Em **Na mão fechada**, escolha um item (microfone, espada ou varinha) e qual mão usar. Com a mão aberta, o modelo fica como está. Quando você fecha a mão, o item aparece na mão do modelo e some de novo quando você abre. Isso precisa da câmera ligada, e a mão tem que aparecer na imagem: se ela ficar abaixo da borda da câmera, o app não vê se está aberta ou fechada. O texto embaixo da escolha mostra o que o app está vendo agora.

O detector de mãos só carrega quando há um item de mão escolhido. Ele custa um pouco de desempenho (no teste, cerca de 8% dos quadros de rastreamento). Com "Nenhum", ele desliga.

**Seu próprio item:** escolha onde ele vai (topo da cabeça, rosto, nuca ou mão) e clique em Enviar PNG. A imagem vira um objeto 3D de blocos, com um pixel por bloco. Use PNG com fundo transparente, de até 32 × 32 pixels e 16 KB. Imagens maiores que 16 pixels são reduzidas pela metade. Cabem até 20 PNGs.

**Ajuste fino** move, gira e muda o tamanho de qualquer item ligado. **Voltar ao padrão** desfaz o ajuste daquele item, e **Apagar este PNG** remove um item enviado por você.

Se o item aparecer com a mão aberta, ou não aparecer com o punho fechado, ajuste em Avançado → Arm & hand tracking → **Closed hand: fist needed**. Subir o valor faz o app aceitar uma mão menos fechada.

### Poses prontas

A seção **Poses** do Início tem doze poses animadas: acenar, susto, comemorar, coração, pensando, mão na testa, sei lá, aplaudir, dab, dançar, muque e reverência. São gestos curtos, de braços e cabeça, que tocam uma vez e terminam sozinhos. Só a reverência e a dança mexem um pouco o tronco. A expressão vem dos olhos: eles sorriem fechados ao acenar e aplaudir, arregalam no susto, viram corações, piscam no muque. A boca fica livre para a sua voz. Se os olhos animados estiverem desligados, as poses só fecham os olhos da skin. Dá para trocar de uma pose para outra no meio do movimento, e clicar de novo para parar antes. No teclado, use as teclas 1 a 9, 0, - e =. Em acenar, pensando e mão na testa, o braço esquerdo continua seguindo o seu enquanto a câmera o vê. Para trocar as teclas, vá em Avançado → Preset poses → Change keys. A pose também aparece no Streamlabs.

No app para Windows, marque **Atalhos durante o jogo** para usar Ctrl+Alt com a tecla da pose com qualquer programa na frente. Ctrl+Alt+B liga o Já volto e Ctrl+Alt+C calibra. No Stream Deck, use uma ação de tecla de atalho com essas combinações. Enquanto a opção está ligada, AltGr com essas teclas também aciona o atalho, porque o Windows trata AltGr como Ctrl+Alt.

Outros programas também podem acionar as poses. Escolha a ação em **Link para Stream Deck e outros programas** e copie o link, como `http://localhost:8417/api/acao/aplaudir`. Quando o programa abre o link, o modelo faz a pose. No Stream Deck, use a ação Site com a opção de abrir em segundo plano. Os links só funcionam neste computador, com o app aberto.

Outras opções do projeto original ficam no painel Avançado:
- **Model → Hair motion:** a camada de fora da cabeça (cabelo, chapéu) balança um pouco quando você vira a cabeça.
- **Face tracking → Eye tracking (one eye):** para quem tem um olho só. Esse olho controla as piscadas e o olhar dos dois olhos do modelo. Calibre de novo depois de mudar.
- **Face tracking → Detect my blinks** e **Auto-blink every few seconds:** desliga as piscadas da câmera e liga uma piscada automática.
- **Mouth → Disable mouth:** a boca nunca abre.
- **Scene & camera → Camera follows your face:** a câmera gira junto com a cabeça.

### Rosto

A seção **Rosto** do Início junta o que mexe no rosto:
- **Olhos:** **animados** (o padrão) ou **pixels da skin**. Os animados têm íris que deslizam entre os pixels, pálpebras que descem e sobrancelhas que acompanham as suas. Com os pixels da skin, os olhos da própria skin pulam um pixel quando você olha para o lado.
- **Boca desenhada:** liga e desliga a boca desenhada. Desligada, fica a boca da skin.
- **A boca mexe quando eu falo:** desmarque para a boca nunca abrir.
- **Sobrancelhas:** quanto as sobrancelhas dos olhos animados acompanham as suas. Elas sobem, descem e se inclinam: a ponta perto do nariz desce quando você franze a testa e sobe quando faz cara de preocupado.
- **Ajustar à minha skin**, **Editar olhos e boca** e **Pintar rostos**.

O resto deste trecho explica os olhos animados em detalhe. Em Avançado → **Expressions** ficam as mesmas opções: **Animated eyes**, **Use designed mouth**, **Fit designed face to my skin** e **Eyebrow expressiveness**.

Antes havia dois sistemas de olhos: as íris flutuantes e os olhos desenhados. Agora é um só. Ao abrir o app, ele lê os olhos, as íris, as sobrancelhas e a boca da sua skin e monta os olhos no mesmo lugar e nas mesmas cores, então em repouso o rosto fica igual à skin. Os pixels continuam nítidos de perto, como os da skin. As pupilas seguem o olhar da câmera, olham para os lados sozinhas de vez em quando e acompanham a cabeça; as pálpebras descem de cima e as sobrancelhas sobem, descem e se inclinam. Quem usava as íris flutuantes ou os olhos desenhados continua com olhos animados; quem tinha desligado as íris flutuantes continua com os pixels da skin.

Se o app não achar os olhos numa skin (um rosto liso, por exemplo), ele mostra os olhos da própria skin e o Início avisa "Olhos não encontrados". Um rosto montado à mão no editor aparece mesmo assim.

Para ajustar à mão, clique em **🎨 Edit animated eyes and mouth**. Os controles de teste mexem o rosto sem webcam, e **Fit to my skin** refaz o desenho a partir da skin. Depois de editado, o desenho não muda sozinho ao trocar de skin; use **Start over from my skin** para refazê-lo. O desenho também aparece no Streamlabs.

### Busca e tamanho do texto

A caixa **Search settings…** no topo do painel Avançado mostra só as opções cujo nome tem o que você digitou, com as seções abertas. Apagar o texto devolve o painel como estava. Em **Accessibility → Text size**, o painel inteiro cresce junto com o texto.

### Adicionar ao Streamlabs Desktop

1. Em Fontes, clique em **+** e escolha **Navegador**.
2. Cole o link `http://localhost:8417/overlay` e use 1920 × 1080.
3. Deixe desmarcado **Desligar a fonte quando não estiver visível**.

Quando der certo, o passo Streamlabs da tela Início mostra "Streamlabs conectado" e quantos quadros por segundo o overlay está desenhando. Para um movimento mais suave, marque **FPS personalizado** na fonte e use 60. Se a transmissão começar com a câmera do app desligada, o passo avisa "Ao vivo sem câmera". O fundo do overlay é transparente.

Em **Enquadramento** e **Virado para**, o link ganha uma câmera própria: rosto, meio corpo ou corpo inteiro, de frente ou virado para um lado. Assim cada cena pode ter o seu link, e mexer na câmera do app não muda essas fontes.

### Reações aos alertas

O modelo faz uma pose e agradece num balão quando alguém segue, se inscreve, doa, manda bits ou faz raid.

1. Abra [API Settings no Streamlabs](https://streamlabs.com/dashboard#/settings/api-settings), vá em **API Tokens** e copie **Your Socket API Token**. Não mostre essa tela na live: quem tem o token consegue ler seus alertas.
2. No Início, em **Alertas**, cole o token e clique em **Conectar**. O estado muda para "Conectado".
3. Escolha a pose de cada alerta e clique em **Testar** para ver como fica no Streamlabs.

Os alertas esperam a vez, e os follows que chegam juntos viram um agradecimento só. O balão mostra o nome e o valor, nunca a mensagem que a pessoa escreveu. Se você escolher uma pose no meio de uma reação, vale a sua.

Em **Escrever meus textos** você troca as frases do balão. `{nome}`, `{valor}` e `{quantidade}` são preenchidos na hora. Inscrições de presente usam sempre a frase do app.

O token fica só no seu computador, em `data/streamlabs.json`. O app para Windows o guarda criptografado; pelo `npm start`, ele fica em texto puro. Ele não entra no arquivo de Save / load settings.

### Comandos no chat da Twitch

Em **Chat**, digite o nome do seu canal e clique em **Conectar**. Quem está assistindo pode digitar `!acenar`, `!susto`, `!comemorar`, `!coracao`, `!pensar`, `!facepalm`, `!seila`, `!aplaudir`, `!dab`, `!dancar`, `!muque` ou `!reverencia`. O app só lê o chat, sem senha nem token, e nunca escreve nele.

A espera entre dois comandos vale para o chat inteiro. Um comando não interrompe um alerta, outra pose nem o Já volto.

### Já volto

O botão **Já volto** (tecla B) faz o modelo dormir em pé, de boca fechada, com um balão que você pode mudar. Em **Dormir sozinho quando eu sair da câmera**, ele dorme depois do tempo escolhido e acorda quando seu rosto volta. O microfone do Streamlabs continua aberto; desligue por lá.

Para Discord, Zoom ou captura de janela, use **OBS (Browser Source) → Open output window (green)**. Ela abre o modelo sozinho numa janela com fundo verde; capture essa janela e aplique um filtro de Chroma Key.

Deixe o app aberto durante a live. Minimizado ou na bandeja (o ícone perto do relógio), ele para de desenhar o 3D para poupar a placa de vídeo, mas continua rastreando e mandando a pose para o Streamlabs.

### Onde ficam seus dados

As configurações, a skin, os rostos pintados e o fundo ficam em `%APPDATA%\Minecraft VTuber\data`. Desinstalar ou atualizar o app não apaga essa pasta. Para levar suas configurações para outro PC, use Avançado → Save / load settings.

### Problemas comuns

- **"A porta 8417 já está em uso":** outra cópia está aberta. Feche o app pela bandeja (Sair) ou feche o terminal do `npm start`.
- **O rastreamento está lento num notebook:** em Avançado → Performance → Tracking processor, teste **CPU**. Em placas de vídeo integradas, a CPU costuma rastrear mais rápido que a GPU, que já está ocupada com o jogo.
- **Piscadas falsas ao olhar para baixo:** calibre de novo olhando reto para a câmera.
- **O item da mão não aparece:** veja o texto embaixo de Na mão fechada. "Mão fora da câmera" quer dizer que a mão não está na imagem; afaste-se um pouco ou incline a câmera para baixo.

### Checklist para testar com o seu rosto

Estas coisas só dão para conferir com um rosto e um jogo de verdade:

- [ ] O modelo fica firme parado e acompanha quando você vira a cabeça rápido.
- [ ] Olhar para baixo (para o teclado) não fecha os olhos do modelo.
- [ ] Com o Minecraft em tela cheia, o overlay no Streamlabs continua se mexendo.
- [ ] Com o app minimizado, o uso da placa de vídeo cai (Gerenciador de Tarefas → Desempenho → GPU).
- [ ] Com um item de mão escolhido, abrir e fechar a mão de verdade mostra e esconde o item na mão certa, com e sem o espelhamento ligado.
- [ ] O item da mão e os acessórios da cabeça aparecem no overlay do Streamlabs.
- [ ] Com o token conectado, um alerta de teste do painel do Streamlabs faz o modelo reagir.
- [ ] Com o jogo em tela cheia, Ctrl+Alt+1 faz o modelo acenar.
- [ ] Ao começar a live, o passo Streamlabs muda para "Ao vivo".
- [ ] Com um item de mão escolhido, o rastreamento continua suave (o número de fps aparece no aviso "Rastreando" no alto da tela).

---


## Images
<img width="92" height="80" alt="image" src="https://github.com/user-attachments/assets/fd60c484-dc3f-41b7-8514-1bd04814c425" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/eafa9cbd-6fe8-44a0-8ac4-7f2d9d412561" />
<img width="60" height="80" alt="image" src="https://github.com/user-attachments/assets/b40a3961-f3f7-4953-ab58-ebafadf1cfad" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/14dfa413-58ae-456d-98e7-da8efba5872e" />
<img width="120" height="80" alt="image" src="https://github.com/user-attachments/assets/0592ae00-1aea-41c3-95f1-8f397b822f93" />



<img width="2529" height="1350" alt="image" src="https://github.com/user-attachments/assets/a177f481-4ecb-45d1-bc90-542a954ee5c8" />




## Installation

### Requirements
- **[Node.js](https://nodejs.org/) 18 or newer.** It's used only to install the libraries and run a small local web server. Choose the LTS installer, and check it worked with `node --version`.
- **Google Chrome or Microsoft Edge.** Other browsers haven't been tested.
- **A webcam.** A **microphone** is optional, for mouth movement.
- **An internet connection for the first run**, to download the libraries and, unless you download them yourself (see below), the tracking models.

### Steps
1. **Get the code.** Clone the repository, or download it as a ZIP and extract it somewhere, for example `Documents\Minecraft VTuber`.
   ```
   git clone <repository-url> "Minecraft VTuber"
   cd "Minecraft VTuber"
   ```
2. **Install the libraries** (three.js, MediaPipe and lil-gui go into `node_modules/`):
   ```
   npm install
   ```
   On Windows you can skip this step, because `start.bat` runs it automatically every time it starts.
3. **Optional: download the tracking models for offline use.** Without them the app downloads the models from Google each time it starts. Run these from the project folder:
   ```
   mkdir models
   curl -L -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
   curl -L -o models/pose_landmarker_lite.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task
   curl -L -o models/pose_landmarker_full.task https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task
   ```
   In Windows PowerShell, the default on Windows 10 and 11, type `curl.exe` instead of `curl`; there, `curl` runs a different command. Command Prompt, macOS and Linux use `curl` as shown.

### Running it
- **Windows:** double-click **`start.bat`**. It starts the server and opens the app in its own Chrome or Edge window. That window keeps running at full speed when a fullscreen game covers it (see *Fullscreen games* below). It uses its own browser profile, stored in `data/browser`, so the first time it asks again for camera and mic permission.
- **Any system:** run `npm start`, then open http://localhost:8417.

Keep the terminal window open while you use the app, and press Ctrl+C in it to stop. The first time you start the webcam and microphone, the browser asks for permission. Click **Allow**.

You must open the page through the server. Opening `index.html` directly won't work, because browsers only allow webcam access on `localhost` or `https`.

### Updating
Pull or download the new version, run `npm install` again, then restart. Your settings, skin, painted faces and background are stored in the browser, so they're kept.

### Troubleshooting
- **`EADDRINUSE` error when starting:** another copy is probably already running, so close that terminal window. Or use a different port: `PORT=9000 npm start` (macOS/Linux) or `set PORT=9000 && npm start` (Windows Command Prompt).
- **Webcam permission denied:** click the camera icon in the address bar, allow the camera and the microphone, then reload.
- **Webcam is black or won't start:** another app (OBS, Discord, Zoom, Teams) may be using it. Close that app, or in OBS use the browser window instead of capturing the webcam directly.
- **"Face tracking failed to load":** you're offline and the models aren't in `models/`. Connect to the internet once, or download them (step 3).
- **Fullscreen games (e.g. Minecraft) stop the tracking:** when a window is covered, Windows tells the browser it's hidden, and the browser slows down or pauses that page, including the webcam. Open the app with `start.bat`, whose window is launched with that turned off. If you open the app in a normal browser tab instead, put it on a second monitor, or play in windowed or borderless mode. If Windows or another app does switch the webcam off, the app reconnects to it by itself.
- **Low FPS:** see *Performance* under *Using it*, and make sure hardware acceleration is on in your browser settings.

## Using it
- **Skin:** drag a skin PNG onto the page, use *Upload skin PNG*, or type a username and click *Load skin from username*. 64×64, legacy 64×32 and HD skins all work. Slim arms are detected automatically. Transparent pixels show as holes, on both layers. Minecraft draws the inner layer solid, so if a skin gets holes it shouldn't have, turn off *Model → Transparent pixels*.
- **Cape:** *Cape → Choose cape…* opens a menu of the official capes (Migrator, Vanilla, MINECON, Mojang and more) with previews and a search box. *Upload cape PNG…* uses your own: 64×32 (vanilla layout) and HD multiples, 46×22 (OptiFine) and 22×17 all work. *Hang angle*, *Thickness* and *Swing* control how the cape sits, how deep it is and how much it swings when you turn. Without internet, the menu shows the capes already downloaded; your own uploads always work. Official capes are downloaded from Mojang's servers when you first pick or preview them and cached in `data/capes/` (only capes on the list are downloaded, so the cache stays small); the list also picks up new capes from MineSkin's catalog, and any cape that can't be downloaded is hidden. Dropping a cape PNG onto the page works for 46×22 and 22×17 capes; a 64×32 cape is the same size as an old-style skin, so it loads as a skin. Use *Upload cape PNG…* for those.
- **Nametag:** *Nametag → Show nametag* puts a Minecraft-style name above the head. It shows your *Minecraft username* from the Skin section (or "Player" if that is empty); type something into *Override text* to show a different name. *Font* switches between a Minecraft-style pixel font (Monocraft) and a clean font. *Attach mode* chooses whether it always faces the camera, turns with the head, or is fixed to the head in 3D. *Text sharpness* only changes how crisp the text is, not its size (use *Size* for that).
- **Tracking:** *Face tracking → Start webcam*, look straight at the camera, then click *Calibrate* (or press **C**). The webcam preview shows what the tracker sees: white dots along your face outline, eyes, brows and lips, and a red arrow for head direction. The dots turn orange while the face is lost.
- **Arms & hands:** the arms have a fake elbow (*Model → Bendable elbows*). One pixel row of the arm stretches over the bend, and *Elbow joint row* picks which row. Body tracking aims the upper arm from your shoulder to your elbow and bends the forearm toward your wrist. Rotating your hand twists the forearm. With elbows off, the whole arm is one rigid block pointing at your wrist. When an arm leaves the frame it eases back to its idle pose, so sit far enough back that your arms are visible if you want to use them. Tracked arms are drawn in blue on the webcam preview.
- **Only your arms:** the body has to belong to the tracked face, so someone behind you can't move your avatar (*Arms → Only the body under my face*). An arm also has to look real for a few samples in a row before it counts, which takes about a fifth of a second. When only your hand leaves the picture, the upper arm keeps following you and the forearm relaxes. If arms that are out of view still get picked up, raise *Visibility needed*, or set *Body tracker* to *Full*, which tells hidden arms apart much better and costs more processing.
- **Losing the face** (for example, turning too far): the model holds its last pose until tracking comes back, then turns smoothly back. One-frame tracking glitches are ignored, and *Max head turn speed* limits how fast the head can move. Set *Face lost: re-centre after* if you'd rather it drift back to centre after some seconds.
- **Faces:** *Expressions → Open face editor* lets you paint the head's front for each state: **Normal**, **Eyes closed**, **Talking** and **Loud**. Painted squares replace the skin there, and empty squares show the skin. Starter faces are guessed from your skin, and the model shows the face you're editing while you paint.
- **Mouth:** in *Mouth (mic + face)*, choose a *Mouth source*: mic only, face tracking only, **either** (mic or face can open it; the default) or **must agree** (it opens only when the mic hears you *and* your mouth is open, so background noise and keyboard clicks are ignored). If one input isn't available, for example your face leaves the frame, the other one is used. The meter shows a mic bar and a face bar, each with white and red marks for its *talking* and *loud* thresholds. Set the mic's talking mark just above your background noise.
- **Face (Início → Rosto):** animated or skin-pixel eyes, designed mouth on/off, mouth moves when talking, eyebrow expressiveness, fit to skin, designer and painter, all in one place. Animated eyebrows rise, fall and tilt (inner end down when you frown, up when you worry).
- **Animated eyes:** one eye system (it replaced the separate floating irises and designed eyes). It is on by default and fitted to your skin when the app starts: the eyes, irises, brows and mouth are read from the skin and drawn in the same place and colours, with hard pixel edges, so at rest the face looks like the skin. Pupils glide between pixels with your gaze, glance around on their own and lead your head turns; lids close from the top; brows rise, fall and tilt. *Expressions → Use designed mouth* adds the mouth. A skin whose eyes can't be read keeps its own pixel eyes, unless you made the face by hand. *Edit animated eyes and mouth* edits it by hand; *Fit to my skin* builds it again from the skin. Old settings carry over: floating or designed eyes become animated eyes, and floating eyes turned off stay as skin pixels.
- **Blinks** come from the webcam. Turn on *Separate eyes (winks)* so each half of the *Eyes closed* face closes on its own.
- **Look:** *Model* has voxel size, outer-layer style and depth, and shading. *Lighting* has exposure, ambient and sky light, and add/remove lights with colour, intensity, position and shadows.
- **Performance:** turn on *Performance → Show FPS counter* to see render FPS, tracking FPS, what your webcam actually delivers, and how many milliseconds the face and body trackers take. *Fast preset* applies the cheap options in one click. You can also ask for a 60 fps webcam, run arm tracking every 2nd or 3rd frame, lower the render resolution, cap the render FPS and set shadow quality. Keep the browser window visible while streaming, because browsers slow down hidden windows.
- **Background:** *Scene & camera → Background → Image / video*. Upload any image (PNG, JPG, GIF, WebP) or a looping video, or paste an image URL. You can choose fill, fit, stretch, centre or tile, and add blur and darken. Dropping a file onto the page works too: skin-sized PNGs (64×64 or 64×32) load as the skin, and anything else becomes the background. The background is saved in the browser and included in exported settings files.
- **Search and text size:** the box at the top of the panel filters the settings by name. *Accessibility → Text size* zooms the whole panel.
- **H** hides all UI. Drag to orbit, scroll to zoom, right-drag to pan.

## Streaming with OBS

### Browser Source (recommended)
The app has two pages that stay in sync through the local server:
- **Control page**, http://localhost:8417, in Chrome or Edge. It runs your webcam, mic and tracking and has all the settings.
- **Overlay page**, http://localhost:8417/overlay, in OBS. It shows only the model, with a transparent background, and follows the control page live.

Setup:
1. Start the app and open the control page. Get the webcam (and mic) running, and set everything up there.
2. In OBS: **Sources → + → Browser**.
   - **URL:** `http://localhost:8417/overlay`. The panel's *OBS (Browser Source) → Copy overlay URL* copies it for you.
   - **Width/Height:** your canvas size, e.g. `1920` × `1080`.
   - Leave **Shutdown source when not visible** and **Refresh browser when scene becomes active** unchecked.
3. The control page's *OBS* section should now say **1 connected ✔**.

Notes:
- **Keep the control page running while you stream.** It does the tracking. Open it with `start.bat` so it keeps tracking under a fullscreen game. Minimised or covered, it tracks at about 30 fps.
- **Changes show up live:** skin, faces, lighting, camera angle, background and so on. Drag the camera in the control page to frame the shot.
- **Background:** OBS gets a transparent background by default, so your OBS scene shows behind the model. Untick *Transparent background in OBS* to use the app's colour or image background instead.
- **No webcam access in OBS:** OBS never touches your webcam for this, so it doesn't fight Discord or Zoom for the camera.
- **One link per scene:** `/overlay?cam=head`, `upper` or `full` gives a source its own framing, and `&turn=left` or `&turn=right` turns the model to one side. These sources ignore the control page's camera.
- **Streamlabs alerts:** paste your Socket API token under *Alertas* on the home screen and the model reacts to follows, subs, donations, bits and raids with a pose and a speech bubble. The token stays in `data/streamlabs.json`, encrypted by the desktop app and as plain text with `npm start`.
- **Your own words:** each alert's bubble text can be changed, with `{nome}`, `{valor}` and `{quantidade}` filled in.
- **Twitch chat commands:** enter your channel under *Chat* and viewers can type `!aplaudir`, `!dab` and so on. The app reads the chat anonymously and never writes to it.
- **Stream Deck and other programs:** opening `http://localhost:8417/api/acao/aplaudir` plays a pose. `/api/acao/javolto` and `/api/acao/calibrar` work too. Websites can't use these links.
- **Away:** press **B** and the model sleeps until you press it again. It can also fall asleep by itself when you leave the camera.
- **Shared storage:** settings, skin, painted faces and background are also stored by the server in `data/`. That's how OBS, which has its own separate browser storage, gets them.

### Window Capture (alternative)
*OBS (Browser Source) → Open output window (green)* opens just the model on green in its own window. Capture that window (OBS, Discord, Zoom) and add a **Chroma Key** filter. You can also set the background to **Green screen** (or an image), press **H** to hide the UI and capture the main window.

The webcam and mic turn back on automatically if they were on last time. Use *Save / load settings* to export everything to a file, including the skin and background.

## Files
- `src/model.js`: turns the skin into voxel geometry and rigs it. The head is rebuilt for each expression
- `src/faces.js` / `src/editor.js`: expression faces and the pixel editor
- `src/facerig.js` / `src/studio.js` / `src/face-fit.js`: the designed face, the face designer and fitting it to the skin
- `src/audio.js`: mic level and the mouth open/loud gate
- `src/tracking.js`: webcam, MediaPipe Face Landmarker and Pose Landmarker, plus head-pose smoothing
- `src/arms.js`: body landmarks to arm rotations (upper arm, elbow hinge, hand twist)
- `src/arm-gate.js`: which arms are really in view
- `src/arm-points.js`: joint positions, from the image (sideways, up and down) and the 3D landmarks (depth)
- `src/body-owner.js`: picks the body that belongs to the tracked face
- `src/skin.js`: skin loading, legacy conversion, slim detection and the built-in placeholder skin
- `src/cape.js` / `src/capepicker.js` / `src/capes.json`: cape loading, the cape menu and the built-in list of official capes
- `src/scene.js`: renderer, camera, background and lights
- `src/background.js`: background image/video, stored in IndexedDB
- `src/sync.js`: shared state and the live link between the control page and OBS overlays
- `server.js`: local web server; stores shared state in `data/` and relays tracking to overlays over a WebSocket
- `src/ui.js`: the settings panel
- `src/poses.js`: the built-in poses (wave, cheer, ...) blended over tracking
- `streamlabs.js`: the connection to Streamlabs' alerts, and where its token is kept
- `src/chat.js`: Twitch chat commands and the action names for other programs
- `src/reactions.js` / `src/bubble.js` / `src/away.js`: poses for alerts, the speech bubble, and falling asleep when you leave
- `src/nametag.js`: the nametag above the head
- `src/fonts/Monocraft.ttf`: the Minecraft-style nametag font, [Monocraft](https://github.com/IdreesInc/Monocraft) by Idrees Hassan, licensed under the SIL Open Font License 1.1 (see `src/fonts/Monocraft-LICENSE.txt`)
- `models/*.task`: the face and body tracking models. They're not in git; if they're missing the app downloads them from Google

## License
MIT, from the original project by NiamN. See [LICENSE](LICENSE).

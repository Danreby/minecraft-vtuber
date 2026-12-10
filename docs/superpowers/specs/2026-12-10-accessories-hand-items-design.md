# Design: acessórios no modelo e item na mão fechada

Data: 2026-12-10 · Fork: `Danreby/minecraft-vtuber` · Base: `main` (depois do merge do PR #1)

## Por que

O dono faz lives com o avatar no Streamlabs e quer personalizar o personagem sem editar a skin:

1. **Acessórios:** chapéus, chifres, óculos e coisas do tipo, em estilo pixelado, presos ao modelo.
2. **Item na mão:** com a mão aberta, nada muda. Com a mão fechada, aparece na mão do modelo um item escolhido antes (por exemplo, um microfone pixelado). Serve para gestos rápidos durante a live, como "pegar o microfone" para falar.

## Decisões já tomadas com o dono

- **Origem dos itens:** catálogo pronto **e** PNGs do próprio usuário.
- **Detecção da mão:** HandLandmarker do MediaPipe com regra própria de mão fechada (opção A), no worker, ligado só quando há item escolhido para a mão.
- **Forma dos itens:** dois tipos (opção A). Itens do catálogo são modelos de voxels definidos em código. PNGs do usuário são extrudados em placa com profundidade, como os itens segurados no Minecraft.

## Objetivos

- Um menu "Itens" na tela Início para escolher acessórios e o item da mão, e um painel de ajuste fino (posição, rotação, tamanho) por item.
- Catálogo inicial com cerca de 10 itens: cartola, boné, coroa, chifres, orelhas de gato, óculos, óculos escuros, auréola (cabeça); microfone, espada, varinha (mão).
- Enviar PNG (até 32×32, com transparência) e escolher onde ele vai: topo da cabeça, rosto, nuca ou mão.
- Mão fechada mostra o item, mão aberta esconde, **só na mão escolhida** em "Qual mão" (direita, esquerda ou as duas; padrão direita). Decidido com o dono: evita dois microfones e disparos sem querer com a outra mão.
- Funciona igual no overlay do Streamlabs (o item aparece e some lá também).
- Sem custo quando nenhum item de mão está escolhido: o detector de mãos nem é carregado.

## Não objetivos

- Arquivos MagicaVoxel (`.vox`) e editor de pixels dentro do app. Ficam para depois, se fizer falta.
- Outros gestos (joinha, apontar). A regra é só aberta ou fechada.
- Física ou animação dos itens (balançar, girar).
- Rastreio de dedos no modelo (os dedos do modelo Minecraft não existem).

## Anti-objetivos (seria falha mesmo funcionando)

- O item piscar quando a mão está meio fechada ou some do quadro por um instante.
- O detector de mãos derrubar o FPS do rastreamento do rosto abaixo do que é hoje com o nível Equilibrado.
- Um PNG enviado conseguir quebrar o app (arquivo grande, formato errado, PNG malicioso).

## Situação atual (o que o design aproveita)

- `src/model.js`, classe `Avatar`: a cabeça é o grupo `groups.head` (pivô no pescoço; a cabeça ocupa x −4..4, y 0..8, z −4..4 nesse grupo). Os braços são `groups.leftArm` e `groups.rightArm` (pivô no ombro, braço de y 2 até y −10). Com cotovelos ligados, há um osso `elbows.left/right` no antebraço.
- `src/tracker-worker.js` roda rosto e corpo. O corpo (PoseLandmarker) só tem 3 pontos na mão (polegar, indicador, mindinho): pouco para saber se está fechada.
- `src/arms.js` já resolve qual mão da pessoa vira qual braço do modelo, levando em conta o espelhamento (`tracking.mirror`).
- As configurações vão para o servidor (`pushState`) e o overlay as recebe. A pose vai pelo WebSocket em `packPose` (`src/sync.js`).
- A tela Início (`src/home.js`) tem seções em cartões; o painel Avançado é `lil-gui` (`src/ui.js`).

## Design

### 1. Itens e onde ficam

Um item tem: `id`, `nome`, `tipo` (`voxel` do catálogo ou `png` do usuário), `encaixe` e `ajuste`.

| Encaixe | Preso em | Ponto de origem |
|---|---|---|
| `topo` | `groups.head` | centro do topo da cabeça (0, 8, 0) |
| `rosto` | `groups.head` | centro da frente, na altura dos olhos (0, 4, 4) |
| `nuca` | `groups.head` | centro de trás (0, 4, −4) |
| `mao` | antebraço (osso do cotovelo, ou o grupo do braço sem cotovelos) | ponta do braço, no meio da mão |

`ajuste` = deslocamento x/y/z em pixels de skin, rotação x/y/z em graus e escala (0,25 a 3). Cada item do catálogo traz um ajuste padrão que já fica bonito; o usuário mexe se quiser.

Vários acessórios de cabeça podem estar ligados ao mesmo tempo (ex.: coroa e óculos). Na mão, só um item escolhido por vez. Ele aparece na mão escolhida em `items.handSide`; com "as duas", cada mão mostra o item quando fecha.

### 2. Catálogo de voxels

Novo `src/items/catalog.js`: cada item é uma lista de camadas de texto com uma paleta, como um desenho em ASCII por camada y. Um construtor (`src/items/voxels.js`) gera uma `BufferGeometry` com faces só onde o vizinho está vazio, igual ao que `buildPart` já faz para a skin, e cores por vértice. Os itens usam o mesmo material do modelo, então recebem a mesma luz e sombra.

### 3. PNG do usuário

- Aceita PNG de até 32×32 e até 64 KB. Lê com `createImageBitmap` num canvas; pixels com alfa < 128 viram vazio.
- Extrusão: cada pixel opaco vira um voxel de 1 pixel de lado, com 1 pixel de profundidade (como o Minecraft faz com itens na mão). Reaproveita o construtor do catálogo.
- Guardado nas configurações como data URL, então vai junto para o overlay e para Exportar/Importar. Limite de 16 KB por PNG e 20 PNGs (no pior caso, cerca de 430 KB no estado).
- **Escala (decisão minha):** 1 pixel do PNG = 1 pixel de skin até 16×16. Imagens maiores que 16 em algum lado são reduzidas pela metade na hora de montar, então nenhum item passa de 16 pixels de skin (o dobro da largura da cabeça) antes do ajuste de escala.
- **Âncora por encaixe (decisão minha):** `topo` = centro da base da imagem; `rosto` e `nuca` = centro da imagem; `mao` = centro da base (o "cabo" fica embaixo, como itens do Minecraft).
- **Remover um PNG** tira o id dele de `head`, `hand` e `adjust`.

### 4. Detecção de mão aberta ou fechada

- **Modelo:** `hand_landmarker.task` (cerca de 8 MB), baixado por `scripts/fetch-models.js` como os outros e servido localmente. Carregado no worker só quando há item de mão escolhido; descarregado quando é tirado.
- **Frequência:** roda no mesmo intervalo do corpo (`perf.bodyEvery`), mas nunca mais que a cada 2 quadros; a retenção de 400 ms cobre os quadros pulados. Detecta até 2 mãos. Roda no mesmo worker e também no modo principal (fallback do PR #1).
- **Orçamento de desempenho:** com item de mão ligado, no nível Equilibrado e no processador CPU, o FPS de rastreamento cai no máximo 15% em relação a sem item, medido pelo `?perfprobe` existente. Se passar disso, a primeira medida é rodar a mão a cada 3 quadros.
- **Regra de fechada:** para cada dedo (indicador, médio, anelar, mindinho), compara a distância da ponta ao pulso com a distância da junta da base (MCP) ao pulso. Abertura = média das razões ponta/MCP. Mão aberta fica perto de 1,8–2; punho fechado perto de 1. O polegar fica de fora (é o que mais engana).
- **Histerese:** fecha quando a abertura cai abaixo de `limiar` e só abre de novo acima de `limiar + 0,25`. `limiar` padrão 1,3, ajustável em "Sensibilidade da mão".
- **Mão some do quadro:** mantém o último estado por 400 ms e depois volta para aberta (item some). Evita piscar quando a mão passa rápido pela borda.
- **Qual mão é qual (decisão minha):** não confio no rótulo `handedness` do MediaPipe (ele troca com espelhamento). Os dois caminhos abaixo são de primeira classe, numa função só (`handSide`) com testes para os dois:
  - Pulso do corpo visível (pontos 15/16 com visibilidade ≥ `arms.minVisibility`): a mão vai para o pulso mais próximo na imagem, com o mesmo mapeamento de lado de `src/arms.js`.
  - Sem corpo ou pulso pouco visível (sentado, braço fora do quadro): a posição x do centro da mão na imagem decide (metade esquerda/direita), aplicando o espelhamento.
- **Braço não rastreado (decisão minha):** se a mão fechada é vista mas o braço do modelo está em repouso, o item aparece assim mesmo, no braço em repouso. A mão é o gatilho; o braço é só onde o item fica.
- **Detecção só onde importa:** com `handSide` de um lado só, a outra mão ainda é detectada (ajuda a não confundir os lados), mas o estado dela é ignorado.
- **Envio:** a pose ganha `hands: { left: { closed }, right: { closed } }`, empacotada em `packPose` para o overlay.

### 5. Mostrar o item

- O avatar ganha um nó por mão com o item pronto (geometria construída uma vez), escondido por padrão. `closed = true` mostra; `false` esconde. Sem animação de entrada no primeiro corte; se ficar seco demais, uma escala rápida de 80 ms é a primeira melhoria.
- O braço do modelo continua seguindo o rastreio como hoje. O item fica preso à ponta do antebraço, girado para parecer segurado (microfone de pé, espada para cima).

### 6. Interface

- **Tela Início, nova seção "Itens"** (entre Microfone e Streamlabs):
  - Grade de miniaturas dos acessórios de cabeça (catálogo + PNGs enviados), cada uma um botão de ligar/desligar (`aria-pressed`).
  - Seletor "Item na mão fechada" (Nenhum + itens de mão) e seletor "Qual mão" (Direita / Esquerda / As duas), com estado: "Mão fechada" / "Mão aberta" / "Mão fora da câmera".
  - Botão "Enviar PNG" que pergunta o encaixe.
  - "Ajustar" abre o ajuste fino do item selecionado.
- **Ajuste fino:** um painel pequeno com os sliders de posição, rotação e tamanho do item escolhido, e "Voltar ao padrão". Reaproveita o estilo da tela Início.
- **Avançado (`lil-gui`):** pasta "Itens" com "Sensibilidade da mão" e "Remover PNG enviado".
- Textos em português.

- **Sincronia com o overlay (decisão minha):** o overlay só reconstrói as geometrias dos itens quando o bloco `items` muda (compara uma assinatura do bloco), nunca a cada envio de estado.

### 7. Configurações

Novo bloco em `src/settings.js`:

```js
items: {
  head: [],                 // ids dos acessórios de cabeça ligados
  hand: null,               // id do item da mão, ou null
  handSide: 'right',        // 'right' | 'left' | 'both': mão do modelo que mostra o item
  adjust: {},               // id -> { pos:[x,y,z], rot:[x,y,z], scale }
  custom: [],               // { id, name, slot, png }   (png = data URL)
  handThreshold: 1.3,
},
```

Configurações antigas sem esse bloco carregam com estes padrões (o `merge` atual já cuida disso).

## Testes

- Unidade: construtor de voxels (faces internas removidas, contagem de faces de um cubo 2×2×2), extrusão de PNG (pixels transparentes ignorados, limite de tamanho), regra de mão fechada (pontos sintéticos de mão aberta e punho, histerese, retenção de 400 ms), associação mão→lado com espelhamento, `merge` de configurações antigas.
- Navegador (Playwright, câmera falsa): ligar um acessório de cabeça e confirmar o nó no modelo e no overlay; escolher item de mão carrega o detector; forçar `closed` por um gancho de teste novo (`?testhooks` expõe `window.__mcvt.setHand(side, closed)`, no mesmo estilo do `?perfprobe`) e ver o item aparecer no overlay; PNG grande demais é recusado com mensagem.
- Manual (dono): mão real abrindo e fechando, com e sem espelhamento; FPS do rosto com item de mão ligado.

## O que fica para quem implementar

- O desenho exato de cada item do catálogo e seus ajustes padrão.
- O layout fino da seção Itens, dentro do estilo atual da tela Início.
- Onde exatamente a mão fica na ponta do braço (pixel a mais ou a menos).

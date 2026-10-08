# Zelo — Briefing

Painel local que mostra as 4 câmeras do DVR Intelbras (via Intelbras Cloud), detecta **PESSOA**, **CARRO** e **MOTO** com YOLO e desenha o overlay no navegador.

> Senha, usuário e serial do DVR ficam **somente** no `.env` (fora do git). Nada disso aparece neste arquivo nem no repositório.

## 1. O que temos nesta máquina

| Item | Encontrado | Consequência |
|---|---|---|
| CPU | Intel i5-1235U (2P + 8E, 12 threads, 15 W) | Notebook de baixo consumo: modelo pequeno e substream |
| GPU | Intel Iris Xe (driver 30.0.101.2079, de 2022) | Sem NVIDIA → **OpenVINO**. Driver antigo: atualizar antes de testar GPU |
| RAM | 7,7 GB | Runtime sem PyTorch; painel no Edge em modo app |
| Disco | 375 GB livres | Sem restrição |
| Node / pnpm | 22.23.2 / presente | OK |
| Python / uv | 3.12.10 / presente | OK |
| git / gh | 2.55 / logado como `josefralmeidaads` | OK para criar o repositório |
| ffmpeg | 9.0.1 | OK para testar os streams |
| Edge | instalado | OK para o atalho do painel |
| turbo | não instalado | Entra como devDependency do monorepo |

## 2. Maior risco: chegar no vídeo pela nuvem

As câmeras não estão na rede local e o app usa **Intelbras Cloud (P2P por serial)**. A Intelbras não publica API nem a lista de servidores desse serviço. O que a pesquisa mostrou:

- O protocolo P2P da Dahua (fabricante de origem dos DVRs Intelbras) já foi reimplementado em projetos abertos que abrem um túnel e expõem o RTSP do aparelho em `127.0.0.1`.
- Um deles (`ludufre/dahua-p2p`, Node.js) cita Intelbras, mas foi testado em câmera **Mibo** pela nuvem **Easy4ip**. **Nenhuma fonte confirma que funciona com DVR no Intelbras Cloud**, que usa servidores próprios.
- São projetos não oficiais, recentes e sem uso comprovado (0 estrelas). Podem parar de funcionar se a Intelbras mudar algo.
- Limite conhecido: alguns aceitam só 1 conexão por túnel, e precisamos de 4 (uma por canal).

Por isso o projeto começa com uma **prova de conexão** (Fase 0). Só seguimos para o resto depois de ver vídeo dos 4 canais.

**Rotas, em ordem de tentativa:**

| Rota | Como | Depende de |
|---|---|---|
| A. Túnel P2P aberto | Gateway Node abre o túnel pelo serial e expõe RTSP local | Protocolo ser compatível com o Intelbras Cloud |
| B. VPN no local das câmeras | Tailscale/WireGuard em um PC ou roteador da rede do DVR; RTSP direto | Acesso a um equipamento no local |
| C. DDNS Intelbras + porta 554 | Redirecionamento no roteador do local | Acesso ao roteador; expõe o DVR à internet (menos seguro) |
| D. SDK oficial Intelbras | Solicitar à Intelbras | Prazo e aprovação deles |

O restante da arquitetura é igual em todas: o detector só precisa de uma URL RTSP por canal.

## 3. Arquitetura

```
DVR ──(túnel P2P / VPN)──▶ gateway (Node) ──RTSP local──▶ detector (Python)
                              ▲   │                          │
                              │   └── WebSocket ◀────────────┘  frames JPEG + caixas
                              │
                    painel (React, Edge modo app) ── WebSocket ── liga/desliga detecção
```

- **gateway (Node 22 + TypeScript)**: único processo que o atalho inicia. Abre o túnel, inicia o detector Python como processo filho, serve o painel buildado e é o hub WebSocket (porta local única).
- **detector (Python 3.12 + OpenVINO)**: lê os 4 canais pelo **substream** (`subtype=1`), decodifica, roda o YOLO e envia cada frame em JPEG já com as caixas daquele frame. Vídeo e overlay chegam juntos, então nunca ficam dessincronizados.
- **painel (Vite + React 19 + Tailwind v4 + shadcn/ui)**: grade 2×2. Cada frame vai para um `<canvas>` e o overlay é desenhado por cima no navegador (texto nítido em qualquer tamanho).

**Decisões de desempenho**

- Substream para detectar e exibir. O stream principal fica para uma fase futura (tela cheia).
- Detecção em ~5 quadros/s por câmera, vídeo na taxa da câmera; as caixas ficam na tela entre uma detecção e outra.
- "Último frame vence": se algo atrasar, descarta frame em vez de acumular fila.
- Com as duas detecções desligadas em uma câmera, a inferência daquela câmera para.
- PyTorch/Ultralytics só são usados uma vez, para exportar o modelo. Em execução ficam apenas OpenVINO, PyAV/OpenCV e websockets.

## 4. Modelo: YOLO26n

| | YOLO26n | YOLO26s |
|---|---|---|
| mAP COCO (640) | 40,9 | 48,6 |
| CPU ONNX (referência Ultralytics) | 38,9 ms | 87,2 ms |
| Parâmetros | 2,4 M | 9,5 M |

Orçamento: 4 câmeras × 5 detecções/s = 20 inferências/s → no máximo 50 ms por inferência. O **26n** cabe com folga; o **26s** só caberia baixando a taxa de detecção. Começamos com 26n em OpenVINO e a Fase 2 mede nesta máquina CPU × Iris Xe e FP32 × INT8 para fixar a melhor combinação. Se sobrar folga medida, trocar para 26s é uma linha no `.env`.

Não achei benchmark publicado de YOLO26 em OpenVINO para o i5-1235U; os números acima são da tabela da Ultralytics em outro hardware. O valor real sai da Fase 2.

**Classes:** `person` → PESSOA (azul) · `car` → CARRO (branco) · `motorcycle` → MOTO (branco). Proposta: `truck` e `bus` também como CARRO, porque caminhonetes costumam cair em `truck`.

## 5. Painel

- Grade 2×2 com um card por câmera.
- **Loading** por etapa: abrindo túnel → autenticando → recebendo vídeo. Reconexão automática com aviso no card.
- **Legenda** abaixo de cada câmera: resolução · FPS do vídeo · codec de origem (H.264/H.265) · decode (ms) · encode JPEG (ms) · inferência (ms) · detecções/s · dispositivo (CPU/GPU).
- **Chaves** (shadcn `Switch`): Pessoas e Veículos, globais e por câmera.
- Overlay: caixa + rótulo grande `PESSOA` (azul) ou `CARRO` / `MOTO` (branco).

## 6. Estrutura do monorepo

```
Zelo/
  apps/
    panel/      Vite + React + shadcn/ui
    gateway/    Node: túnel, hub WebSocket, estáticos, supervisor do detector
    detector/   Python (uv): RTSP → OpenVINO → WebSocket
  packages/
    protocol/   tipos das mensagens WebSocket
  scripts/      exportar modelo, benchmark, criar atalhos
  .env          (fora do git)   .env.example
  turbo.json    pnpm-workspace.yaml
```

- `pnpm dev` → turbo sobe painel, gateway e detector em modo desenvolvimento.
- `pnpm build` → painel estático, gateway empacotado em um arquivo, modelo exportado.
- `pnpm start` → `turbo run start`: reconstrói o que mudou (cache) e roda a versão buildada.

**Atalhos na Área de Trabalho**

- `ZELO_SECURY_LEVE(TERMINAL)` → inicia o gateway buildado (que inicia o detector).
- `ZELO_SECURY_LEVE(PAINEL_LEVE)` → Edge em modo app (`--app=http://localhost:PORTA`), perfil próprio, sem abas nem extensões.

## 7. Passo a passo

| Fase | Entrega | Critério de pronto |
|---|---|---|
| 0. Prova de conexão | Túnel + `ffprobe` nos 4 canais | Vídeo dos 4 canais; resolução, codec e FPS anotados |
| 1. Base | Pasta, monorepo turbo/pnpm, `.env`, repositório **privado** no GitHub | `pnpm dev` sobe os 3 apps vazios |
| 2. Detector | Export YOLO26n → OpenVINO, benchmark, leitura RTSP, detecção | Inferência < 50 ms; combinação CPU/GPU escolhida |
| 3. Gateway | Túnel, supervisor, hub WebSocket | Frames e caixas chegando no navegador |
| 4. Painel | Grade, loading, legenda, chaves, overlay | Tudo da seção 5 funcionando |
| 5. Build e atalhos | `pnpm build`, `pnpm start`, 2 atalhos | Abre pelos atalhos sem terminal de dev |
| 6. Folga | 30 min rodando com as 4 câmeras | CPU < 60 %, RAM < 1,5 GB, sem fila crescendo, reconecta sozinho |

## 8. Fora do escopo

- Central de alarme (`Despachante`): não será acessada nem controlada.
- Gravação, alertas, histórico de eventos, acesso de fora desta máquina.

## 9. Pendências para decidir

1. Autorizar a Fase 0 com biblioteca não oficial (leio o código-fonte antes de rodar e fixo a versão).
2. Se a rota A falhar: existe acesso a um PC ou ao roteador no local das câmeras (rotas B/C)?
3. `truck`/`bus` contam como CARRO?
4. Nome dos atalhos: manter `SECURY` como escrito?

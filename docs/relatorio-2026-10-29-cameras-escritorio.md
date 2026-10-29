# Garagem e Recanto: resolvido sem precisar voltar ao local (29/10/2026)

Branch `feat/rede-local`. Pedido do dono: **"a Garagem e a Recanto das Flores, resolva de forma
que não precise vir mais aqui"** — e, depois, botão de busca e varredura automática no painel de
Ajustes e também no terminal, sem estragar nenhuma otimização.

## O que estava errado

A Garagem mostrava `Sem sinal — Server returned 401 Unauthorized` e a Recanto ficava em
"Conectando…". As duas são Xiongmai em Wi-Fi, em DHCP sem reserva, e **trocaram de IP de novo**:

| Câmera | MAC | `.env` dizia | está em |
|---|---|---|---|
| 6 Garagem | `7C:AA:DE:0B:17:A5` | `192.168.1.104` | **`192.168.1.68`** |
| 7 Recanto das Flores | `48:9A:5B:CB:CC:1A` | `192.168.1.103` | **`192.168.1.10`** (e também no `.104`) |

O `401` não era senha errada: o `.104` tinha passado a ser **a Recanto**, e o Zelo batia nela com
a senha da Garagem. É a terceira troca de IP dessas duas câmeras (`.109`→`.104`→`.68` e
`.104`→`.103`→`.10`).

Achado que muda o diagnóstico de 23/10: **esta máquina está na mesma rede das câmeras**
(`192.168.1.102/24`, no cabo, gateway `.1`). Não depende do Tailscale nem do `desktop-mgictv7`
para falar com a 6 e a 7 — e, por estar na rede delas, **enxerga o MAC**, que é prova melhor que
qualquer senha.

## O que foi feito

1. **Endereços corrigidos** no `.env` (`.68` e `.10`). As 8 câmeras voltaram.
2. **Busca ligada para as duas** (`ZELO_BUSCA_6/7="192.168.1.0/24"`). O mecanismo já existia desde
   12/10 (`detector/busca.py`) e só não estava ligado nelas.
3. **Desempate pela placa de rede** (`ZELO_MAC_6/7`). Sem isso a câmera 7 nunca seria consertada
   sozinha: ela responde em **dois** endereços, a busca achava dois e desistia ("varias"). Agora,
   placas iguais = um aparelho só, escolhe e segue; placas diferentes = continua não escolhendo
   no escuro. De quebra, separa duas câmeras de mesma senha.
4. **Atalho pela tabela ARP:** antes de varrer 254 endereços, a busca olha onde a máquina já sabe
   que aquela placa está.
5. **Precedência corrigida:** o endereço que a busca acha entra na frente da lista da sonda de
   rede e apaga a escolha dela. Sem isso a sonda podia devolver um endereço do `.env` que não
   existe mais — e o painel mostrava o endereço velho com o vídeo vindo do novo.
6. **Painel → Ajustes → "Endereço das câmeras"**: endereço de cada uma, resultado da última busca,
   **Procurar**, **Procurar todas agora** e a chave **"Procurar sozinho quando a câmera sumir"**.
7. **Terminal:** `node scripts/busca-camera.mjs [n|todas|auto on|off]`, falando com o gateway que
   já está no ar — para quem entrou por SSH e não tem painel na frente.

## A prova de que não precisa voltar lá

Com o Zelo no ar, o `.env` da câmera 7 foi apontado para um endereço **morto** (`192.168.1.250`)
e a produção reiniciada. Ninguém tocou em nada depois disso:

```
[09:01:48] [rede] câmera 7: 192.168.1.250 por direto
[09:02:19] [diag] câmera 7 parou de pintar há 34.8 s; fase ao vivo erro, detecção erro
[09:02:21] [busca] câmera 7: procurando
[09:02:21] [busca] câmera 7: achou em 192.168.1.10
```

33 segundos entre a câmera sumir e voltar, sozinha. O painel passou a mostrar `192.168.1.10`
(não o endereço morto do `.env`) e o vídeo voltou a 4,8 quadros/s na medida seguinte.

## Desempenho: antes × depois

Regra nº 1 — nada piora. O caminho do quadro **não foi tocado**: nenhum laço novo, nenhum
temporizador novo, nada por quadro. O que a mudança acrescenta só acontece durante uma busca.

### Custo de uma busca (as duas câmeras do escritório, faixa `/24`)

| | tempo | CPU do detector acima do normal |
|---|---|---|
| varredura completa (como era) | 12,7 s | ~4,3 s (≈2 s por câmera) |
| **com o atalho pela placa** | **1,3 s** | **~0,4 s (≈0,2 s por câmera)** |

Busca sozinha acontece no máximo **uma a cada 10 min por câmera**, e só depois de 3 falhas
seguidas — ou seja, só com a câmera fora do ar. Parado, continua custando **zero**.

### Painel (bytes que o navegador baixa)

| arquivo | antes | depois | |
|---|---|---|---|
| `index.js` (carrega sempre) | 103.167 B | 103.489 B | +322 B (+98 B comprimido) |
| `Ajustes.js` (só ao abrir a aba) | 15.017 B | 17.379 B | +2.362 B (+567 B comprimido) |
| `index.css` | 26.344 B | 26.344 B | igual |

### Processos em repouso (amostras de 60 s, mesma manhã)

| | gateway (CPU em 60 s) | detector (CPU em 60 s) |
|---|---|---|
| antes | 0,06 s | 39,56 s |
| depois | 0,02 s | 29,23 s |

A diferença do detector é movimento na cena (portão de movimento), não a mudança — por isso não
entra como ganho. O que o número sustenta é que **não houve piora**.

### Testes

- detector: 19 arquivos, todos passando; `test_busca.py` foi de 6 para **11** casos (atalho pela
  ARP, mesma câmera em dois endereços, MAC separando câmeras de mesma senha, chave da busca
  sozinha, precedência sobre a sonda);
- gateway 101/101, painel 54/54;
- fumaça da produção OK em todos os reinícios; **8 câmeras transmitindo, 0 desvios pelo Tailscale**.

## O que isso não resolve

- Se a câmera **sair da rede** (sem energia, Wi-Fi caído, roteador trocado), nenhuma busca a acha:
  é o único caso que ainda pede alguém no local.
- A **reserva de DHCP** no roteador continua valendo a pena (evita a troca em vez de remediá-la),
  mas deixou de ser obrigatória para o Zelo funcionar.
- A faixa de busca tem de ser **só a das câmeras**. `192.168.1.0/24` é a rede delas; a rede
  Intelbras (`10.0.0.x`) nunca é varrida.

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `apps/detector/zelo_detector/busca.py` | tabela ARP, atalho pela placa, desempate, chave da busca sozinha, buscar todas |
| `apps/detector/zelo_detector/config.py` | `ZELO_MAC_<n>`, `normaliza_mac`, endereço achado vira o padrão da sonda |
| `apps/detector/zelo_detector/__main__.py` | canal 0 = todas; mensagem `buscaAuto` |
| `apps/gateway/src/index.ts`, `config.ts` | estado `buscaAuto`, faixa de cada câmera no `hello`, "procurar todas" |
| `packages/protocol/src/index.ts` | `BuscaAutoMsg`, `buscaFaixa`, `buscaAuto` |
| `apps/panel/src/components/Ajustes.tsx`, `App.tsx`, `lib/useZeloSocket.ts` | seção "Endereço das câmeras" |
| `scripts/busca-camera.mjs` | o mesmo pelo terminal |
| `.env.example`, `docs/specs/camera-rtsp-propria.md`, `docs/specs/variaveis.md` | documentação |

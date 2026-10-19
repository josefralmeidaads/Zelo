# tailscale serve: o endereço curto passou a abrir o Zelo (19/10/2026, 11h5x)

## Por que

O painel no celular era `https://iluminar.tail0e007e.ts.net:10000`. Sem a porta, o endereço curto
apontava para `127.0.0.1:4173` — o `vite preview`, de quando o painel ainda não rodava buildado.
Essa porta não sobe mais, então o Tailscale devolvia **502 com corpo de 0 bytes**, que o Safari do
iPhone pinta como **página totalmente branca, sem mensagem de erro**. O atalho antigo na tela de
início e o autocompletar guardam justamente esse endereço curto.

## O que mudou

| endereço | antes | depois |
|---|---|---|
| `https://iluminar.tail0e007e.ts.net` | 127.0.0.1:**4173** (morto, 502 vazio) | **127.0.0.1:4800 (Zelo)** |
| `https://iluminar.tail0e007e.ts.net:10000` | 127.0.0.1:4800 (Zelo) | **igual, não mexi** |
| `https://iluminar.tail0e007e.ts.net:8443` | 127.0.0.1:3333 (morto, 502) | **removido** |

Comandos usados (Tailscale 1.102.4):

```
tailscale serve --bg --https=443 http://127.0.0.1:4800
tailscale serve --https=8443 off
```

## Conferido depois

- endereço curto: HTTP 200, 1.401 bytes; `/saude` respondeu ok com 6 câmeras e licença ativa
- `:10000`: HTTP 200, igual a antes (nenhum link existente quebrou)
- `:8443`: não escuta mais

## Como desfazer

```
tailscale serve --bg --https=443 http://127.0.0.1:4173
tailscale serve --bg --https=8443 http://127.0.0.1:3333
```

Estado anterior completo em `antes.txt` e `antes.json` (ao lado deste arquivo); o de agora em
`depois.txt`.

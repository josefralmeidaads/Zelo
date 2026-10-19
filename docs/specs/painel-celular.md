# Spec: painel pensado para o celular

Branch `feat/painel-celular` (rollback: tag `backup/2026-10-11-antes-painel-celular`).

## Pedido (usuário, 11/10)
Painel simples e ultra leve, buildado, para PC mas principalmente para celular (iOS e Android,
respeitando as áreas seguras): todos os controles e informações à mão, ver todas as câmeras com
conforto, fluxo simples do dia a dia. No PC, manter profissional. Depois: tirar as faixas pretas
do vídeo, "carregando" visível sobre a imagem, aviso quando o alarme arma/desarma.

## Decisões (skill ui-ux-pro-max: estilo minimalista escuro, verde de estado)
Seguido da recomendação: fundo escuro, um só destaque (verde = ok/armado), hierarquia por
tamanho e peso, sem efeitos. **Não seguido, de propósito:** fonte do Google (Fira) e animação
com GSAP — o painel não baixa fonte nem biblioteca de animação; usa a fonte do sistema e a
única animação é o giro do "carregando".

| regra | como ficou |
|---|---|
| navegação inferior, até 5 itens, com rótulo | celular: Câmeras · Alarme · Avisos · Ajustes embaixo; PC: no cabeçalho |
| áreas seguras | cabeçalho com `safe-area-inset-top`, barra de seções com `inset-bottom`, laterais no modo paisagem, faixa de alerta abaixo do entalhe |
| toque ≥ 44 px, 8 px entre alvos | botões e chaves com `min-h-11` no celular (32–36 px no PC) |
| sem emoji como ícone | sirene, sino e volume do lucide; emoji só no texto da notificação do sistema |
| conteúdo não some atrás de barra fixa | o conteúdo reserva a altura da barra de seções |
| resposta ao toque sem mexer no layout | `:active` muda só a opacidade; foco visível com contorno |
| menos movimento | `prefers-reduced-motion` desliga o giro |
| texto ≥ 12 px, corpo 14–16 px no celular | controles em 14 px no celular, 12 px no PC |

## Telas
- **Câmeras** (a do dia a dia): só imagem. "Fotos" (nenhum vídeo correndo) ou "Ao vivo"; no
  celular, botão que alterna 1 ou 2 câmeras por linha (guardado no aparelho; com mais de 4
  câmeras começa em 2). Tocar numa câmera abre só ela: vídeo de borda a borda, na proporção do
  quadro (352×240, sem faixas pretas), lista de câmeras que rola de lado, e embaixo as zonas,
  "não é pessoa" e os testes.
- **Alarme**: estado grande, ARMAR e DESARMAR de 56 px (desarmar pede dois toques), agenda.
  No celular o cabeçalho mostra o estado e leva a esta tela; no PC, armar/desarmar ficam no
  cabeçalho, como antes.
- **Avisos**: este aparelho, o que cada câmera avisa, quantidade, saída, alarme.
- **Ajustes**: modelo e quais câmeras detectam o quê (no celular as chaves saíram de baixo de
  cada foto; no PC largo continuam lá).
- Fora da aba Câmeras o painel não pede vídeo nenhum.

## Peso
JS inicial 85,5 → 87,7 KB (brotli), CSS 4,2 → 4,9 KB. Nenhuma dependência nova.
Endereços diretos: `?vista=todas`, `?vista=camera&cam=N&evento=…` (toque na notificação),
`?aba=alarme|avisos|ajustes`.

## Alerta pelo service worker
Push de zona com o painel aberto: o service worker repassa à página, que toca e mostra a faixa
mesmo com o WebSocket reconectando. O que já chegou pelo WebSocket é ignorado (mesma visita).

## Alarme sem "atualizar"
Com o painel visível o gateway acompanha a central (`docs/specs/vigia-alarme.md`) e o estado
muda sozinho na tela; o painel só manda `alarme: ver` ao aparecer e `alarme: sai` ao ficar
oculto. Nenhum timer no painel. A linha sob o estado mostra "acompanhando a central · lida às
HH:MM". O botão "ler a central de novo" ficou, para quem quiser forçar.

## Conexão
Voltar à tela ou a rede voltar reconecta na hora (sem esperar o timer de 1,5 s). O gateway
manda um pulso a cada 30 s e encerra em ~90 s o painel que sumiu sem fechar a conexão.

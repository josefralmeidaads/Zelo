# 30/10/2026 — O Zelo caía e só voltava com alguém na máquina

Relato do cliente: *"o terminal do Zelo está fechando e estou tendo que vir na máquina do cliente
para abrir o terminal que inicia o Zelo"*. Visto de fora (pelo celular), a página não carregava.

Spec do comportamento novo: `docs/specs/partida.md`.

## A causa, provada

A tarefa "Zelo" do Windows chamava `cmd.exe /c scripts\servico.cmd`. Com token interativo
(`LogonType: InteractiveToken`), o Windows abre uma **janela de console visível** na Área de
Trabalho. Enumerando as janelas de nível superior desta máquina:

| processo | janela | classe | título |
|---|---|---|---|
| `cmd.exe` da tarefa (PID 9388) | **VISÍVEL** | `PseudoConsoleWindow` | *(vazio)* |

Fechar aquela janela mata o `cmd.exe` e, com ele, o gateway, o detector **e o laço de religar que
vive dentro do `servico.cmd`**.

**Prova independente:** em **83 partidas** registradas em `logs/servico.log` não existe **nenhuma**
linha `gateway saiu com codigo`. O gateway nunca caiu sozinho — morre a árvore inteira de uma vez.
E o único gatilho era "ao entrar no Windows": fechada a janela, o Zelo ficava fora até alguém
entrar na conta ou clicar no atalho.

Duas saídas foram descartadas com fato:

- **Opção "Oculta" da tarefa**: o Windows a ignora em tarefa com token interativo (ela esconde a
  tarefa da lista do Agendador, não a janela).
- **"Reiniciar se falhar" da tarefa**: já medido em 13/10 — derrubado, não voltou em 3 min.

## O que entrou

| camada | como | custo medido |
|---|---|---|
| não existe janela para fechar | tarefa chama `wscript.exe //B scripts\zelo-oculto.vbs`, que roda o `servico.cmd` oculto e espera | **+4,4 MB** privados, **0,09 s** de CPU uma vez |
| vigia | gatilho que repete a cada 2 min + `IgnoreNew` | **zero** no ar (a repetição é ignorada sem criar processo) |
| build quebrado não derruba a produção | sobe com o build anterior e registra | zero |
| registro diz por que saiu | `SIGHUP` no Windows = janela do console fechada | zero em regime |

O `wscript.exe` é binário do próprio Windows — o Smart App Control não barra (lição de 11/10). O
`node` do gateway e o `python` do detector seguem **os mesmos**, na mesma sessão, com o mesmo
usuário e a mesma prioridade (4 = normal): nada muda em CPU de regime, GPU ou detecção.

## Medições

### Antes × depois (conferidor do projeto, `scripts/confere-apos-reinicio.ps1`)

| item | antes | depois |
|---|---|---|
| janelas de console visíveis do Zelo | **1** (PID 9388, `PseudoConsoleWindow`) | **0** |
| ação da tarefa | `cmd.exe` | `wscript.exe` |
| vigia | nenhum | repete a cada `PT2M`, duração vazia (para sempre) |
| itens com problema | **3** | **0** |

### Prova do vigia (tarefa descartável, repetição de 1 min para não demorar)

| fase | o que foi testado | resultado |
|---|---|---|
| 1 | tarefa parada, ninguém mexendo | **subiu sozinha em 34 s** |
| 2 | no ar, 2 repetições a mais em 150 s | **pico de 1 instância** (nunca sobe cópia dupla) |
| 3 | processo morto à força | foi a "Pronta" e **voltou sozinha em 24 s** |

Na produção a repetição é de 2 min, logo o pior caso real é ~2 min.

### Regravar a tarefa não derruba o que está rodando

Medido numa tarefa de teste: `Register-ScheduledTask -Force` numa tarefa **em execução** manteve o
processo (PID 22040 antes e depois) e o estado "Em execução". Por isso a instalação foi feita com a
produção no ar, **sem o cliente sair do ar** — a única parada do dia foi o reinício em si.

### Produção depois do reinício (`reinicia-producao.ps1`, fumaça completa)

```
fumaça completa (RAM livre 1538 MB)
normal    1:15.0 2:15.0 3:15.0 4:15.0 5:15.1 6:12.2 7:12.0
econômico 1:15.0 2:15.0 3:15.0 4:15.0 5:15.0 6:12.2 7:12.0
FUMACA OK
detector: 2.91 s de CPU em 8 s, 258 MB
normal    1:15.0 2:14.9 3:14.9 4:14.8 5:15.0 6:10.3 7:10.7 8:12.5
econômico 1:15.0 2:15.0 3:14.9 4:15.0 5:15.0 6:12.6 7:12.0 8:12.5
estado: zonas 5, agendamentos 2, avisos 3
FUMACA OK
```

8 de 8 câmeras com imagem, 0 desvios de rede (canais 1–4 e câmeras 6 e 7 diretos; 5 e 8 pelo túnel,
que é o caminho delas), licença ativa, estado carregado.

## O limite que continua

Tudo isto só vale com **a conta do Windows aberta**. Se o cliente **sair da conta**, ou a máquina
reiniciar por falta de luz e parar na tela de bloqueio, nenhuma camada sobe o Zelo. Só
`instala-servico.ps1 -AoLigar` resolve (SYSTEM + gatilho ao ligar), recusado pelo dono em 18/10 —
e rodar como SYSTEM põe o detector na **sessão 0**, cuja GPU não foi medida. Entra com número ou
não entra.

Quem acessa a máquina por Área de Trabalho Remota deve **desconectar**, nunca "sair da conta".

## Escrito mas NÃO executado (precisa de administrador, decisão do dono)

- `scripts/instala-ssh-tailscale.ps1 -Instalar`: OpenSSH Server com a porta 22 liberada **só** para
  a faixa da tailnet (`100.64.0.0/10`), em vez da regra aberta que o Windows cria. Escotilha para
  consertar de qualquer máquina. Serviço ocioso ~3–5 MB, 0% de CPU, fora de qualquer caminho de
  vídeo ou detecção. `-Remover` desfaz.

  **Esta máquina tem reinício de manutenção pendente** (`CBS RebootPending = True`): o dono rodou
  o script às 13:19 e o `Add-WindowsCapability` ficou **10 minutos sem sair do lugar**, com o
  `DismHost` sem gastar CPU e o registro do DISM parado na inicialização do CBS. É a causa, não o
  Windows Update estar lento. O script passou a detectar isso e a mandar pelo caminho que não
  passa pelo Windows Update nem pelo CBS:

  ```
  winget install --id Microsoft.OpenSSH.Preview --exact --accept-package-agreements --accept-source-agreements
  ```

  (pacote da própria Microsoft, repo `PowerShell/Win32-OpenSSH`.) Ele também aceita um sshd que já
  exista, venha do recurso do Windows ou do winget. **Cuidado com o reinício pendente em si:**
  reiniciar esta máquina não é de graça — sem o `-AoLigar`, o Zelo só volta quando alguém entra
  no Windows.
- `scripts/instala-servico.ps1 -AoLigar`: ver "o limite que continua".

## Desfazer

| para | comando |
|---|---|
| voltar a tarefa como estava | `schtasks /create /tn Zelo /xml medicoes\2026-10-30_1311_tarefa-zelo-antes\Zelo.xml /f` |
| voltar só a janela (depurar) | `scripts\instala-servico.ps1 -ComJanela` |

**Armadilha encontrada e corrigida no fim da rodada.** O dono rodou o `instala-servico.ps1` por
conta às 13:11 (antes da minha execução, às 13:15) e de novo às 13:19 — idempotente, sem efeito
sobre a produção. Mas a partir da segunda vez o script "guardava" um estado que **já era o novo**:
das quatro pastas `*_tarefa-zelo-antes` de hoje, só as de 12:42 e 13:11 têm `<Command>cmd.exe`. Um
desfazer que não desfaz. O `instala-servico.ps1` passou a só guardar enquanto a tarefa ainda é a
antiga, e ele e o `confere-apos-reinicio.ps1` agora escolhem o backup filtrando por `cmd.exe`.

## Observação para o dono (não é mudança desta rodada)

`.zelo-estado.json` (gravado por último em **24/10 13:32**) traz `detectar = [1,2,3,4,5,6]`: o
canal 4 **está** detectando e as câmeras **7 (Recanto) e 8 (Casa da Roça) não estão**. O
"Estado vigente" do `CLAUDE.md` ainda diz "6 ativas: 1, 2, 3, 5, 6, 8; o canal 4 não detecta".
O gateway carregou fielmente o que está salvo — nada desta rodada mexeu nisso —, mas é cobertura
de segurança do cliente e vale conferir qual dos dois é a intenção.

## O que não foi verificado

- O vigia foi provado em tarefa descartável, **não** forçando uma queda da produção do cliente
  (custaria ~2 min sem câmera). O mecanismo é o mesmo; a prova em produção falta.
- A linha `[saida] SIGHUP: a janela do console foi fechada...` está no ar mas nunca apareceu — e
  com a tarefa sem janela não deve mais aparecer. Ela existe para a próxima vez que algo
  derrubar o Zelo por outro caminho.

# Partida do Zelo: sem janela para fechar, e volta sozinho

Comportamento esperado da partida da produção. Escrito em 30/10/2026, depois de o Zelo cair com o
cliente e só voltar quando alguém foi até a máquina abrir o terminal.

## O que estava errado

A tarefa "Zelo" do Windows chamava `cmd.exe /c scripts\servico.cmd`. Rodando na sessão do usuário
(`LogonType: InteractiveToken`), o Windows abre uma **janela de console visível** na Área de
Trabalho. Confirmado nesta máquina enumerando as janelas de nível superior:

| processo | janela | classe | título |
|---|---|---|---|
| `cmd.exe` da tarefa (PID 9388) | **VISÍVEL** | `PseudoConsoleWindow` | *(vazio)* |

Uma janela de console sem título nenhum, no meio da Área de Trabalho do cliente. Fechar aquela
janela mata o `cmd.exe` e, com ele, o gateway e o detector **de uma vez** — inclusive o laço de
religar que vive dentro do próprio `servico.cmd`.

**A prova:** em 83 partidas registradas em `logs/servico.log` não existe **nenhuma** linha
`gateway saiu com codigo`. Ou seja: o gateway nunca caiu sozinho. O que morre é a árvore inteira,
e o laço de religar morre junto.

E o único gatilho era "ao entrar no Windows". Fechada a janela, o Zelo ficava fora até alguém
entrar na conta ou clicar no atalho — daí a viagem até a máquina do cliente.

> A opção **"Oculta"** da tarefa **não resolve**: o Windows a ignora em tarefa com token
> interativo (ela só esconde a tarefa da lista do Agendador).

## Como ficou

### 1. Não existe mais janela para fechar

A tarefa chama `wscript.exe //B scripts\zelo-oculto.vbs`, e o `.vbs` roda o `servico.cmd` com
estilo de janela 0 (oculta) e **espera**. O `wscript.exe` é binário do próprio Windows — o Smart
App Control não barra, ao contrário de binário novo (lição de 11/10).

- Nada aparece na tela, na barra de tarefas ou no Alt+Tab: não há o que o cliente feche.
- O `wscript` **fica vivo** enquanto o Zelo roda (`bWaitOnReturn = True`). É isso que mantém a
  tarefa no estado "Em execução" — e o vigia abaixo depende disso.
- Medido: a técnica foi testada numa árvore de mentira (com espaço no caminho) antes de entrar —
  caminho certo, pasta de trabalho certa, nenhuma janela criada.

**Custo medido:** `+4,4 MB` de memória privada e `0,09 s` de CPU uma vez. O `node` do gateway e o
`python` do detector são **os mesmos de antes**, na mesma sessão, com o mesmo usuário e a mesma
prioridade (4 = normal). Nada muda em CPU de regime, GPU, RAM do detector ou detecção.

### 2. Vigia que custa zero: o gatilho que repete

A tarefa ganhou um segundo gatilho: **repete a cada 2 minutos, para sempre**. Com
`MultipleInstances = IgnoreNew`, enquanto o Zelo está no ar o Agendador **ignora a repetição sem
criar processo nenhum** — é a Microsoft que define assim: não executa a nova instância e não para
a que já está rodando.

| situação | o que acontece | custo |
|---|---|---|
| Zelo no ar | repetição ignorada, nenhum processo criado | **zero** de CPU, RAM e GPU |
| Zelo fora (processo encerrado, falha, janela fechada no modo antigo) | a próxima repetição sobe o Zelo | a partida normal |

Resultado: o Zelo volta **em no máximo 2 minutos, sozinho**, sem ninguém na máquina. Não há
script de verificação, nem consulta a `/saude` de minuto em minuto, nem processo parado à espera —
exatamente a mesma escolha do "Zelo rede" (recurso parado custa ~0).

### 3. Build quebrado não derruba mais a produção

`servico.cmd` saía com erro se o build falhasse. Com o vigia isso viraria uma tentativa de build a
cada 2 minutos para sempre, e o cliente ficaria sem câmera por causa de um erro de compilação.
Agora, se o build falha e **já existe** `apps/gateway/dist/index.js`, o Zelo sobe com o build
anterior e registra a linha. Só desiste se nunca houve build. Quem exige build novo conferido
continua sendo `scripts/reinicia-producao.ps1` (build + fumaça, que reprova).

### 4. O registro passa a dizer por que o Zelo saiu

No Windows o Node recebe `SIGHUP` **quando a janela do console é fechada** (documentado; o Windows
mata o processo ~10 s depois) e `SIGBREAK` no Ctrl+Break. O gateway agora escreve a linha

```
[14:32:07] [saida] SIGHUP: a janela do console foi fechada ou a sessão do Windows terminou
```

Custo: zero enquanto roda, uma linha na saída. É o que vai dizer, na próxima vez, se foi o cliente
fechando a janela ou outra coisa.

## O limite que continua

Tudo acima só vale com **a conta do Windows aberta**. Se o cliente **sair da conta**, ou a máquina
reiniciar por falta de luz e parar na tela de bloqueio, nenhuma camada sobe o Zelo: a tarefa roda
"só quando o usuário está conectado". Quem resolve isso é `instala-servico.ps1 -AoLigar` (tarefa
como SYSTEM, gatilho ao ligar a máquina), que o dono decidiu em 18/10 **não** usar. Rodar como
SYSTEM põe o detector na sessão 0 e isso precisa de medição de GPU antes de entrar — não é
decisão de desempenho tomada, é decisão em aberto.

## Aplicar e desfazer

```powershell
powershell -ExecutionPolicy Bypass -File scripts\instala-servico.ps1
```

Não precisa de administrador (a tarefa é do usuário). O estado anterior da tarefa é guardado em
`medicoes/<data>_tarefa-zelo-antes/Zelo.xml` **antes** de mexer.

| para | comando |
|---|---|
| voltar a tarefa exatamente como estava | `schtasks /create /tn Zelo /xml medicoes\2026-10-30_1311_tarefa-zelo-antes\Zelo.xml /f` |

> **Cuidado ao escolher o backup:** só serve a pasta cujo `Zelo.xml` tem `<Command>cmd.exe`. Rodar
> o `instala-servico.ps1` uma segunda vez guardava uma pasta nova que já continha o formato novo —
> um "desfazer" que não desfazia nada. O script e o conferidor agora filtram por isso sozinhos e
> imprimem o comando certo.
| voltar só a janela (depurar, sem vigia) | `scripts\instala-servico.ps1 -ComJanela` |
| tirar a tarefa | `scripts\remove-servico.ps1` |

## Como conferir que ficou certo

1. `Get-ScheduledTask -TaskName Zelo` → `State: Running`, ação `wscript.exe`.
2. Nenhuma janela de console na Área de Trabalho (e nada de Zelo no Alt+Tab).
3. `curl http://127.0.0.1:4800/saude` responde.
4. Teste do vigia: encerrar o `wscript.exe` da tarefa no Gerenciador de Tarefas e conferir que o
   Zelo volta sozinho em ≤ 2 min (`/saude` responde de novo e o detector gasta CPU).
5. Conferir que o detector gasta CPU e que chega quadro — não basta a porta 4800 responder.

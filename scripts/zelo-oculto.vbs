' Zelo: sobe o servico SEM JANELA NENHUMA (chamado pela tarefa "Zelo" do Windows).
'
' POR QUE EXISTE (30/10/2026). A tarefa chamava cmd.exe direto. Rodando na sessao do usuario, o
' Windows abria uma janela de console VISIVEL na Area de Trabalho do cliente -- confirmado nesta
' maquina enumerando as janelas de nivel superior: o cmd.exe da tarefa (PID 9388) tinha janela
' da classe PseudoConsoleWindow, VISIVEL e sem titulo. Fechar essa janela mata o cmd.exe e, com
' ele, o gateway e o detector de uma vez. Prova: em 83 partidas o registro NUNCA teve a linha
' "gateway saiu com codigo" -- o laco de religar do servico.cmd morria junto com a janela, e so
' voltava quando alguem entrava no Windows ou clicava no atalho.
'
' A opcao "Oculta" da tarefa NAO resolve: o Windows a ignora em tarefa com token interativo.
' O wscript.exe e binario do proprio Windows (o Smart App Control nao barra, ao contrario de
' binario novo) e o Run com janela 0 nao cria console visivel nenhum: nada na barra de tarefas,
' nada no Alt+Tab, logo nao ha o que o cliente feche.
'
' CUSTO MEDIDO nesta maquina: +4,4 MB de memoria privada e 0,09 s de CPU uma vez. Nada muda no
' gateway, no detector, na GPU ou na prioridade -- mesma sessao, mesmo usuario, mesmo processo
' node e mesmo python de antes. Ocioso custa zero.
'
' O True no fim (bWaitOnReturn) e essencial: o wscript FICA VIVO enquanto o Zelo roda. E isso
' que mantem a tarefa no estado "Em execucao" e faz o vigia (gatilho que repete a cada 2 min com
' "nao iniciar nova instancia") ser ignorado de graca enquanto esta tudo no ar.
Option Explicit
Dim fso, sh, pastaScripts, raiz
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
pastaScripts = fso.GetParentFolderName(WScript.ScriptFullName)
raiz = fso.GetParentFolderName(pastaScripts)
sh.CurrentDirectory = raiz
sh.Run "cmd /c """ & pastaScripts & "\servico.cmd""", 0, True

# Spec — Matheus Lab

Status: ready-for-agent
Data: 03/11/2026 · Branch: `lab/matheus-vm` · Plano: `PLANO-MATHEUS-LAB.md` · Decisões:
`docs/lab/00-grill-results.md` (GATE 0 fechado) · Segurança: `docs/lab/01-auditoria-seguranca.md`

## Problem Statement

O Zelo roda para o cliente num notebook (i5-1235U, 8 GB, Iris Xe, Windows 11) que **não está
disponível** para teste: ninguém pode entrar nele, medir, reiniciar ou instalar nada. Toda falha
que acontece lá (câmera que não volta, detector travado, reboot sem ninguém para entrar no Windows,
RAM acabando) só é descoberta pelo cliente, e corrigir exige alguém técnico. Hoje não há como
provar, antes de entregar, que o Zelo aguenta 8 câmeras com recursos iguais ou piores, se recupera
sozinho e fica estável por dias. A única máquina de teste disponível (o PC do José) é muito mais
forte, tem GPU que o OpenVINO não usa e roda a produção do José com câmeras e central reais, que não
pode ser atrapalhada.

## Solution

Um laboratório automatizado no PC do José que reproduz o Zelo da referência em condições
**calibradas por benchmark** para serem iguais ou mais severas que as do notebook, no caminho CPU, e
que:

- sobe o Zelo com 8 câmeras de mentira (gravações autorizadas, mídia sintética ou mock), sem
  nenhuma câmera física, central real, push real ou credencial real. Uma trava `ZELO_LAB=1` recusa
  subir se achar qualquer coisa real;
- injeta falhas controladas (câmera cai, congela, atrasa, oscila; processo morre ou trava; rede some;
  CPU e RAM apertam; reboot com e sem login) e mede detecção, recuperação e intervenção humana;
- roda em duas fases: **A** no host (pilha 4801, limitada) para tudo o que não exige máquina
  inteira; **B** numa VM Hyper-V Windows 11 (`ZELO-MATHEUS-LAB`) para instalação limpa, Smart App
  Control, boot, partida, rede e testes longos;
- produz evidência (PASS/FAIL com horário, injeção, tempo de detecção e de recuperação, perda de
  evento) e um diagnóstico no `/saude` (ONLINE/DEGRADED/OFFLINE) que explica falhas futuras;
- deixa explícito o que **não** prova: o caminho GPU (Iris Xe) da referência.

## User Stories

1. Como dono, quero provar que o Zelo aguenta 8 câmeras com CPU calibrada para ficar igual ou pior que o i5-1235U, para entregar sem medo de travar no cliente.
2. Como dono, quero que o laboratório nunca toque no notebook do Matheus, para não arriscar a instalação do cliente.
3. Como dono, quero que a produção do Zelo no meu PC continue no ar e sem piorar enquanto o laboratório roda, porque ela tem prioridade.
4. Como dono, quero que o código experimental fique numa branch e numa pasta separadas, para que um build do laboratório nunca suba na minha produção.
5. Como dono, quero que o Zelo em modo LAB se recuse a subir se encontrar senha, host de câmera, central ou licença reais, para que um teste nunca dispare alarme físico nem fale com câmera real.
6. Como dono, quero que um celular real inscrito nunca receba push do laboratório, mesmo com a inscrição vinda de um estado copiado.
7. Como dono, quero que a recusa do modo LAB diga exatamente qual variável a causou (sem mostrar o valor), para corrigir sem adivinhar.
8. Como dono, quero que a VM receba o código só por lista de permissão, para que `.env`, backups, estado, mídia ou credenciais nunca entrem nela.
9. Como dono, quero que nenhum commit novo leve `.env`, backup de `.env`, `.env.zip`, chave VAPID ou senha real, para parar o vazamento sem reescrever o histórico.
10. Como dono, quero um inventário dos segredos já versionados (só nomes, arquivos e commits, com `[REDACTED]`), para decidir a rotação.
11. Como dono, quero uma proposta de rotação e uma de limpeza do histórico, com ordem e riscos, para executar eu mesmo quando decidir.
12. Como dono, quero que o log de gravação nunca imprima a senha do DVR, porque hoje imprime.
13. Como dono, quero oito câmeras de mentira que o Zelo trate como câmeras, sem nada de especial no código de produção.
14. Como testador, quero mandar cada câmera de mentira parar, voltar, congelar, atrasar, reiniciar ou oscilar por comando, para reproduzir a falha que quiser.
15. Como testador, quero amostras de dia e de noite (pessoa, veículo, vazio, mudança de luz) fora do git, para medir detecção além de estabilidade.
16. Como testador, quero que o laboratório funcione mesmo sem nenhuma gravação real, com mídia sintética, para não depender de câmera física.
17. Como testador, quero um preflight do host que diga se a máquina tem o necessário (Windows, CPU, RAM, disco, virtualização, Hyper-V, ferramentas, permissões), em JSON e em texto.
18. Como testador, quero saber o dispositivo OpenVINO efetivamente usado (CPU, não só "AUTO") em cada relatório.
19. Como testador, quero um coletor de métricas que registre CPU e RAM por processo, quadros por segundo, ms de inferência, quadros perdidos, reconexões, reinícios e tempos de partida e de recuperação.
20. Como testador, quero uma linha de base de 1 hora com as 8 câmeras antes de qualquer teste de falha, para ter com o que comparar.
21. Como testador, quero dois perfis calibrados por benchmark (nominal 8 GB e worst-case 6 GB), para não depender de equivalência de vCPU.
22. Como testador, quero descer de 4 para 3 e 2 vCPU e de 8 até 4 GB, para achar o limite sem mudar o perfil nominal.
23. Como testador, quero cada teste de falha (C01–C22) com PASS/FAIL, horário, injeção, tempo de detecção, tempo de recuperação, intervenção humana, perda de evento e evidência.
24. Como dono, quero que toda falha recuperável volte sem ninguém mexer (abrir PowerShell, rodar script, reiniciar processo, trocar IP, usar git, configurar Python, abrir o Claude). Se precisar, é FAIL.
25. Como dono, quero saber por evidência se o Zelo volta sozinho depois de reboot ou falta de luz com e sem login (AtLogOn × AtStartup), para decidir a partida com dados.
26. Como dono, quero que a VM tenha checkpoints (Windows limpo, dependências, Zelo instalado, RTSP de mentira, baseline), para voltar a um ponto conhecido antes de cada teste destrutivo.
27. Como dono, quero o `/saude` dizendo ONLINE, DEGRADED ou OFFLINE, com uptime e reinícios do gateway e do detector, dispositivo, estado de cada câmera e a última falha (categoria, horário, causa, recuperação automática ou manual e tempo), para explicar falhas futuras sem acesso à máquina.
28. Como cliente, quero ver no painel um estado claro quando uma câmera ou o detector está com problema e quando voltou, sem o painel ficar mais pesado.
29. Como dono, quero testes de 2 h, 8 h, 24 h e 72 h com falhas injetadas, para provar estabilidade, ausência de vazamento de RAM e zero intervenção.
30. Como dono, quero um relatório de 72 h com uptime, quedas e recuperações de cada processo e câmera, RAM inicial e final, CPU e inferência (média, p95, máx.), disponibilidade e falhas não recuperadas.
31. Como próxima sessão do Claude, quero um handoff e um `lab/state/progresso.json` atualizados antes de cada reboot, troca de sessão ou teste longo, para continuar sem a memória da sessão anterior.
32. Como dono, quero que bugs achados pelo chaos virem teste de regressão (reproduz → falha → corrige → passa), para não voltarem.
33. Como dono, quero que o laboratório pare antes de qualquer ação destrutiva, rotação de segredo, reescrita de histórico, `--force` ou acesso ao equipamento do Matheus.
34. Como revisor (ChatGPT), quero a branch no GitHub ao fim de cada gate, com verificação de segredos antes do push, para revisar sem receber credencial.
35. Como dono, quero otimização de desempenho só depois da estabilidade, e sempre A/B intercalado que confere a detecção, nunca "a CPU caiu" sozinho.

## Implementation Decisions

### Ambientes e isolamento
- **Referência:** `feat/partida-sem-janela` (só leitura). **Funcional:** `computador_jose` (produção do José, intocada). **Experimental:** `lab/matheus-vm`, numa **worktree própria** (`Documents\Zelo-lab`), com dependências próprias (`node_modules`, `.venv`). O código das duas primeiras é idêntico; o laboratório testa o código da referência.
- Correções feitas no laboratório só vão para outra branch por decisão do dono. Deploy no Matheus nunca sai do laboratório.
- Produção do José tem prioridade: antes de teste pesado, conferir o `/saude` da 4800 e a RAM livre do host. A fase A roda com afinidade de CPU e teto de RAM; a fase B tem CPU e RAM fixos na VM.

### Fase A (host) e fase B (VM)
- **A — host, pilha de laboratório:** derivada da pilha 4801 existente, em porta própria, com `ZELO_LAB=1`, as 8 câmeras de mentira e o `.env` gerado. O detector roda em `CPU` explícito (registrado como dispositivo efetivo). Cobre baseline, C01–C08, C10–C14, C19–C22 e os testes de 2 h/8 h.
- **B — VM `ZELO-MATHEUS-LAB`:** Hyper-V, geração 2, vTPM, Secure Boot, Windows 11 de ISO oficial (hash conferido), 4 vCPU, 8192 MB fixos (memória dinâmica desligada), VHDX ~100 GB, switch **interno** (sem rota para a rede real nem para o Tailscale; só o host). Checkpoints `00-WINDOWS-LIMPO`, `01-DEPENDENCIAS`, `02-ZELO-INSTALADO`, `03-RTSP-MOCK`, `04-BASELINE`, mais um antes de cada teste destrutivo. Cobre instalação limpa, Smart App Control, C09, C15–C18, perfis calibrados, degradação de vCPU/RAM e os testes de 24 h/72 h.
- Ligar o Hyper-V no host é mudança de Windows aprovada pelo dono (G04): script com o estado anterior salvo em `medicoes/`, como desfazer, handoff antes do reboot.

### Calibração (G02, LAB-R1/R2)
- Âncora: o bench histórico do i5-1235U no **mesmo modelo FP32 em CPU** (54 ms; INT8 37,4 ms). A CPU da VM é limitada (teto de processador do Hyper-V) até o mesmo bench dar ≥ a âncora. O relatório nunca diz "VM = i5-1235U".
- Perfis: `MATHEUS-NOMINAL` (8 GB, CPU calibrada, 6 câmeras detectando como a produção) e `MATHEUS-WORST-CASE` (6 GB, mesma CPU). Varredura de limite: 4/3/2 vCPU × 8/7/6/5/4 GB, sem mudar o nominal.
- Caminho GPU (Iris Xe): **fora**. Vai para a lista de riscos não cobertos.

### Trava do modo LAB (`ZELO_LAB=1`, G07)
- Módulo novo e puro em cada processo, com a mesma interface: recebe o ambiente **já carregado** (depois do dotenv) e devolve a lista de recusas (variável + motivo, **sem valor**). Gateway e detector chamam na partida. Com recusa: mensagem clara no registro e saída com código próprio, que o supervisor **não** fica religando em laço.
- Regras (fail-closed, por estrutura, sem guardar hash de segredo):
  - todo host de câmera (`DVR_HOST`, `ZELO_RTSP_<n>`, `ZELO_HOSTS_<n>`) tem de ser loopback ou estar na lista de redes do laboratório (`ZELO_LAB_REDES`, padrão só loopback);
  - `ZELO_BUSCA_<n>` e `ZELO_MAC_<n>` proibidos (a busca varre a rede real);
  - central: `ALARME_MAC`/`ALARME_SENHA` só com `ZELO_ALARME_NUVEM` loopback/laboratório; o Cloud da Intelbras, nunca;
  - licença: desligada, ou URL loopback/laboratório;
  - `ZELO_HOST` (onde o gateway escuta) só loopback ou rede do laboratório;
  - push: na hora do envio, endpoint fora de loopback/laboratório é descartado e registrado (segunda trava, para inscrição real que venha num estado copiado).
- Os casos de teste ficam num **único arquivo de casos compartilhado** (entrada → recusas esperadas), lido pelos testes do gateway e do detector, para as duas implementações não divergirem.
- Sem `ZELO_LAB`, nada muda e o custo é zero.

### Câmeras de mentira (RTSP mock)
- Evolui o `scripts/rtsp-teste.py` existente (Python puro, na `.venv`, sem binário novo, H.264/HEVC sem recodificar): 8 servidores independentes e uma porta de controle local por câmera, com os comandos START, STOP, FREEZE (conexão aberta, sem pacote), DELAY (ms por resposta/pacote), RESTART (derruba as conexões e volta) e INTERMITTENT (ciclos de queda/volta com período dado). Só escuta em loopback ou na rede do laboratório.
- Mídia em `lab/media/cam01..cam08` (fora do git), com um manifesto (fonte, autorização, codec, resolução, duração, cena) versionado sem a mídia. Fonte em ordem: gravação curta autorizada do ambiente do José, sem alterar câmera nem DVR (G08) → mídia sintética gerada (padrão de teste do FFmpeg com objetos em movimento e troca de luz) → clone de outra câmera.

### Métricas e diagnóstico
- Coletor do laboratório, fora do runtime: amostra CPU/RAM por processo (detector, gateway, navegador), lê o `/saude` e o registro do detector (inferência ms, q/s, reconexões, quedas) e grava em `lab/runs/<id>/` (fora do git) um resumo versionável sem segredo.
- `/saude` evolui (sem sistema novo): estado geral ONLINE/DEGRADED/OFFLINE; uptime e reinícios do gateway e do detector; **dispositivo efetivo** do detector; estado por câmera; última falha (categoria, horário, causa) e como voltou (automático/manual, tempo). Custo zero sem pergunta, como hoje. Mudança de formato passa por `@zelo/protocol` quando chegar ao painel.
- UI do diagnóstico só no GATE 13 (ui-ux-pro-max → impeccable), sem pesar no painel.

### Chaos
- Cada teste C01–C22 é um roteiro que: confere a pré-condição, injeta, mede detecção e recuperação pelo `/saude` e pelo coletor, registra intervenção humana (sempre 0 no roteiro; > 0 = FAIL) e perda de evento (eventos conhecidos na mídia × avisos/zonas registrados), e grava a evidência.
- Metas iniciais (G09): câmera ≤ 60 s depois que o stream volta; detector/gateway ≤ 30 s; painel ≤ 15 s; quadro ≤ 3 min depois do logon ou da partida; RAM ≤ +10% em 72 h depois da 1ª hora. Refinar só com evidência, registrando o porquê.
- Partida (G10): hipóteses A (AtLogOn + vigia de 2 min) e B (AtStartup como SYSTEM, `-AoLigar`), cada uma com reboot com e sem login, boot sem câmera e boot antes da rede. Decisão final do dono, com o relatório.

### Segurança (SEC-1)
- Verificador de segredos versionado: recusa commit/push que adicione ou altere `.env`, `.env.*` (menos o `.env.example`), `*.bak` de env, `.env.zip`, `.zelo-push.json` ou qualquer arquivo com um valor real do `.env` (comparação em memória, saída só com nome da variável e arquivo). Roda como hook de pre-commit e pre-push e antes de cada push de gate.
- Inventário, proposta de rotação e proposta de limpeza histórica são documentos; **nada** é executado sem o dono.

## Testing Decisions

- Um bom teste olha só o comportamento externo: entrada → recusas, comando → o que o cliente RTSP vê, falha injetada → o que o `/saude` diz. Nada de testar detalhe interno.
- **Seams** (do mais alto para o mais baixo):
  1. **Trava LAB** — função pura de cada processo, alimentada pelo arquivo de casos compartilhado. Prior art: `apps/gateway/test/*.test.ts` (`node --test`) e `apps/detector/tests/test_config.py`.
  2. **Envio de push** — a trava no ponto de envio, com endpoint falso × real. Prior art: `apps/gateway/test/push.test.ts`.
  3. **Câmera de mentira** — servidor real em loopback, cliente RTSP de teste (PyAV), cada comando com o efeito visto pelo cliente. Prior art: `scripts/bateria/ack_rtsp.py`, `apps/detector/tests/test_vivo.py`.
  4. **`/saude`** — função que monta o corpo a partir do estado (extraída do handler), testada com estados de exemplo. Prior art: `apps/gateway/test/locais.test.ts`.
  5. **Verificador de segredos** — repositório temporário com `.env` de mentira: commit permitido × recusado.
  6. **Máscara do log de gravação** — a função que formata a URL para o log. Prior art: a máscara Xiongmai do `memory.md`.
  7. **Ponta a ponta** — os roteiros de chaos contra a pilha LAB são os testes de aceitação (PASS/FAIL), não testes unitários.
- Sem TDD artificial em script declarativo (criação de VM, preflight): esses são verificados pela execução e pelo relatório.

## Out of Scope

- Qualquer acesso, medida, instalação ou mudança no notebook do Matheus, nas câmeras, no DVR, na central, no CareCam, na rede Intelbras ou nas rotas do Tailscale.
- Homologar o caminho GPU (Iris Xe) ou a decodificação por GPU.
- Reescrever histórico, `push --force`, rotacionar credenciais, apagar branch/tag remota (só proposta).
- Mudar a tarefa "Zelo" da produção do José ou do Matheus (a decisão de partida é do dono, com o relatório).
- Redesenho do painel além da superfície de diagnóstico.

## Further Notes

- **Limitações da simulação:** vCPU do Hyper-V sobre o i5-13400F (núcleos P/E diferentes, sem limite de energia de 15 W); sem GPU compartilhando RAM (compensado pelo perfil de 6 GB); rede do laboratório sem o Tailscale real (atraso e perda simulados); mídia sintética não mede precisão real.
- **Rollback:** tudo do laboratório vive na `lab/matheus-vm` e em `Documents\Zelo-lab` (`git worktree remove`); tag `backup/2026-11-03-antes-matheus-lab`; VM por checkpoints; Hyper-V desligado com o script de desfazer.
- **Handoff e reboot:** antes de reboot do host, troca de sessão ou teste longo: atualizar `lab/state/progresso.json`, commit, handoff em `%TEMP%` + cópia em `lab/state/handoff-*.md`, próxima ação escrita. Ao voltar: CLAUDE.md → plano → handoff → progresso → git status → ticket.
- **Gates:** os do §37 do plano; cada gate aprovado → verificador de segredos → push normal.
- `CHATGPT_REVIEW_NEEDED` abertos: nenhum novo (LAB-R1, LAB-R2 e SEC-1 foram decididos pelo dono em 03/11).

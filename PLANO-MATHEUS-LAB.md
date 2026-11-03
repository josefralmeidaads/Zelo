# ZELO — MATHEUS LAB
## Plano Mestre Automatizado para Claude Code

## 0. MISSÃO

Construir um laboratório automatizado do Zelo no computador do José que permita reproduzir, testar, degradar, quebrar, recuperar, medir e otimizar o sistema sem utilizar o notebook real do Matheus.

O objetivo final não é apenas "fazer funcionar".

O objetivo é demonstrar que o Zelo:

1. funciona em recursos equivalentes ou inferiores ao ambiente histórico do Matheus;
2. recupera-se automaticamente de falhas;
3. não depende da RTX 5070 para passar na homologação;
4. suporta oito câmeras;
5. continua funcionando após falhas de RTSP/rede/processos;
6. volta automaticamente após reboot;
7. permanece estável por 8h, 24h e 72h;
8. não exige intervenção técnica do Matheus em falhas recuperáveis;
9. possui diagnóstico suficiente para explicar futuras falhas.

---

# 1. REGRA ABSOLUTA — NOTEBOOK DO MATHEUS

O notebook real do Matheus está FORA DO LABORATÓRIO.

Nenhuma etapa pode depender de:

- acesso ao notebook;
- SSH;
- Tailscale até ele;
- Assistência Rápida;
- execução remota;
- coleta nova de métricas;
- instalação;
- reinicialização;
- alteração de Windows;
- alteração de Zelo;
- alteração de câmera;
- alteração de rede.

`feat/partida-sem-janela` deve ser tratada como REFERÊNCIA HISTÓRICA/LÓGICA do ambiente.

Não como máquina disponível.

---

# 2. AMBIENTES

## Referência Matheus

Branch:

`feat/partida-sem-janela`

Hardware histórico:

- Intel Core i5-1235U
- 8 GB RAM
- Intel Iris Xe
- Windows
- OpenVINO
- 8 câmeras

---

## Host José

Branch inicial:

`computador_jose`

Hardware:

- Intel Core i5-13400F
- 32 GB RAM
- NVIDIA RTX 5070
- Windows 10 Pro
- Hyper-V disponível
- Zelo funcionando atualmente
- 8 câmeras funcionando
- alarme funcionando
- rede/Tailscale funcionando

IMPORTANTE:

O funcionamento atual deve ser preservado.

O laboratório não pode transformar o ambiente funcional do José em ambiente descartável.

---

# 3. BRANCHES

Tratar:

`feat/partida-sem-janela`

como referência Matheus.

Tratar:

`computador_jose`

como ambiente funcional José.

Criar, se ainda não existir:

`lab/matheus-vm`

a partir de:

`computador_jose`

Toda infraestrutura experimental deve ficar nessa branch ou em branches derivadas dela.

Nunca desenvolver experimentalmente diretamente em:

`feat/partida-sem-janela`

ou:

`computador_jose`.

---

# 4. SKILLS OBRIGATÓRIAS

Este projeto utilizará explicitamente:

- grill-me
- to-spec
- to-tickets (ou to-ticket somente se esse for exatamente o nome instalado)
- implement
- code-review
- tdd
- impeccable
- ui-ux-pro-max
- handoff
- findskills

Antes de começar:

1. liste as skills realmente disponíveis;
2. confirme os nomes exatos;
3. leia as instruções/SKILL.md delas quando necessário;
4. não presuma comportamento pelo nome;
5. documente qualquer diferença entre o nome solicitado e o instalado.

Também reutilize as skills e agents específicos já existentes no Zelo.

---

# 5. ORQUESTRAÇÃO DAS SKILLS

O fluxo principal deve ser:

GRILL
↓
SPEC
↓
TICKETS
↓
TDD
↓
IMPLEMENT
↓
CODE REVIEW
↓
VALIDAÇÃO
↓
HANDOFF

Não pule diretamente de uma ideia para implementação quando a alteração for relevante.

---

# 6. GRILL-ME — PRIMEIRO GATE

Antes de implementar o laboratório, execute a skill:

`grill-me`

Objetivo:

tentar destruir intelectualmente este plano antes que ele vire código.

Grill especificamente:

- estratégia Hyper-V;
- aproximação do i5-1235U;
- limitação de RAM;
- ausência da Iris Xe real;
- OpenVINO CPU;
- isolamento da RTX 5070;
- oito RTSP mocks;
- gravações;
- rede;
- chaos engineering;
- métricas;
- watchdogs;
- reboot;
- recuperação;
- segurança;
- segredos;
- branches;
- rollback;
- critérios PASS/FAIL;
- testes 72h.

Quando uma resposta já estiver determinada neste documento, use-a como decisão existente.

Não fique perguntando novamente ao usuário decisões já estabelecidas.

Se encontrar uma ambiguidade que possa alterar significativamente segurança ou arquitetura e não puder resolvê-la pelo repositório, registre-a.

Resultado:

`docs/lab/00-grill-results.md`

---

# 7. AUDITORIA DO REPOSITÓRIO

Antes da SPEC:

leia:

- CLAUDE.md
- memory.md
- TODO*
- README*
- docs/**
- .claude/agents/**
- .claude/skills/**
- scripts/**
- apps/detector/**
- apps/gateway/**
- apps/panel/**
- testes
- logs relevantes

Compare:

`feat/partida-sem-janela`

versus:

`computador_jose`.

Classifique diferenças como:

CODE  
CONFIG  
SECRET  
STATE  
MODEL  
MEDIA  
LOG  
MACHINE-SPECIFIC

Não misture configuração do José com alteração genérica do Zelo.

---

# 8. AUDITORIA DE SEGURANÇA — P0

Procure no estado atual e histórico relevante:

- .env
- .env.*
- *.bak
- env backups
- ZIPs
- RTSP URLs
- passwords
- tokens
- private keys
- push credentials
- Tailscale credentials
- Intelbras credentials
- Xiongmai credentials
- CareCam credentials
- certificados
- arquivos de licença sensíveis
- logs com segredos

Nunca imprima segredo.

Sempre:

`[REDACTED]`

Produza:

`docs/lab/01-auditoria-seguranca.md`

Não execute automaticamente:

- push --force;
- history rewrite;
- revogação de credencial;
- alteração de senha real;
- exclusão de branch/tag remota.

Essas ações exigem decisão humana.

---

# 9. TO-SPEC

Após grill + auditoria, utilize:

`to-spec`

Transforme o objetivo em uma especificação durável.

Produza uma SPEC contendo:

- problema;
- objetivo;
- não objetivos;
- arquitetura;
- requisitos funcionais;
- requisitos não funcionais;
- segurança;
- isolamento;
- virtualização;
- RTSP mock;
- observabilidade;
- testes;
- chaos engineering;
- critérios de aceitação;
- limitações da simulação;
- rollback;
- handoff/reboot;
- gates.

Salvar conforme o mecanismo da skill.

Se houver opção de especificação local, manter também referência clara em:

`docs/lab/SPEC-MATHEUS-LAB.md`

---

# 10. TO-TICKETS

Depois da SPEC aprovada internamente, utilize:

`to-tickets`

Divida em tickets pequenos e independentes.

Cada ticket deve caber idealmente em um contexto de implementação.

Exemplo:

LAB-001 — preflight host  
LAB-002 — Hyper-V  
LAB-003 — criação VM  
LAB-004 — bootstrap Windows  
LAB-005 — modo LAB  
LAB-006 — RTSP mock  
LAB-007 — oito streams  
LAB-008 — métricas  
LAB-009 — baseline  
LAB-010 — perfil Matheus  
LAB-011 — CPU degradation  
LAB-012 — RAM degradation  
LAB-013 — RTSP chaos  
LAB-014 — process chaos  
LAB-015 — network chaos  
LAB-016 — reboot recovery  
LAB-017 — diagnóstico  
LAB-018 — UI diagnóstico  
LAB-019 — 8h  
LAB-020 — 24h  
LAB-021 — 72h  
LAB-022 — relatório final

Declare dependências explicitamente.

Não crie um ticket gigante "Construir laboratório".

---

# 11. TDD

Toda mudança com seam testável deve utilizar:

`tdd`

Fluxo obrigatório:

RED
↓
GREEN
↓
REFACTOR

Antes de alterar código para corrigir um bug:

tente primeiro reproduzi-lo.

Para bugs encontrados no chaos:

1. criar reprodução;
2. obter FAIL;
3. implementar correção mínima;
4. obter PASS;
5. manter teste de regressão.

Não usar TDD artificial para arquivos puramente declarativos onde não exista seam útil.

---

# 12. IMPLEMENT

Para cada ticket:

utilize:

`implement`

Implementar um ticket por vez.

Não misture tickets independentes.

Após implementação:

- typecheck;
- testes específicos;
- testes relevantes;
- full suite no gate apropriado;
- code review;
- commit.

---

# 13. CODE-REVIEW

Depois de cada implementação significativa:

execute:

`code-review`

Revisar em pelo menos duas dimensões:

## SPEC

A implementação realmente resolve o ticket?

## STANDARDS

A implementação respeita:

- CLAUDE.md;
- arquitetura Zelo;
- segurança;
- performance;
- Windows;
- OpenVINO;
- testes;
- convenções existentes?

Problema encontrado pelo review volta ao ciclo:

TDD → IMPLEMENT → CODE-REVIEW.

---

# 14. HANDOFF — REGRA FUNDAMENTAL

Use `handoff` sempre que houver:

- necessidade de reboot do HOST;
- reboot importante da VM;
- encerramento de sessão;
- mudança grande de fase;
- teste de longa duração;
- troca de contexto;
- contexto ficando excessivamente grande;
- pausa manual;
- falha que impeça continuação;
- passagem para nova sessão Claude Code.

Antes de qualquer reboot do HOST:

OBRIGATORIAMENTE:

1. atualizar Git;
2. atualizar estado;
3. salvar relatórios;
4. executar handoff;
5. registrar próximo passo;
6. somente então solicitar/executar reboot.

O handoff deve permitir que uma sessão completamente nova continue sem depender da memória da sessão anterior.

---

# 15. HANDOFF PERSISTENTE DO ZELO

Além do arquivo produzido pela skill handoff, mantenha:

`lab/state/progresso.json`

Campos mínimos:

- fase;
- ticket;
- status;
- branch;
- commit;
- testes executados;
- último resultado;
- próxima ação;
- reboot_pendente;
- VM;
- checkpoint;
- bloqueios.

Não incluir segredos.

Após nova sessão:

primeiro leia:

1. CLAUDE.md;
2. PLANO-MATHEUS-LAB.md;
3. handoff mais recente;
4. lab/state/progresso.json;
5. git status;
6. ticket atual.

Somente depois execute comandos.

---

# 16. FINDSKILLS

`findskills` NÃO deve ser usado para acumular skills.

Use apenas quando existir uma lacuna concreta.

Exemplos:

"Precisamos simular degradação de rede Windows e nenhuma skill atual cobre isso."

"Precisamos automatizar Hyper-V e uma skill especializada poderia reduzir risco."

Fluxo:

NECESSIDADE
↓
findskills
↓
encontrar candidatos
↓
analisar origem
↓
analisar SKILL.md
↓
analisar scripts
↓
analisar permissões
↓
decidir se realmente agrega

Nunca instalar automaticamente uma skill desconhecida apenas porque apareceu na busca.

Se uma nova skill for realmente necessária e sua instalação executar código externo ou exigir permissões relevantes:

registrar recomendação e solicitar aprovação humana.

---

# 17. HYPER-V PREFLIGHT

Criar:

`tools/matheus-lab/host/preflight.ps1`

Verificar:

- Windows 10 Pro;
- build;
- CPU;
- RAM;
- disco;
- virtualização;
- Hyper-V;
- PowerShell;
- Git;
- Node;
- Python;
- uv;
- rede;
- permissões.

Relatórios:

`lab/reports/host-preflight.json`

`lab/reports/host-preflight.md`

---

# 18. HYPER-V

Se Hyper-V estiver habilitado:

continuar.

Se estiver disponível mas desabilitado:

salvar HANDOFF primeiro.

Depois habilitar os componentes necessários.

Se reboot for necessário:

HANDOFF obrigatório.

Estado:

`reboot_pendente=true`

Depois reiniciar.

Após o usuário abrir Claude Code novamente:

retomar pelo HANDOFF.

Nunca assumir que a sessão anterior sobreviveu.

---

# 19. VM

Criar:

`ZELO-MATHEUS-LAB`

Inicial:

- Windows 10;
- Generation apropriada;
- 4 vCPU;
- 8192 MB RAM;
- Dynamic Memory OFF inicialmente;
- VHDX ~100 GB;
- Hyper-V;
- rede isolável;
- checkpoints.

Não utilizar ISO não oficial.

Se uma ISO oficial não estiver disponível:

parar somente nesse ponto e explicar exatamente o necessário.

---

# 20. CHECKPOINTS

Criar:

`00-WINDOWS-LIMPO`

`01-DEPENDENCIAS`

`02-ZELO-INSTALADO`

`03-RTSP-MOCK`

`04-BASELINE`

Antes de testes destrutivos:

checkpoint adicional quando apropriado.

---

# 21. MODO LAB

Criar/projetar modo seguro.

Exemplo:

`ZELO_LAB=true`

No LAB:

PROIBIDO:

- alarme físico;
- push real;
- comandos físicos;
- dependência das câmeras Matheus;
- credenciais reais.

Permitido:

- alarme mock;
- push mock;
- RTSP mock;
- eventos simulados;
- falhas artificiais.

---

# 22. CÂMERAS

O laboratório deve funcionar sem câmeras reais.

Utilizar gravações representativas.

Não versionar mídia privada.

Estrutura:

lab/media/cam01  
...  
lab/media/cam08

Ideal:

- dia;
- noite;
- pessoa;
- veículo;
- vazio;
- movimento;
- mudança de luz.

---

# 23. RTSP MOCK

Criar oito streams independentes.

Cada stream deve permitir:

START  
STOP  
FREEZE  
DELAY  
RESTART  
INTERMITTENT

O Zelo deve tratá-los como câmeras.

---

# 24. BASELINE

Com 8 streams:

RTSP
→ PyAV
→ Detector
→ OpenVINO CPU
→ Gateway
→ WebSocket
→ Panel
→ Alarm Mock

Executar inicialmente ~1 hora.

Medir:

- CPU;
- RAM;
- FPS;
- inference ms;
- dropped frames;
- reconnects;
- restarts;
- startup;
- recovery.

---

# 25. PERFIL MATHEUS

Nunca afirmar:

"VM = i5-1235U".

A VM é uma aproximação.

Calibrar usando medições históricas existentes.

Testar:

4 vCPU  
3 vCPU  
2 vCPU

RAM:

8 GB  
7 GB  
6 GB  
5 GB  
4 GB quando possível.

Criar:

`MATHEUS-WORST-CASE`

Objetivo:

ser equivalente ou mais severo que o comportamento histórico conhecido.

---

# 26. RTX 5070

A RTX 5070 NÃO pode validar o perfil Matheus.

No relatório registrar o dispositivo OpenVINO efetivamente usado.

Não basta:

`AUTO`

Precisamos saber:

`CPU`

ou dispositivo real.

---

# 27. CHAOS ENGINEERING

Criar tickets/testes para:

C01 detector kill  
C02 gateway kill  
C03 câmera única offline  
C04 quatro câmeras offline  
C05 oito câmeras offline  
C06 RTSP freeze  
C07 RTSP intermittent  
C08 latency  
C09 network loss  
C10 CPU pressure  
C11 RAM pressure  
C12 detector hang  
C13 WebSocket loss  
C14 browser disconnect  
C15 boot without cameras  
C16 boot before network  
C17 VM reboot  
C18 automatic startup  
C19 repeated reconnects  
C20 prolonged outage  
C21 recovery after outage  
C22 long-running stability

Cada teste:

PASS/FAIL  
timestamp  
injection  
detection time  
recovery time  
human intervention  
event loss  
evidence

---

# 28. REGRA DE OURO

Falha recuperável:

`intervenção humana = 0`

Se Matheus teria que:

- abrir PowerShell;
- executar script;
- reiniciar processo;
- alterar IP;
- executar Git;
- configurar Python;
- abrir Claude;

então:

FAIL.

---

# 29. UI-UX-PRO-MAX

Utilizar `ui-ux-pro-max` somente quando chegarmos à superfície visual do diagnóstico/painel.

Objetivo:

avaliar:

- arquitetura de informação;
- hierarquia;
- dashboard;
- estados das câmeras;
- estado do detector;
- alertas;
- saúde;
- erro;
- recuperação;
- mobile;
- desktop;
- legibilidade.

Não utilizar para backend.

Não redesenhar o Zelo inteiro sem necessidade.

Preservar identidade visual existente quando possível.

---

# 30. IMPECCABLE

Após a UI funcional existir:

utilizar `impeccable`.

Ordem:

UI funcional
↓
ui-ux-pro-max
↓
implementação
↓
impeccable critique/audit
↓
correções
↓
impeccable polish/harden quando apropriado

Foco:

- clareza;
- hierarquia;
- acessibilidade;
- consistência;
- responsividade;
- estados de erro;
- estados offline;
- estados degradados;
- UX operacional.

Não permitir que refinamento visual prejudique performance do painel.

---

# 31. DIAGNÓSTICO ZELO

Avaliar evolução do `/saude` existente antes de criar outro sistema.

Objetivo conceitual:

ZELO ONLINE/DEGRADED/OFFLINE

Gateway:
uptime/restarts

Detector:
uptime/restarts/device

CPU/RAM

Câmeras:
estado individual

Tailscale/rede quando aplicável

Última falha:
categoria
horário
causa

Recuperação:
automática/manual
tempo

---

# 32. TESTES LONGOS

Gates:

2h  
8h  
24h  
72h

Não deixar simplesmente parado.

Injetar falhas controladas.

Antes de iniciar teste longo:

HANDOFF.

Registrar PID/processos/estado/início.

Depois:

nova sessão pode continuar pela documentação.

---

# 33. TESTE 72H

Relatório:

uptime  
gateway crashes  
detector crashes  
automatic recoveries  
RTSP failures  
RTSP recoveries  
human interventions  
RAM initial/final  
possible leak  
CPU avg/p95/max  
inference avg/p95/max  
availability  
unrecovered failures

Objetivo:

human intervention = 0

para falhas recuperáveis.

---

# 34. PERFORMANCE

Somente depois de estabilidade.

Testar A/B:

YOLO26n / YOLO26s  
resoluções  
FPS  
PyAV  
buffers  
frame skipping  
OpenVINO threads  
concorrência  
mecanismos adaptativos

Nunca aceitar:

"CPU caiu"

como única evidência.

Verificar impacto na detecção.

---

# 35. TDD PARA BUGS

Quando chaos descobrir:

"detector não recupera após condição X"

não corrigir diretamente.

Fluxo:

TDD
↓
reproduzir X
↓
RED
↓
IMPLEMENT
↓
GREEN
↓
REFACTOR
↓
CODE-REVIEW

Isso transforma cada falha encontrada em regressão permanente.

---

# 36. COMMITS

Commits pequenos.

Exemplos:

lab: adiciona preflight Hyper-V  
lab: cria automação da VM  
lab: adiciona RTSP mock  
lab: adiciona métricas  
test: reproduz travamento do detector  
fix: recupera detector após stream congelado  
ui: adiciona estado degradado da câmera

Nunca misturar várias correções independentes.

---

# 37. GATES

GATE 0
grill concluído

GATE 1
auditoria segurança

GATE 2
spec

GATE 3
tickets

GATE 4
Hyper-V

GATE 5
VM

GATE 6
Zelo LAB

GATE 7
8 RTSP

GATE 8
baseline

GATE 9
Matheus Worst Case

GATE 10
chaos

GATE 11
P0/P1 resolvidos

GATE 12
performance

GATE 13
UI/diagnóstico

GATE 14
code review global

GATE 15
2h

GATE 16
8h

GATE 17
24h

GATE 18
72h

GATE 19
relatório

GATE 20
release candidate

Não pular gate.

---

# 38. CONDIÇÕES DE PARADA HUMANA

Parar automaticamente antes de:

- acessar equipamento Matheus;
- alterar câmera física;
- disparar alarme físico;
- enviar push real;
- reescrever histórico;
- push --force;
- apagar branch/tag remota;
- rotacionar segredo real;
- alterar BIOS;
- apagar VM desconhecida;
- causar risco aos dados do HOST;
- deploy no Matheus.

Produzir HANDOFF antes de parar quando apropriado.

---

# 39. AUTONOMIA

Fora das condições anteriores:

você está autorizado a:

- analisar;
- criar branch lab;
- criar arquivos;
- executar testes;
- criar VM;
- configurar VM;
- criar checkpoints;
- instalar dependências do projeto;
- criar RTSP mocks;
- executar TDD;
- implementar tickets;
- executar code-review;
- executar chaos no LAB;
- gerar relatórios;
- fazer commits na branch LAB;
- utilizar handoff;
- continuar para o próximo ticket quando o atual passar.

Não pedir confirmação para cada comando normal.

---

# 40. CHATGPT

ChatGPT é o revisor externo.

Quando encontrar:

- resultado contraditório;
- dúvida arquitetural importante;
- decisão de segurança;
- benchmark suspeito;
- problema sem causa;
- duas soluções igualmente plausíveis;

registre:

`CHATGPT_REVIEW_NEEDED`

com:

- contexto;
- evidências;
- alternativas;
- pergunta objetiva.

O usuário poderá então levar isso ao ChatGPT.

Não utilizar Codex.

---

# 41. EXECUÇÃO INICIAL

Agora:

1. leia este documento integralmente;
2. confirme skills disponíveis;
3. leia as SKILL.md necessárias;
4. leia CLAUDE.md;
5. leia agents/skills Zelo;
6. examine git status;
7. compare as branches;
8. execute grill-me;
9. audite segurança;
10. execute to-spec;
11. execute to-tickets;
12. crie/use lab/matheus-vm;
13. inicie tickets em ordem de dependência;
14. use tdd quando houver seam testável;
15. use implement;
16. execute code-review;
17. faça commits pequenos;
18. use handoff em reboots/transições;
19. prossiga automaticamente pelos gates.

Se Hyper-V exigir reboot:

HANDOFF
→ persistir estado
→ reboot
→ nova sessão
→ ler handoff
→ continuar.

Comece.
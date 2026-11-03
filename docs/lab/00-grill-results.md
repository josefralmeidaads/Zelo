# Matheus Lab — 00. Resultado do grill (GATE 0)

Data: 03/11/2026. Plano: `PLANO-MATHEUS-LAB.md`. Status: **GATE 0 FECHADO em 03/11/2026**, com as
decisões do dono abaixo. Elas valem acima das recomendações da rodada 1, quando diferem.

## Decisões do dono (03/11/2026)

| # | decisão |
|---|---|
| G01 | VM valida **só** o caminho CPU/OpenVINO CPU. GPU/Iris Xe = risco não coberto, nunca PASS pela VM. |
| G02 | Calibrar a CPU por **benchmark/tempo de inferência**, nunca por equivalência de vCPU. Perfil **nominal 8 GB** e **worst-case 6 GB**. Abaixo de 6 GB só para achar o limite, sem mudar o nominal. |
| G03 | **Windows 11 oficial**, VM que atenda os requisitos oficiais (geração 2, vTPM, Secure Boot). Sem ISO não oficial. |
| G04 | Ligar o Hyper-V autorizado, com elevação quando preciso. Antes de reboot do host: handoff, `progresso.json`, Git, ticket e próxima ação. Depois, retomar pelo handoff. |
| G05 | A VM serve para CPU/RAM, boot/reboot, partida, cães de guarda, RTSP, rede, processos, recuperação e testes longos. Não homologa GPU. |
| G06 | Código na VM **só por lista de permissão**. Nada de `.env`, backups, estado, mídia privada, credencial ou arquivo da máquina do José. |
| G07 | `ZELO_LAB=1` **fail-closed** no gateway e no detector: com credencial ou configuração real proibida, recusa subir, com mensagem clara e testável. Alarme físico e push real proibidos. |
| G08 | Amostras curtas de dia/noite só de fontes já autorizadas e disponíveis no ambiente do José, fora do git. O laboratório **não depende de câmera física**: se uma não puder, entra gravação autorizada, mídia sintética ou mock equivalente. Câmeras e DVR não são alterados. |
| G09 | Metas **iniciais** (refinar só com evidência, registrando o porquê): câmera ≤ 60 s; detector/gateway ≤ 30 s; painel ≤ 15 s; quadro ≤ 3 min depois do logon ou da partida; RAM ≤ +10% em 72 h. |
| G10 | **Não** escolher antes. Testar A) AtLogOn e B) AtStartup sem login, com reboot com e sem login, e decidir por evidência. Requisito desejado: depois de falta de luz ou reboot, o Zelo volta **sem login humano**, se der para fazer com segurança. |
| G11 | Push normal da `lab/matheus-vm` ao fim de cada gate aprovado, com verificação de segredos antes. Nunca `--force`, mídia privada, `.env` real, estado sensível ou credencial. |
| G12 | O LAB roda a qualquer hora; antes de teste pesado, confirmar que o Zelo real do José não é afetado. **Produção do José tem prioridade.** |
| LAB-R1 | Partida vira hipótese testada (G10). |
| LAB-R2 | Benchmark é a referência da calibração; sem alegar equivalência física. |
| SEC-1 | Inaceitável **novos** commits com `.env`, backups, `.env.zip`, VAPID ou senha real. Sem reescrever histórico, sem `--force`, sem rotação automática. Tickets P0: (1) impedir novos vazamentos; (2) inventário com `[REDACTED]`; (3) proposta de rotação; (4) proposta de limpeza histórica segura. |

Fato novo achado ao fechar o gate (vale para G07): a `pilha9.mjs` herda `process.env` e o gateway
carrega o `.env` da raiz, então **o DVR real e a senha dele chegam à pilha de teste** em tudo o que
ela não sobrescreve. A trava LAB confere o ambiente **depois** do dotenv, e o push ganha uma segunda
trava na hora do envio (inscrição de celular real nunca recebe no LAB).

---

Registro da rodada 1 (como foi perguntado):

## Skills: pedido × instalado

| pedido no plano | instalado | invocação | como uso |
|---|---|---|---|
| grill-me | `grill-me` → chama `grilling` | `grill-me` só pelo usuário; `grilling` livre | segui o SKILL.md de `grilling` (rodadas, frontier, recomendação) |
| to-spec | `to-spec` | **só pelo usuário** (`disable-model-invocation`) | sigo o SKILL.md à mão; saída em `.scratch/matheus-lab/spec.md` + cópia em `docs/lab/SPEC-MATHEUS-LAB.md` |
| to-tickets | `to-tickets` | **só pelo usuário** | à mão; `.scratch/matheus-lab/issues/NN-*.md` |
| implement | `implement` | **só pelo usuário** | à mão (tdd → typecheck → testes → code-review → commit) |
| handoff | `handoff` | **só pelo usuário** | à mão; arquivo em `%TEMP%` **e** cópia em `lab/state/` (o `%TEMP%` não é confiável depois de reboot) |
| tdd, code-review | iguais | livres | Skill tool |
| impeccable, ui-ux-pro-max | iguais | livres | só no GATE 13 |
| findskills | `find-skills` | livre | só com lacuna concreta (pedido do dono, 03/11) |

O tracker é local (`docs/agents/issue-tracker.md`): spec e tickets em `.scratch/<assunto>/`.

## Fatos encontrados que mudam o plano

1. **As duas branches têm o mesmo código.** `computador_jose` = `feat/partida-sem-janela` +
   CONFIG/SECRET (`.env`: `ZELO_HOSTS_6/7`), STATE (`.zelo-fotos/*`, `.zelo-licenca/estado.json`),
   MODEL (`yolo26s_512x320`, que faltava nesta máquina) e anotações no `memory.md`
   (`02-comparacao-branches.md`). O laboratório testa, portanto, o código da referência.
2. **Na referência, a inferência roda na GPU Iris Xe, não na CPU.** Em `logs/servico.log`:
   `device=GPU canais=8`. E `ZELO_DEVICE=AUTO` escolhe a Iris Xe. A decodificação pode ir à Iris
   Xe também (`ZELO_HWACCEL`, hoje `software`).
3. **Esta máquina não tem GPU que o OpenVINO use.** O i5-13400F não tem gráfico integrado (o "F") e
   o plugin GPU do OpenVINO só fala com GPU Intel. A RTX 5070 **já fica de fora sozinha**: aqui o
   `AUTO` cai na CPU. O risco do §26 não existe. O risco real é o contrário: **o caminho GPU da
   referência não pode ser testado em lugar nenhum desta máquina** (congelamento do driver, memória
   de GPU compartilhada, `model._Passagem`, `GPU não abriu o stream`).
4. **A referência é Windows 11**, não 10 (`docs/specs/orcamento-desempenho.md`: "i5-1235U, Iris
   Xe, 8 GB, Windows 11"). O Smart App Control, que já bloqueou PyAV, `turbo.exe` e os `.exe` do uv,
   **só existe no Windows 11**. Uma VM Windows 10 não reproduz essa classe de falha. E o Windows 10
   saiu do suporte em 14/10/2025.
5. **Hyper-V desligado; esta sessão não é administrador.** `HypervisorPresent=False`, sem módulo
   `Hyper-V` no PowerShell. Ligar exige elevação (UAC, que eu não clico) e reboot. Docker Desktop e
   WSL estão instalados.
6. **Não há gravações nesta máquina.** `apps/detector/gravacoes/` fica fora do git desde 19/10
   (decisão do dono: imagem do cliente não vai ao GitHub). As gravações estão no notebook do
   Matheus, que está fora do laboratório.
7. **O RTSP de mentira já existe:** `scripts/rtsp-teste.py` (Python puro, na `.venv`, H.264/HEVC sem
   recodificar, `RTSP_ATRASO_MS`). Faltam STOP/FREEZE/RESTART/INTERMITTENT.
8. **A pilha 4801 já é quase um "modo LAB":** `pilha9.mjs` sobe gateway + detector isolados, câmeras
   de gravação/RTSP de mentira, push falso, central falsa e licença desligada. Só não tem **trava**
   que impeça credencial real.
9. **A produção do José está no ar nesta máquina** (`/saude` ok, 8 câmeras reais, vigia da central
   real, 1 aparelho de push). Ela roda da pasta `Documents\Zelo`. Por isso o laboratório ficou numa
   **worktree separada** (`Documents\Zelo-lab`, branch `lab/matheus-vm`): um build do laboratório não
   pode cair por cima da produção.
10. **Partida "ao logar" × regra de ouro.** A tarefa "Zelo" sobe ao entrar no Windows. O dono decidiu
    em 18/10 **não** usar gatilho de boot. Se o notebook reinicia (Windows Update, falta de luz) e
    ninguém entra, o Zelo não sobe, e pela §28 isso é FAIL. É conflito com decisão vigente do dono.
11. Calibração disponível: bench histórico no i5-1235U, FP32 **CPU 54 ms / GPU 19,9 ms**, INT8 CPU
    37,4 / GPU 16,9 (`docs/historico.md`); detector parado ≤ 8% de CPU e ≤ 320 MB; a máquina vive com
    450–850 MB livres (`orcamento-desempenho.md`, relatório de 16/10).

## Decisões que o plano já tomou (não pergunto de novo)

Notebook do Matheus fora de tudo (§1) · branches `feat/partida-sem-janela` (referência),
`computador_jose` (funcional) e `lab/matheus-vm` (experimental) · VM `ZELO-MATHEUS-LAB`, 4 vCPU,
8192 MB, memória dinâmica desligada, ~100 GB, checkpoints 00–04 (§19–20) · ISO só oficial · modo LAB
sem alarme físico, push real ou credencial real (§21) · 8 streams com START/STOP/FREEZE/DELAY/RESTART/
INTERMITTENT (§23) · chaos C01–C22 (§27) · intervenção humana = 0 em falha recuperável (§28) · gates
0–20 sem pular (§37) · condições de parada (§38) · autonomia (§39) · ChatGPT revisor, sem Codex (§40) ·
find-skills só com lacuna, UI só no GATE 13 (recado do dono, 03/11).

## Rodada 1: perguntas abertas (com a minha recomendação)

**G01. O que o laboratório prova sobre a Iris Xe.** A VM só testa o caminho CPU. Proposta: o relatório
diz com todas as letras *"valida robustez, recuperação e orçamento no caminho CPU; não valida o caminho
GPU da referência"*. Falhas que só existem na GPU viram lista de riscos não cobertos, não PASS.
→ Recomendo **sim**. Caminho GPU só se aparecer uma máquina com Iris Xe que não seja a do Matheus.

**G02. Perfil MATHEUS-WORST-CASE: como calibrar.** Proposta: limitar a CPU da VM (`Set-VMProcessor
-Maximum`) até o `zelo_detector.bench` do mesmo modelo FP32 dar ≈ 54 ms na CPU, como no 1235U. Como na
referência a inferência sai da CPU (vai à GPU) e na VM fica nela, a VM sofre **mais** de CPU. Ela sofre
**menos** de RAM, porque a Iris Xe tira memória dos 8 GB. Compensação: o WORST-CASE usa **6 GB**, não 8.
Dois perfis: `MATHEUS-CPU-CALIBRADO` (8 GB, CPU calibrada) e `MATHEUS-WORST-CASE` (6 GB, CPU calibrada,
6 câmeras detectando como a produção). → Recomendo **sim**.

**G03. Windows da VM: 11, não 10.** A referência é Windows 11, e o Smart App Control (que já derrubou o
detector) só existe nele. Proposta: Windows 11 de ISO oficial da Microsoft, VM geração 2 com vTPM e
Secure Boot. A edição (Pro sem ativar ou Enterprise Evaluation de 90 dias) depende de qual delas deixa
ligar o Smart App Control, e isso eu confiro antes. Quem baixa a ISO é **você** (pela página da
Microsoft, no navegador); eu passo o link e confiro o hash. → Recomendo **sim, Windows 11**. Isso troca
o §19 do plano.

**G04. Ligar o Hyper-V nesta máquina.** É mudança de Windows (regra do CLAUDE.md: dono aprova, vendo o
que muda, o ganho e como desfazer). Muda: o recurso `Microsoft-Hyper-V` ligado, o Windows passa a rodar
sobre o hipervisor (perda pequena de desempenho no host) e o host reinicia uma vez. Desfaz:
`Disable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All` + reboot. Na volta, a
produção do José sobe sozinha ao entrar no Windows. Como esta sessão não é administrador, eu preparo um
`.ps1` e **você** roda num PowerShell como administrador, depois do handoff. → Recomendo **sim, depois
da fase A (G05)**.

**G05. Começar sem VM (fase A) e deixar a VM para o que só ela testa (fase B).** A pilha 4801 já
isola gateway e detector. Na fase A, o detector do laboratório roda no host com afinidade de 4 núcleos
e um teto de RAM por Job Object, e cobre baseline, C01–C14, C19–C22 e as 2 h/8 h sem reboot nem Hyper-V.
A fase B (VM) fica com o que exige máquina inteira: instalação limpa, Smart App Control, C15–C18
(boot sem câmera, boot antes da rede, reboot, partida automática) e os perfis calibrados de 24 h/72 h.
→ Recomendo **sim**: o resultado útil chega hoje, e o reboot fica para quando a fase A estiver verde.

**G06. Credenciais reais fora da VM.** A `lab/matheus-vm` herda as `.env` reais (P0-1). Proposta: não
apagar as `.env` da branch (um merge de volta as apagaria da `computador_jose`). O código entra na VM
por `git archive` com lista de permissão, o `.env` da VM é gerado com credenciais de mentira e o modo
LAB **recusa subir** se achar um valor real (conferência por hash). → Recomendo **sim**.

**G07. `ZELO_LAB=1` como trava no código.** Gateway e detector com `ZELO_LAB=1` recusam: chave VAPID
real, `ALARME_*` preenchido, URL de licença de produção e host de câmera fora de `127.0.0.1`/rede do
laboratório. É código novo no gateway (`config.ts`) e no detector (`config.py`), com TDD. Desligado, o
custo é zero. → Recomendo **sim**.

**G08. Gravações para as 8 câmeras de mentira.** Não há nenhuma aqui. Opções: (a) gravar das câmeras
reais que a produção do José já lê, ~10 min por câmera, de dia e à noite, copiando o stream sem
recodificar, guardado em `lab/media/` fora do git. Isso abre uma conexão a mais em cada câmera e passa
pelo Tailscale. A **Chácara (5)** só com o cliente fora (regra do CLAUDE.md). (b) Vídeo público:
não representa HEVC 720p de DVR nem IR noturno. → Recomendo **(a)**, sem a câmera 5 até você liberar
um horário; ela ganha um clone de outra câmera enquanto isso.

**G09. Critérios numéricos de PASS.** Proposta de partida (o spec fixa): câmera volta ≤ 60 s depois que
o stream volta; detector morto volta a dar quadro ≤ 30 s; gateway morto ≤ 30 s (a tarefa religa em
10 s); painel reconecta sozinho ≤ 15 s; depois de reboot, quadro no painel ≤ 3 min após o logon; 72 h
sem crescimento de RAM acima de 10% depois da primeira hora; zero evento de zona perdido nas
gravações com evento conhecido. → Recomendo **sim** como ponto de partida; os números podem apertar
depois da baseline.

**G10. Partida ao logar (fato 10).** Proposta: o laboratório testa **as duas** situações e o
relatório mostra o resultado: (a) como está, com logon automático na VM, o que pressupõe que o
notebook do Matheus entra sozinho, coisa que não sabemos; (b) sem logon, onde o Zelo não sobe e dá
FAIL pela regra de ouro. A decisão de voltar a ter gatilho de boot continua **do dono**. Eu não mudo a
tarefa. → Recomendo **sim**, e registrar `CHATGPT_REVIEW_NEEDED` LAB-R1.

**G11. Push da branch `lab/matheus-vm` para o GitHub.** Para o ChatGPT revisar a branch ele precisa
vê-la. Ela não leva segredo novo (as `.env` já estão em 3 remotas). Proposta: push normal (nunca
`--force`) ao fim de cada gate. → Recomendo **sim**.

**G12. Horário.** A regra "pesado só depois das 19h" existe por causa do limite de energia do
notebook. Aqui não há esse limite e a VM tem CPU limitada. Proposta: o laboratório roda a qualquer
hora; teste longo só com o PC fora de suspensão e a produção do José monitorada a cada gate (ela não
pode piorar). → Recomendo **sim**.

## Depois desta rodada (frontier seguinte, depende das respostas)

- Nome e ordem final dos tickets (dependem de G04/G05).
- Lista de permissão exata do `git archive` (depende de G06).
- Horários de gravação por câmera (depende de G08).
- Seams de teste do spec (`to-spec` pede para confirmar): `config` do gateway e do detector (trava
  LAB), servidor RTSP de mentira (controle por porta local), `/saude` (estado ONLINE/DEGRADED/OFFLINE),
  e os scripts de chaos como testes de ponta a ponta contra a pilha.

## CHATGPT_REVIEW_NEEDED

- **LAB-R1**: partida "ao logar" × §28. Contexto: fato 10. Alternativas: (a) manter, aceitando que reboot
  sem logon é intervenção humana; (b) gatilho de boot + espera do Tailscale (já existe
  `espera-rede.mjs`); (c) logon automático no notebook. Pergunta: qual das três atende o §28 sem o risco
  que levou o dono a recusar o boot em 18/10?
- **LAB-R2**: VM caminho CPU × referência GPU. Pergunta: o perfil de G02 (CPU calibrada em 54 ms +
  6 GB) é "equivalente ou mais severo" o bastante para o §25, ou falta algum eixo?
- **SEC-1**: ver `01-auditoria-seguranca.md`.

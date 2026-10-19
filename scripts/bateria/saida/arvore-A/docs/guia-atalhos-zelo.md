# Guia do Zelo: os ícones da Área de Trabalho e como ligar

Versão de 17/10/2026. Para quem **usa** o Zelo no computador — não precisa saber nada de programação.

---

## O mais importante em três linhas

1. **O Zelo liga sozinho** quando você entra no Windows. Não precisa clicar em nada.
2. Para **ver as câmeras**, clique em **ZELO SECURY (PAINEL PC)**.
3. Só se algo estiver errado, clique em **ZELO SECURY (REINICIAR)**.

---

## Os três ícones

Todos têm o **escudo verde do Zelo**. Se algum estiver com outro desenho, veja "Recriar os ícones"
no fim.

| ícone | nome | para quê |
|---|---|---|
| 🛡️ | **ZELO SECURY (PAINEL PC)** | abre as câmeras no computador. **É este que você usa todo dia.** |
| 🛡️ | **ZELO SECURY (PAINEL CELULAR)** | abre a mesma tela numa janela estreita, do tamanho de um celular. Serve para você ver no computador o que aparece no celular. |
| 🛡️ | **ZELO SECURY (REINICIAR)** | desliga e religa o Zelo com segurança. **Só use se algo estiver errado.** |

---

## Em que ordem clicar

### Dia normal

**Não clique em nada para ligar.** O Zelo já subiu sozinho quando você entrou no Windows.

1. Clique em **ZELO SECURY (PAINEL PC)**.
2. As câmeras aparecem em alguns segundos.

É só isso.

### Acabou de ligar o computador

1. Entre no Windows normalmente (com a sua senha).
2. **Espere cerca de 1 minuto.** O Zelo está esperando a conexão segura (Tailscale) ficar pronta e
   abrindo as câmeras.
3. Clique em **ZELO SECURY (PAINEL PC)**.

> Se clicar antes, pode ser que o painel abra sem imagem. Feche, espere mais um pouco e abra de novo.

### Algo está errado (sem imagem, tela travada, painel não abre)

1. Feche a janela do painel.
2. Clique em **ZELO SECURY (REINICIAR)**.
3. Abre uma janela preta que vai contando 5 passos, em português. **Não feche essa janela.**
   Costuma levar de 20 segundos a 2 minutos.
4. No fim aparece:

   ```
   =============================
    ZELO NO AR. Pode fechar.
   =============================
   ```

5. Feche essa janela e clique em **ZELO SECURY (PAINEL PC)**.

Se em vez disso aparecer **"Algo deu errado"**, tire uma foto da tela e mande para o suporte. Nesse
caso o Zelo **não foi mexido** e continua como estava.

---

## O que o botão REINICIAR faz (os 5 passos)

Ele não sai derrubando nada às cegas:

| passo | o que ele faz |
|---|---|
| 1/5 | vê se o Zelo está no ar |
| 2/5 | confere se o programa está atualizado. Se mudou alguma coisa, **testa antes** de mexer — e se o teste falhar, **não derruba o Zelo** |
| 3/5 | encerra tudo o que é do Zelo |
| 4/5 | liga de novo e espera o Zelo responder |
| 5/5 | confere quantas câmeras têm imagem, quantas estão detectando e se a licença está ativa |

Quando nada mudou no programa, ele pula a parte de testar e termina em cerca de **20 segundos**.

---

## Perguntas rápidas

**Preciso deixar o computador ligado?**
Sim. O Zelo roda neste computador. Se ele desligar, as câmeras param de ser vigiadas.

**E se faltar luz e o computador reiniciar sozinho?**
O Zelo só liga **depois que alguém entra no Windows**. Se o computador parar na tela de senha, ele
não liga. Entre no Windows e ele sobe sozinho.

**Posso fechar a janela do painel?**
Pode. Fechar o painel **não desliga** o Zelo: ele continua vigiando, gravando os avisos e mandando
notificação para o celular. Fechar até ajuda, porque gasta menos do computador.

**Posso clicar duas vezes no PAINEL PC?**
Pode, mas vai abrir duas janelas iguais. Uma basta.

**O celular precisa de algum ícone?**
Não. No celular você abre pelo navegador, pela conexão segura (Tailscale). O ícone
**PAINEL CELULAR** é só para você conferir no computador como a tela fica no celular.

---

## Recriar os ícones (se sumirem ou ficarem sem desenho)

Abra o **PowerShell** na pasta do Zelo e rode:

```
powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1
```

Ele apaga os ícones antigos do Zelo e cria os três de novo, com o escudo verde. Para manter os
antigos, acrescente `-SemLimpar` no fim.

Se o próprio desenho do escudo sumir, gere-o de novo antes:

```
apps\detector\.venv\Scripts\python.exe -I scripts\gera-icones.py
```

---

## Para o técnico: como o Zelo liga sozinho

- Uma **tarefa do Windows** chamada `Zelo`, com gatilho **ao entrar no Windows** (logon), usuário
  comum, sem janela. Criada por `scripts\instala-servico.ps1`; remover: `scripts\remove-servico.ps1`.
- Ela chama `scripts\servico.cmd`, que: espera o **Tailscale** conectar (até 45 s,
  `scripts\espera-rede.mjs` — nunca impede a partida), reconstrói só o que mudou, sobe o gateway e
  **religa sozinho em 10 s** se ele cair.
- Conferir depois de um reinício:
  `powershell -ExecutionPolicy Bypass -File scripts\confere-apos-reinicio.ps1`
  (só lê: tarefa, Tailscale, processos, `/saude`, licença e câmeras).
- Para o Zelo subir **ao ligar a máquina**, sem ninguém entrar no Windows, veja o `TODO.md`:
  é `scripts\instala-servico.ps1 -AoLigar`, exige **PowerShell como administrador** e ainda não foi
  testado nesta máquina.

---

## Links para baixar

| o quê | link |
|---|---|
| **Tudo num arquivo só (.zip, MD + PDF)** | https://github.com/josefralmeidaads/Zelo/raw/feat/otimizacao-final/docs/zelo-guias-2026-10-17.zip |
| Este guia (MD) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-atalhos-zelo.md |
| Este guia (PDF) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-atalhos-zelo.pdf |
| Guia da licença (MD) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-licenca-completo.md |
| Guia da licença (PDF) | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/docs/guia-licenca-completo.pdf |
| Instalação do zero | https://github.com/josefralmeidaads/Zelo/blob/feat/otimizacao-final/BRIEFING.md |
| Código do Zelo | https://github.com/josefralmeidaads/Zelo |

> O repositório é **privado**: abra os links já logado no GitHub. Os mesmos arquivos estão na pasta
> `docs\` do computador do Zelo.

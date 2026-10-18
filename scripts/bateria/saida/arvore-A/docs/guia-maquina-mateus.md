# Guia — Máquina do Mateus (ponte até o DVR)

**Objetivo:** deixar a máquina do Mateus (que fica no local, na mesma rede do DVR)
funcionando como uma "ponte" segura, para que o Zelo — rodando noutro computador —
consiga ver as câmeras do DVR Intelbras `10.0.0.30` sem expor nada na internet.

A ferramenta é o **Tailscale** (uma VPN simples e gratuita). Leva ~10 minutos.

> Faça os passos **1 a 4** na máquina do Mateus. Os passos **5 e 6** são feitos
> por quem cuida do Zelo (no outro computador e no painel do Tailscale).

---

## Antes de começar
- A máquina do Mateus precisa ficar **ligada** sempre que quiser ver as câmeras.
- Ela precisa estar na rede do local (a mesma do DVR).
- Tenha o login do Tailscale do cliente em mãos (conta do **Mateus**).

---

## Passo 1 — Confirmar que a máquina enxerga o DVR
Abra o **Prompt de Comando** (tecla Windows → digite `cmd` → Enter) e rode:

```
ping 10.0.0.30
```

- **Respondeu** (aparece "Resposta de 10.0.0.30…") → ótimo, pode seguir.
- **Não respondeu** ("Esgotado o tempo…") → tente o outro endereço:
  ```
  ping 10.0.0.31
  ```
  Se este responder, **anote 10.0.0.31** (o DVR trocou de número) e avise.
  Se nenhum responder, essa máquina não está na rede do DVR — veja "Se der errado".

---

## Passo 2 — Instalar o Tailscale
1. Abra o navegador em: **https://tailscale.com/download/windows**
2. Baixe e instale (Avançar → Avançar → Concluir).
3. No fim, ele pede login: **entre com a conta do Mateus**
   (`mateusrodriguesdespachante`). Use "Sign in with Google" se a conta for Google.

Ao logar, vai aparecer um ícone do Tailscale perto do relógio (canto inferior direito).

---

## Passo 3 — Ligar a "ponte" (subnet router)
Ainda no **Prompt de Comando**, rode exatamente esta linha:

```
tailscale up --advertise-routes=10.0.0.0/24
```

- Se pedir para logar de novo, abra o link que ele mostrar e confirme.
- Não precisa aparecer nenhuma mensagem de sucesso; se voltar o cursor sem erro, deu certo.

> Isso diz ao Tailscale: "por esta máquina dá pra alcançar toda a rede 10.0.0.x".

---

## Passo 4 — Deixar a máquina sempre conectada
1. Clique no ícone do Tailscale (perto do relógio).
2. Confirme que está **Connected** (Conectado).
3. Deixe o computador **ligado** e sem dormir:
   - Configurações do Windows → Sistema → Energia → "Tela e suspensão":
     coloque **"Nunca"** em "suspender".

Pronto na máquina do Mateus. ✅ Avise que terminou.

---

## Passo 5 — Aprovar a rota (quem cuida do Zelo, no painel Tailscale)
1. Entre em **https://login.tailscale.com** com a conta do cliente.
2. Menu **Machines** → ache a máquina do Mateus na lista.
3. Nos três pontinhos (⋯) dela → **Edit route settings…**
4. Marque **`10.0.0.0/24`** e salve (**Approve**).

> Rota anunciada só passa a valer depois de aprovada aqui.

## Passo 6 — Aceitar as rotas no computador do Zelo
No computador onde o Zelo roda, no Prompt de Comando:

```
tailscale up --accept-routes
```

Depois, teste se o DVR responde:

```
ping 10.0.0.30
```

Respondeu → **acabou**: o Zelo já consegue ver as câmeras.

---

## Se der errado

- **`ping 10.0.0.30` não responde na máquina do Mateus (Passo 1):**
  essa máquina não está na mesma rede do DVR. Tem que ser uma que fique na rede
  de cima (a do roteador `10.0.0.9`). Se ela está no Wi-Fi do Tenda (`192.168.1.x`),
  pode ainda assim funcionar **se** o ping ao `10.0.0.30` responder de lá.

- **`tailscale` não é reconhecido como comando:**
  feche e abra o Prompt de Comando de novo (o instalador precisa ser concluído),
  ou reinicie a máquina.

- **O DVR responde a `10.0.0.31` e não a `10.0.0.30`:**
  normal — ele troca de número às vezes. Anote qual respondeu e avise, que a gente
  ajusta o Zelo para esse endereço.

- **Depois de uns dias o DVR "sumiu":**
  provavelmente trocou de número (DHCP). O ideal é, no roteador `10.0.0.9`, fixar
  o IP do DVR (reserva por MAC). Se precisar, a gente faz isso num segundo momento.

---

### Por que não pelo IP público / redirecionamento de porta?
Porque expõe o DVR na internet (alvo de ataque) e, se o provedor usar CGNAT, nem
funciona. O Tailscale é mais seguro (criptografado, nada aberto na internet) e não
depende do IP mudar.

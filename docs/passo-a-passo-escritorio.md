# Ida ao escritório: achar a Garagem e a Recanto das Flores

Situação em 13/10/2026: as duas câmeras **não estão na rede do DVR** (`10.0.0.x`) — a faixa foi
checada e ninguém além do DVR atende na porta de vídeo. O projeto antigo as encontrou numa
rede `192.168.1.x`: Garagem em `192.168.1.109` e Recanto das Flores em `192.168.1.104`. Do PC
do Zelo não há caminho até lá; só o computador do escritório consegue dizer onde elas estão.

Tudo abaixo é no **computador do escritório** (o que fica ligado lá, com o Tailscale).

## 1. Ver se ele enxerga as câmeras

Prompt de Comando:

```
ping 192.168.1.104
ping 192.168.1.109
```

- "Resposta de 192.168.1.104: bytes=32 tempo=…" → enxerga. Vá para o passo 3.
- "Inacessível" ou "Esgotado o tempo limite" → vá para o passo 2.

## 2. Se não responderem: achar pelo MAC

```
arp -a | findstr /i "7c-aa-de-0b-17-a5 48-9a-5b-cb-cc-1a"
```

`7c-aa-de…` é a Garagem; `48-9a-5b…` é a Recanto das Flores. Se não sair nada, abra a página
do roteador em que as câmeras estão ligadas (o Wi-Fi delas) e procure esses dois MACs na lista
de aparelhos conectados. Anote o endereço de cada uma.

Se elas estiverem num roteador em que o computador do escritório não está ligado, anote o nome
da rede Wi-Fi delas e me diga: aí o caminho é outro (ligar o computador também nessa rede, ou
passar as câmeras para a rede do DVR).

## 3. Reservar os endereços no roteador

Na página do roteador, reserva de DHCP para:

- as duas câmeras (pelos MACs acima);
- o DVR (hoje ele troca entre `10.0.0.30` e `10.0.0.31` quando religa).

## 4. Anunciar as duas câmeras no Tailscale

PowerShell **como administrador**. Troque os endereços se no passo 2 forem outros. O
`10.0.0.0/24` tem de continuar na lista, senão as 4 câmeras do DVR caem:

```
tailscale set --advertise-routes=10.0.0.0/24,192.168.1.104/32,192.168.1.109/32
```

Depois, no painel do Tailscale do Mateus (login.tailscale.com → Machines → o computador do
escritório → Edit route settings), **aprovar só as duas rotas novas**. As rotas `10.0.0.30/32`
e `10.0.0.31/32` do notebook "iluminar" continuam **sem aprovar**.

Se as câmeras estiverem na própria rede `10.0.0.x`, este passo não é preciso.

## 5. Já que está lá

- **IPv6 no roteador:** ver se a operadora entrega e ligar. É a aposta para acabar com as
  quedas de poucos segundos das câmeras.
- Conferir que o monitor de rede do computador continua com `AnunciarCamerasTailscale=0`.

## 6. Me avisar

Com os endereços e as rotas aprovadas, eu testo daqui se cada câmera responde (um pedido só,
sem senha) e ligo as duas ao Zelo como câmeras 6 e 7 (ou a numeração que você quiser). A senha
da Recanto das Flores você digita na janelinha, como fez com a da chácara; a Garagem, sem
senha, entra direto.

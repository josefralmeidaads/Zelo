# Passo a passo — levar o notebook do Zelo para a chácara

Objetivo: este notebook vira a central de todas as câmeras. A câmera da chácara (app CareCam
Pro) é lida direto na rede de lá; as 4 câmeras Intelbras do escritório continuam chegando
pelo Tailscale, como hoje. Continuam valendo: no máximo 4 câmeras detectando e 8 no painel.

Dados da câmera: endereço `10.0.0.137`, MAC `48:8F:4C:C6:08:D7`, Wi-Fi "Imicro Chacara Rodrigues".

## Antes de sair

1. Feche o Zelo e desligue o notebook normalmente.
2. Leve o carregador e um cabo de rede.

## Na chácara

1. **Ligue o notebook no roteador por cabo** e confira que a internet funciona.
   Wi-Fi só se não houver jeito.

2. **Confira que o Tailscale está ligado** (ícone perto do relógio). É ele que traz as 4
   câmeras Intelbras. **Não mexa em nenhuma configuração dele.**

3. **Rode o conferidor.** Abra o PowerShell, entre na pasta do Zelo e rode:

   ```
   cd C:\Users\ilumi\Documents\Zelo
   powershell -ExecutionPolicy Bypass -File scripts\chacara-confere.ps1
   ```

   Ele só lê: não muda nada no Windows, no Tailscale nem no Zelo. No item 3 vai aparecer
   `[FALTA]` e duas linhas que começam com `New-NetRoute`.

4. **Abra outro PowerShell como administrador** (botão direito no menu Iniciar → "Terminal
   (Administrador)"), cole as duas linhas `New-NetRoute` que o conferidor mostrou e dê Enter.
   Elas devem ser parecidas com estas:

   ```
   New-NetRoute -DestinationPrefix 10.0.0.137/32 -InterfaceAlias "Ethernet" -NextHop 0.0.0.0
   New-NetRoute -DestinationPrefix 10.0.0.1/32 -InterfaceAlias "Ethernet" -NextHop 0.0.0.0
   ```

   Use as que o conferidor imprimir: ele já põe a placa de rede e o roteador certos.

5. **Rode o conferidor de novo** (o mesmo comando do passo 3). Agora os itens 1, 2 e 3 devem
   estar `[ok]`, e o item 4 diz se a câmera respondeu.

6. **Teste no VLC** (Mídia → Abrir Fluxo de Rede, ou Ctrl+N):

   ```
   rtsp://admin:admin123456@10.0.0.137:8554/profile0
   ```

   Depois troque o final para `/profile1`. Guarde um print de cada imagem.

   **Resultado em 12/10:** nesta câmera os caminhos são `/main` e `/sub` (o `/profile0` não
   existe e o VLC só diz "não pode ser aberta"). Trocar o final do endereço por `/main`.

7. **Abra o Zelo pelo atalho** e confira no painel que as 4 câmeras Intelbras aparecem como
   sempre.

8. **Chame o Claude** nesta pasta e diga o que o conferidor mostrou e se o VLC abriu imagem.
   Ele faz o resto: mede o vídeo da câmera, cadastra a câmera como a 5ª do Zelo, reinicia,
   confere as 5 câmeras no PC e no celular e mede desempenho e avisos.

9. **No roteador da chácara, reserve o endereço `10.0.0.137` para a câmera** (reserva de DHCP
   pelo MAC `48:8F:4C:C6:08:D7`). Sem isso, se o endereço dela mudar, ela some do Zelo.

## Se algo não sair como esperado

| O que aparece | O que é | O que fazer |
|---|---|---|
| O conferidor para no item 1: "este PC não está na rede da câmera" | o notebook não recebeu endereço `10.0.0.x` | conferir o cabo/Wi-Fi; mandar ao Claude o que apareceu |
| Item 2 com `[FALTA]` no DVR | as Intelbras não estão chegando | ver se o PC do escritório está ligado; avisar o Claude antes de seguir |
| Item 4: a câmera não respondeu na 8554 | endereço da câmera mudou, ou este firmware não serve vídeo local | ver o endereço no app (Configurações de rede) e rodar o conferidor com `-Camera <endereço>` |
| O VLC pede senha ou não abre | a senha de fábrica muda de modelo para modelo | parar e chamar o Claude |
| O conferidor avisa de "portas de risco" | a câmera tem telnet e um serviço de comando sem senha | não é erro; só confirma que ela nunca pode ficar exposta à internet |

## O que NÃO fazer

- **Não rodar `tailscale set --accept-routes=false`.** Isso derruba as câmeras Intelbras.
- **Não anunciar a rede `10.0.0.0/24` da chácara no Tailscale.** O tráfego das Intelbras
  seria desviado para a chácara e as 4 câmeras cairiam.
- **Não abrir porta do roteador para a câmera.** A senha do vídeo é fixa de fábrica.
- **Não entrar na conta do CareCam Pro por este notebook.** Não é preciso e derruba quem
  está usando o app.

## Para desfazer

No PowerShell de administrador:

```
Remove-NetRoute -DestinationPrefix 10.0.0.137/32 -Confirm:$false
Remove-NetRoute -DestinationPrefix 10.0.0.1/32 -Confirm:$false
```

Para tirar a câmera do Zelo: apagar `ZELO_RTSP_5` e `ZELO_CAMERA_5` do `.env` e reiniciar.
Para voltar o Zelo a como estava antes desta rodada: tag `backup/2026-10-12-antes-camera-carecam`.

## Antes de levar o notebook embora

Apagar as duas rotas (seção "Para desfazer"). Elas ficam gravadas no Windows: fora da chácara,
o endereço da câmera continuaria saindo pelo Wi-Fi e ela não seria achada pelo Tailscale.

## Para decidir se o notebook fica lá

- **Internet da chácara:** passa a carregar as 4 Intelbras (cerca de 3,5 Mbps de descida o
  tempo todo) e a subida para os celulares. Fazer um teste de velocidade lá.
- **PC do escritório:** continua precisando ficar ligado para as Intelbras chegarem.
- **Queda de energia:** o notebook já está configurado para nunca suspender, mas o Zelo sobe
  pelo atalho, à mão. Sem alguém lá, ele não volta sozinho.
- **Segurança:** o notebook fica na mesma rede de uma câmera com portas abertas sem senha. O
  Zelo só escuta dentro do próprio notebook; manter o firewall do Windows ligado e não
  compartilhar pastas nessa rede.

## Por que as duas rotas do passo 4

O escritório e a chácara usam a mesma faixa de endereços (`10.0.0.x`). No Windows, a rota do
Tailscale ganha da rede local, então sem as duas linhas o notebook procuraria a câmera no
escritório. A rota mais específica sempre vence: as duas linhas desviam só a câmera e o
roteador da chácara para a placa de rede local, e o DVR continua indo pelo Tailscale. Elas
ficam gravadas e sobrevivem a reinício.

Detalhes, pesquisa e fontes: `docs/specs/camera-rtsp-propria.md`.

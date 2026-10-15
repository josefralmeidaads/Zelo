# Cobrança da mensalidade do Zelo

> **Atualizado em 15/10 (noite):** o Zelo agora tem **licença mensal no programa**, transparente e com
> tolerância — ver `docs/licenciamento.md` e `tools/licenca-admin/README.md`. Ela suspende só o vídeo
> ao vivo fora do computador (e, se o contrato disser, os avisos de pessoa/veículo); zonas, alarme,
> detecção e o vídeo no computador nunca. O roteiro abaixo (Pix conferido à mão, corte pelo
> Tailscale) continua valendo como alternativa e para quem não tiver a licença ligada.

Mensalidade de referência: **R$ 50 por instalação**, recebida por Pix e conferida por você. Não há
gateway de pagamento nem cobrança automática: nada disso roda no computador do cliente.

Sem a licença ligada, a cobrança é feita pelo contrato e pelo acesso de fora, que passa pela sua rede
Tailscale.

## Todo mês

1. Mande a cobrança ao cliente (Pix com valor e data de vencimento).
2. Confira o Pix no seu banco.
3. Pagou: nada a fazer.

## Se não pagou

1. Avise o cliente (mensagem com a data de vencimento e o prazo de tolerância do contrato).
2. Passado o prazo, corte o **acesso de fora**: entre em https://login.tailscale.com/admin/machines,
   ache o celular do cliente, menu dos três pontinhos → **Remove** (ou, se o aparelho foi compartilhado,
   revogue em **Sharing**).
   - O celular deixa de ver as câmeras e de receber avisos fora do local.
   - As câmeras e o DVR continuam gravando; o painel no computador do local continua funcionando.

## Quando pagar

Convide o aparelho de novo pelo Tailscale (**Invite users** ou **Share**); o cliente aceita no celular
e o acesso volta.

## Para isso ser firme

- **Contrato:** cláusula dizendo que o acesso remoto e os avisos no celular ficam suspensos se a
  mensalidade atrasar mais de X dias, até a regularização. Confirmar o texto com quem cuida dos seus
  contratos.
- **Computador em comodato:** o computador do Zelo continua seu; o cliente usa uma conta do Windows
  **sem administrador** e só você tem a senha de administrador. Assim ele não mexe no Zelo nem no
  Tailscale da máquina.

## Limite

Isso corta o acesso pelo celular e os avisos fora do local. Quem estiver no próprio computador do Zelo,
no local, continua vendo as câmeras.

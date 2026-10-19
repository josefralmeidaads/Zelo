/**
 * Chave PÚBLICA de verificação das licenças (Ed25519, SPKI DER em base64). Só a pública fica no
 * programa; a privada existe apenas no PC do dono (tools/licenca-admin). Vazia = licenciamento
 * desligado nesta versão (tudo funciona, como antes). O dono grava a dele com:
 *   node --experimental-transform-types tools/licenca-admin/zelo-licenca.ts chaves gravar-no-gateway
 * ZELO_LICENCA_CHAVE no .env substitui esta (pilha de teste e bateria); ver docs/licenciamento.md.
 */
export const CHAVE_PUBLICA_LICENCA = "MCowBQYDK2VwAyEAEsjxZBQhrEb8aDlfZ1uK78OFj/2a4EytLZ7ysxi6/UM=";

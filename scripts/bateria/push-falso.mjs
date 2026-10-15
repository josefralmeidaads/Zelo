// Serviço de push FALSO que fala HTTP/2 (e HTTP/1.1): decifra o aviso (RFC 8291) e registra
// uma linha por aviso: LAT <ms do evento até chegar> <bytes> <tipo> <protocolo> <conexão nº>.
// ATRASO_MS simula a distância até o serviço de verdade na ABERTURA da conexão (a Apple leva
// ~380 ms para conectar): cada conexão nova só começa a responder depois desse tempo.
import { createECDH, createDecipheriv, hkdfSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import http2 from "node:http2";
import { join } from "node:path";

const AQUI = import.meta.dirname;

const ATRASO_MS = Number(process.env.ATRASO_MS ?? 0);
// FECHA_OCIOSA_MS (15/10): fecha a conexão parada há esse tempo, como a Apple (~745 s medidos).
const FECHA_OCIOSA_MS = Number(process.env.FECHA_OCIOSA_MS ?? 0);
const ua = createECDH("prime256v1");
ua.generateKeys();
const auth = Buffer.alloc(16, 9);
writeFileSync(
  join(AQUI, "inscricao.json"),
  JSON.stringify({ endpoint: "https://127.0.0.1:8443/push/teste", keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } }),
);

function decifra(b) {
  const salt = b.subarray(0, 16), idlen = b[20], asPub = b.subarray(21, 21 + idlen), corpo = b.subarray(21 + idlen);
  const segredo = ua.computeSecret(asPub);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPub]);
  const ikm = Buffer.from(hkdfSync("sha256", segredo, auth, info, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(corpo.subarray(-16));
  const p = Buffer.concat([d.update(corpo.subarray(0, -16)), d.final()]);
  return JSON.parse(p.subarray(0, p.lastIndexOf(2)).toString());
}

let conexoes = 0;
const prontaEm = new WeakMap(); // socket -> quando a "conexão distante" fica pronta
const numero = new WeakMap();
const srv = http2.createSecureServer({ allowHTTP1: true, key: readFileSync(join(AQUI, "chave.pem")), cert: readFileSync(join(AQUI, "cert.pem")) }, (req, res) => {
  const partes = [];
  // HTTP/2: a chave é a sessão (req.socket é um proxy); HTTP/1.1: o próprio socket
  const sock = req.stream?.session ?? req.socket;
  req.on("data", (c) => partes.push(c));
  req.on("end", async () => {
    const espera = Math.max(0, (prontaEm.get(sock) ?? 0) - Date.now());
    if (espera) await new Promise((r) => setTimeout(r, espera));
    try {
      const aviso = decifra(Buffer.concat(partes));
      const ms = Date.now() - Number(String(aviso.tag).split("-")[2]);
      const tipo = aviso.silencioso ? "silencioso" : aviso.alerta || (String(aviso.corpo).includes("ficou") ? "saida-som" : "aviso");
      // aviso de local sem câmera (15/10): não tem hora do evento na tag; o teste lê o texto
      if (String(aviso.tag).startsWith("local-")) console.log("LOCAL", new Date().toISOString().slice(11, 19), `${aviso.titulo} | ${aviso.corpo}`);
      else console.log("LAT", ms, Buffer.concat(partes).length, tipo, `h${req.httpVersion}`, `c${numero.get(sock) ?? "?"}`);
    } catch (e) {
      console.log("ERRO", String(e));
    }
    res.writeHead(201).end();
  });
});
srv.on("session", (sess) => {
  numero.set(sess, conexoes);
  prontaEm.set(sess, Date.now() + ATRASO_MS);
});
srv.on("secureConnection", (s) => {
  if (FECHA_OCIOSA_MS > 0) s.setTimeout(FECHA_OCIOSA_MS, () => s.destroy());
  numero.set(s, ++conexoes);
  prontaEm.set(s, Date.now() + ATRASO_MS);
  console.log("CONEXAO", conexoes, new Date().toISOString().slice(11, 23));
});
srv.listen(8443, "127.0.0.1", () => console.log("serviço falso h2 em 8443, atraso de conexão", ATRASO_MS, "ms"));

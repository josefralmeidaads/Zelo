// Cifra do Web Push contra o vetor de teste da RFC 8291 (seção 5 / apêndice A).
// Rodar: node --experimental-transform-types --test test/push.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { cifra } from "../src/push.ts";

const b = (s: string) => Buffer.from(s, "base64url");

test("cifra aes128gcm igual ao vetor da RFC 8291", () => {
  const saida = cifra(
    b("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"),
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "BTBZMqHH6r4Tts7J_aSIgg",
    { salt: b("DGv6ra1nlYgDCS1FRnbzlw"), privadoServidor: b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") },
  );
  const esperado =
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
  assert.equal(saida.toString("base64url"), esperado);
});

test("VAPID: chaves geradas e JWT ES256 verificável com a chave pública", async () => {
  const { Push } = await import("../src/push.ts");
  const { createPublicKey, verify } = await import("node:crypto");
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const caminho = join(mkdtempSync(join(tmpdir(), "zelo-push-")), "push.json");
  const p = new Push(caminho, "mailto:teste@example.com", () => {}, false); // sem HTTP/2: o teste troca o fetch
  const raw = Buffer.from(p.chavePublica, "base64url");
  assert.equal(raw.length, 65);
  assert.equal(raw[0], 4);
  // JWT pelo envio: intercepta o fetch para ler o cabeçalho Authorization.
  let auth = "";
  const original = globalThis.fetch;
  globalThis.fetch = (async (_u: string, init: RequestInit) => {
    auth = String((init.headers as Record<string, string>).authorization);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const ua = (await import("node:crypto")).createECDH("prime256v1");
  ua.generateKeys();
  p.inscreve({ endpoint: "https://push.example.com/abc", keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") } });
  await p.envia({ titulo: "x" });
  globalThis.fetch = original;
  const [, jwt, k] = /vapid t=([^,]+), k=(.+)/.exec(auth) ?? [];
  assert.equal(k, p.chavePublica);
  const [c, corpo, sig] = jwt.split(".");
  const chave = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") },
    format: "jwk",
  });
  assert.ok(verify("sha256", Buffer.from(`${c}.${corpo}`), { key: chave, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")));
  const claims = JSON.parse(Buffer.from(corpo, "base64url").toString());
  assert.equal(claims.aud, "https://push.example.com");
  assert.equal(claims.sub, "mailto:teste@example.com");
});

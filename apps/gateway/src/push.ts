import {
  createECDH,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type JsonWebKey,
  type KeyObject,
  createCipheriv,
  hkdfSync,
  randomBytes,
  sign,
} from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { ClientRequestArgs } from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import tls from "node:tls";

/**
 * Web Push sem dependência: cifra RFC 8291 (aes128gcm) + VAPID RFC 8292, só node:crypto.
 *
 * Por que sem a lib `web-push`: são ~100 linhas e zero pacote a mais no gateway (que precisa
 * ficar leve). A cifra é validada contra o vetor de teste da própria RFC 8291
 * (`test/push.test.ts`). O push sai pela internet deste PC para o serviço do celular
 * (FCM/Apple); não passa pela rede das câmeras.
 *
 * Latência: abrir a conexão com o serviço custa mais que o aviso em si (medido em 11/10 —
 * Apple: 379 ms para conectar; o `fetch` do Node fecha a conexão depois de 4 s parada, então
 * quase todo aviso pagava a conexão). Por isso `node:https` com um agente que mantém a
 * conexão aberta (HTTP/1.1 keep-alive) e `aquece()`: o detector avisa quando alguém aparece
 * numa câmera que pode notificar e a conexão TLS é aberta antes de o aviso ficar pronto.
 * Parada: nenhum timer nosso; a conexão fecha sozinha depois de OCIOSA_MS sem uso.
 *
 * HTTP/2 foi testado e **rejeitado**: a Apple responde 403 BadJwtToken ao mesmo token que
 * aceita por HTTP/1.1 (medido em 11/10 com 15 variações do pedido). Não tentar de novo sem
 * fato novo.
 */

const OCIOSA_MS = 10 * 60_000;

/**
 * Agente HTTPS que mantém a conexão e aceita uma já aberta por `aquece()`: quando precisa de
 * conexão nova para um serviço e há uma aquecida, usa essa em vez de abrir outra.
 */
class AgenteQuente extends https.Agent {
  readonly quentes = new Map<string, tls.TLSSocket>();

  constructor() {
    super({ keepAlive: true, maxSockets: 4, maxFreeSockets: 2, timeout: OCIOSA_MS });
  }

  override createConnection(
    opcoes: ClientRequestArgs,
    cb?: (erro: Error | null, fluxo: Duplex) => void,
  ): Duplex | null | undefined {
    const chave = `${opcoes.host}:${opcoes.port}`;
    const s = this.quentes.get(chave);
    if (s) {
      this.quentes.delete(chave);
      if (!s.destroyed) return s;
    }
    return super.createConnection(opcoes, cb);
  }

  /** Há conexão pronta (aquecida ou devolvida por um pedido anterior) para este serviço? */
  temPronta(host: string, porta: number): boolean {
    const quente = this.quentes.get(`${host}:${porta}`);
    if (quente && !quente.destroyed) return true;
    return Object.entries(this.freeSockets).some(([nome, lista]) => nome.startsWith(`${host}:${porta}:`) && (lista?.length ?? 0) > 0);
  }

  aquece(host: string, porta: number): void {
    if (this.temPronta(host, porta)) return;
    const chave = `${host}:${porta}`;
    const s = tls.connect({ host, port: porta, servername: host, ALPNProtocols: ["http/1.1"] });
    const larga = () => {
      if (this.quentes.get(chave) === s) this.quentes.delete(chave);
    };
    s.on("error", larga);
    s.on("close", larga);
    s.setTimeout(OCIOSA_MS, () => s.destroy()); // ninguém usou: não fica aberta para sempre
    this.quentes.set(chave, s);
  }
}

export interface Inscricao {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

interface Guardado {
  vapid: { publico: string; privado: JsonWebKey };
  inscricoes: Inscricao[];
}

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const deB64u = (s: string) => Buffer.from(s, "base64url");

/** Cifra o payload para um aparelho (RFC 8291). `salt`/`chaveServidor` só nos testes. */
export function cifra(
  payload: Buffer,
  p256dh: string,
  auth: string,
  teste?: { salt: Buffer; privadoServidor: Buffer },
): Buffer {
  const uaPublico = deB64u(p256dh);
  const segredoAuth = deB64u(auth);
  const ecdh = createECDH("prime256v1");
  if (teste) ecdh.setPrivateKey(teste.privadoServidor);
  else ecdh.generateKeys();
  const asPublico = ecdh.getPublicKey();
  const segredo = ecdh.computeSecret(uaPublico);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublico, asPublico]);
  const ikm = Buffer.from(hkdfSync("sha256", segredo, segredoAuth, info, 32));
  const salt = teste?.salt ?? randomBytes(16);
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cifrador = createCipheriv("aes-128-gcm", cek, nonce);
  // Registro único: payload + delimitador 0x02 (último registro), sem preenchimento.
  const corpo = Buffer.concat([cifrador.update(Buffer.concat([payload, Buffer.from([2])])), cifrador.final()]);
  const cabecalho = Buffer.alloc(21);
  salt.copy(cabecalho, 0);
  cabecalho.writeUInt32BE(4096, 16);
  cabecalho.writeUInt8(asPublico.length, 20);
  return Buffer.concat([cabecalho, asPublico, corpo, cifrador.getAuthTag()]);
}

/** JWT ES256 do VAPID para a origem do serviço de push. */
function vapidJwt(aud: string, privado: KeyObject, contato: string): string {
  const cab = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const corpo = b64u(Buffer.from(JSON.stringify({ aud, exp, sub: contato })));
  const assinatura = sign("sha256", Buffer.from(`${cab}.${corpo}`), {
    key: privado,
    dsaEncoding: "ieee-p1363",
  });
  return `${cab}.${corpo}.${b64u(assinatura)}`;
}

export class Push {
  #dados: Guardado;
  #privado: KeyObject;
  // JWT do VAPID por serviço de push. O token vale para toda a origem e pode ser reusado
  // (RFC 8292, seção 2): assina de novo só a cada hora, não a cada aviso.
  #jwt = new Map<string, { token: string; ate: number }>();
  #agente = new AgenteQuente();

  constructor(
    private readonly caminho: string,
    // "sub" do VAPID: o serviço de push usa para contato. Apple recusa localhost.
    private readonly contato: string,
    private readonly log: (m: string) => void,
    private readonly direto = true, // false nos testes que trocam o fetch
  ) {
    this.#dados = this.#carrega();
    this.#privado = createPrivateKey({ key: this.#dados.vapid.privado, format: "jwk" });
  }

  /** Chave pública do servidor (applicationServerKey do navegador). */
  get chavePublica(): string {
    return this.#dados.vapid.publico;
  }

  get aparelhos(): number {
    return this.#dados.inscricoes.length;
  }

  inscreve(i: Inscricao): void {
    if (!/^https:\/\//.test(i.endpoint) || !i.keys?.p256dh || !i.keys?.auth) return;
    this.#dados.inscricoes = [...this.#dados.inscricoes.filter((x) => x.endpoint !== i.endpoint), i].slice(-10);
    this.#salva();
  }

  remove(endpoint: string): void {
    this.#dados.inscricoes = this.#dados.inscricoes.filter((x) => x.endpoint !== endpoint);
    this.#salva();
  }

  tem(endpoint: string): boolean {
    return this.#dados.inscricoes.some((x) => x.endpoint === endpoint);
  }

  /**
   * Abre já a conexão com o serviço de push de cada aparelho (se não houver uma pronta).
   * Chamado quando alguém aparece numa câmera que pode avisar: o aviso que vem em seguida
   * encontra a conexão aberta. Sem aparelho inscrito não faz nada.
   */
  aquece(): void {
    if (!this.direto) return;
    for (const origem of new Set(this.#dados.inscricoes.map((i) => new URL(i.endpoint).origin))) {
      const u = new URL(origem);
      if (u.protocol === "https:") this.#agente.aquece(u.hostname, Number(u.port) || 443);
    }
  }

  /** POST pelo agente que mantém a conexão. Conexão reaproveitada que caiu: tenta outra vez. */
  #posta(url: URL, cabecalhos: Record<string, string>, corpo: Uint8Array, outraVez = true): Promise<{ status: number; texto: string }> {
    return new Promise((ok, erro) => {
      const req = https.request(
        url,
        { method: "POST", agent: this.#agente, headers: { ...cabecalhos, "content-length": String(corpo.length) } },
        (res) => {
          let texto = "";
          res.on("data", (d: Buffer) => {
            if (texto.length < 200) texto += d.toString();
          });
          res.on("end", () => ok({ status: res.statusCode ?? 0, texto }));
        },
      );
      req.setTimeout(10_000, () => req.destroy(new Error("tempo esgotado")));
      req.on("error", (e) => {
        // o serviço fechou a conexão parada bem na hora do pedido: uma nova resolve
        if (outraVez && req.reusedSocket) this.#posta(url, cabecalhos, corpo, false).then(ok, erro);
        else erro(e);
      });
      req.end(corpo);
    });
  }

  /** Envia a todos (ou a um aparelho). TTL curto: aviso velho não serve. */
  async envia(payload: object, so?: string): Promise<void> {
    const corpo = Buffer.from(JSON.stringify(payload));
    const alvos = this.#dados.inscricoes.filter((i) => !so || i.endpoint === so);
    await Promise.all(alvos.map((i) => this.#envia1(i, corpo)));
  }

  async #envia1(i: Inscricao, corpo: Buffer): Promise<void> {
    const t0 = performance.now();
    try {
      const url = new URL(i.endpoint);
      const aud = url.origin;
      const cabecalhos = {
        ttl: "600",
        urgency: "high",
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        authorization: `vapid t=${this.#vapid(aud)}, k=${this.chavePublica}`,
      };
      const cifrado = new Uint8Array(cifra(corpo, i.keys.p256dh, i.keys.auth));
      let r: { status: number; texto: string };
      if (this.direto && url.protocol === "https:") {
        r = await this.#posta(url, cabecalhos, cifrado);
      } else {
        const resp = await fetch(i.endpoint, {
          method: "POST",
          headers: cabecalhos,
          body: cifrado,
          signal: AbortSignal.timeout(10_000),
        });
        r = { status: resp.status, texto: resp.ok ? "" : await resp.text() };
      }
      if (r.status === 404 || r.status === 410) {
        this.remove(i.endpoint); // aparelho desinscreveu ou expirou
        this.log(`[push] inscrição expirada removida (${r.status})`);
      } else if (r.status < 200 || r.status >= 300) {
        this.log(`[push] serviço respondeu ${r.status} ${r.texto.slice(0, 120)}`);
      }
      // Só o que passa de meio segundo vai ao registro (13/10: o usuário viu a campainha tocar
      // na hora no painel e o push chegar segundos depois; isto separa o nosso tempo do da Apple).
      const ms = Math.round(performance.now() - t0);
      if (ms > 500) this.log(`[push] ${url.host} levou ${ms} ms para aceitar o aviso`);
    } catch (e) {
      this.log(`[push] falhou: ${String(e).slice(0, 120)}`);
    }
  }

  #vapid(aud: string): string {
    const guardado = this.#jwt.get(aud);
    if (guardado && Date.now() < guardado.ate) return guardado.token;
    const token = vapidJwt(aud, this.#privado, this.contato); // expira em 12 h; trocado em 1 h
    this.#jwt.set(aud, { token, ate: Date.now() + 3_600_000 });
    return token;
  }

  #carrega(): Guardado {
    try {
      const d = JSON.parse(readFileSync(this.caminho, "utf8")) as Guardado;
      if (d.vapid?.publico && d.vapid.privado) return { vapid: d.vapid, inscricoes: d.inscricoes ?? [] };
    } catch {
      /* primeira vez: gera as chaves */
    }
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = privateKey.export({ format: "jwk" });
    const pub = createPublicKey(privateKey).export({ format: "jwk" });
    const publico = b64u(Buffer.concat([Buffer.from([4]), deB64u(pub.x ?? ""), deB64u(pub.y ?? "")]));
    const d: Guardado = { vapid: { publico, privado: jwk }, inscricoes: [] };
    writeFileSync(this.caminho, JSON.stringify(d));
    return d;
  }

  #salva(): void {
    try {
      writeFileSync(this.caminho, JSON.stringify(this.#dados));
    } catch (e) {
      this.log(`[push] não salvou inscrições: ${String(e)}`);
    }
  }
}

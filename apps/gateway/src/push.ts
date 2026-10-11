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
import http2 from "node:http2";

/**
 * Web Push sem dependência: cifra RFC 8291 (aes128gcm) + VAPID RFC 8292, só node:crypto.
 *
 * Por que sem a lib `web-push`: são ~100 linhas e zero pacote a mais no gateway (que precisa
 * ficar leve). A cifra é validada contra o vetor de teste da própria RFC 8291
 * (`test/push.test.ts`). O push sai pela internet deste PC para o serviço do celular
 * (FCM/Apple); não passa pela rede das câmeras.
 *
 * Latência: abrir a conexão com o serviço custa mais que o aviso em si (medido em 11/10 —
 * Apple: 379 ms para conectar, 483 ms o primeiro pedido, 143 ms com a conexão aberta; o
 * `fetch` do Node fecha a conexão depois de 4 s parada, então quase todo aviso pagava a
 * conexão). Por isso HTTP/2 com uma sessão por serviço, mantida enquanto houver uso, e
 * `aquece()`: o detector avisa quando alguém aparece numa câmera que pode notificar e a
 * conexão é aberta antes de o aviso ficar pronto. Parada: nenhum timer nosso; a sessão
 * fecha sozinha depois de OCIOSA_MS sem uso. Serviço que não fala HTTP/2 cai no `fetch`.
 */

const OCIOSA_MS = 10 * 60_000;
const SEM_H2_MS = 10 * 60_000; // depois de falhar, quanto tempo sem tentar HTTP/2 de novo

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
  #sessoes = new Map<string, http2.ClientHttp2Session>();
  #semH2 = new Map<string, number>(); // origem -> até quando usar só o fetch

  constructor(
    private readonly caminho: string,
    // "sub" do VAPID: o serviço de push usa para contato. Apple recusa localhost.
    private readonly contato: string,
    private readonly log: (m: string) => void,
    private readonly h2 = true, // false nos testes que trocam o fetch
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
   * Abre já a conexão com o serviço de push de cada aparelho (se não houver uma aberta).
   * Chamado quando alguém aparece numa câmera que pode avisar: o aviso que vem em seguida
   * encontra a conexão pronta. Sem aparelho inscrito não faz nada.
   */
  aquece(): void {
    if (!this.h2) return;
    for (const origem of new Set(this.#dados.inscricoes.map((i) => new URL(i.endpoint).origin))) {
      this.#sessao(origem);
    }
  }

  #sessao(origem: string): http2.ClientHttp2Session | null {
    if (Date.now() < (this.#semH2.get(origem) ?? 0)) return null;
    const viva = this.#sessoes.get(origem);
    if (viva && !viva.closed && !viva.destroyed) return viva;
    let s: http2.ClientHttp2Session;
    try {
      s = http2.connect(origem);
    } catch {
      return null;
    }
    this.#sessoes.set(origem, s);
    const larga = () => {
      if (this.#sessoes.get(origem) === s) this.#sessoes.delete(origem);
    };
    let conectou = false;
    s.on("connect", () => (conectou = true));
    s.on("close", larga);
    s.on("goaway", () => {
      larga(); // o serviço pediu para trocar de conexão: a próxima abre outra
      s.close();
    });
    s.on("error", () => {
      larga();
      // Nem chegou a conectar: serviço sem HTTP/2 ou rede fora. Usa o fetch por um tempo.
      if (!conectou) this.#semH2.set(origem, Date.now() + SEM_H2_MS);
    });
    s.setTimeout(OCIOSA_MS, () => s.close());
    return s;
  }

  /** POST pela sessão HTTP/2. null = não deu para saber (cai no fetch). */
  #postaH2(
    s: http2.ClientHttp2Session,
    caminho: string,
    cabecalhos: Record<string, string>,
    corpo: Uint8Array,
  ): Promise<{ status: number; texto: string } | null> {
    return new Promise((ok) => {
      let req: http2.ClientHttp2Stream;
      try {
        req = s.request({ ":method": "POST", ":path": caminho, ...cabecalhos, "content-length": String(corpo.length) });
      } catch {
        ok(null);
        return;
      }
      let status = 0;
      let texto = "";
      const prazo = setTimeout(() => {
        req.close(http2.constants.NGHTTP2_CANCEL);
        ok(null);
      }, 10_000);
      req.on("response", (h) => (status = Number(h[":status"])));
      req.on("data", (d: Buffer) => {
        if (texto.length < 200) texto += d.toString();
      });
      req.on("end", () => {
        clearTimeout(prazo);
        ok(status ? { status, texto } : null);
      });
      req.on("error", () => {
        clearTimeout(prazo);
        ok(null);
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
      const sessao = this.h2 ? this.#sessao(aud) : null;
      let r = sessao ? await this.#postaH2(sessao, url.pathname + url.search, cabecalhos, cifrado) : null;
      if (!r) {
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

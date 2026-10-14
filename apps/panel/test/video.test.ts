// Ao vivo econômico (src/lib/video.ts) com um VideoDecoder de mentira: uma falha passageira
// do decodificador não pode mais prender o aparelho no modo normal.
// Rodar: pnpm --filter panel test
import assert from "node:assert/strict";
import { test } from "node:test";

type Opcoes = { output: (q: { timestamp: number }) => void; error: (e: Error) => void };
const criados: DecodificadorFalso[] = [];
/** O que o próximo decode() faz: "ok" entrega o quadro, "erro" chama error(), "nada" some. */
let comportamento: "ok" | "erro" | "nada" = "ok";

class DecodificadorFalso {
  state = "unconfigured";
  decodeQueueSize = 0;
  constructor(private readonly o: Opcoes) {
    criados.push(this);
  }
  configure(): void {
    this.state = "configured";
  }
  reset(): void {}
  close(): void {
    this.state = "closed";
  }
  decode(c: { timestamp: number }): void {
    if (comportamento === "ok") this.o.output({ timestamp: c.timestamp });
    else if (comportamento === "erro") {
      this.state = "closed";
      this.o.error(new Error("decodificador tomado de volta"));
    }
  }
}

const guardado = new Map<string, string>();
const armazem = {
  getItem: (k: string) => guardado.get(k) ?? null,
  setItem: (k: string, v: string) => void guardado.set(k, v),
  removeItem: (k: string) => void guardado.delete(k),
};
const definitivo = new Map<string, string>([["zelo.video.semH264", "1"]]); // a marca antiga
const g = globalThis as unknown as Record<string, unknown>;
const doc = { hidden: false };
g.document = doc;
g.location = { search: "" };
g.sessionStorage = armazem;
g.localStorage = {
  getItem: (k: string) => definitivo.get(k) ?? null,
  setItem: (k: string, v: string) => void definitivo.set(k, v),
  removeItem: (k: string) => void definitivo.delete(k),
};
g.VideoDecoder = DecodificadorFalso;
g.EncodedVideoChunk = class {
  timestamp: number;
  constructor(i: { timestamp: number }) {
    this.timestamp = i.timestamp;
  }
};

const video = await import("../src/lib/video.ts");

// Quadro-chave como o DVR manda: SPS, PPS e a fatia, com códigos de início.
const CHAVE = new Uint8Array([0, 0, 0, 1, 0x67, 0x64, 0, 0x15, 0xac, 0, 0, 0, 1, 0x68, 0xee, 0x3c, 0, 0, 0, 1, 0x65, 0x88, 0x80]);
const DELTA = new Uint8Array([0, 0, 0, 1, 0x41, 0x9a, 0x02]);

function decodificador() {
  let quadros = 0;
  let desistiu = 0;
  const d = new video.DecodificadorH264(
    () => quadros++,
    () => desistiu++,
  );
  let seq = 0;
  return {
    chave: () => d.pacote({ seq: seq++, key: true }, CHAVE),
    delta: () => d.pacote({ seq: seq++, key: false }, DELTA),
    fecha: () => d.fecha(),
    get quadros() {
      return quadros;
    },
    get desistiu() {
      return desistiu;
    },
  };
}

test("a marca definitiva antiga some: o Automático volta a tentar o econômico", () => {
  assert.equal(video.h264Falhou(), false);
  assert.equal(definitivo.has("zelo.video.semH264"), false);
});

test("uma falha solta do decodificador recomeça no próximo quadro-chave, sem desistir", () => {
  const c = decodificador();
  comportamento = "ok";
  c.chave();
  c.delta();
  assert.equal(c.quadros, 2);
  comportamento = "erro"; // o navegador tomou o decodificador (app saiu da frente e voltou)
  c.delta();
  assert.equal(c.desistiu, 0);
  comportamento = "ok";
  c.delta(); // sem quadro-chave ainda: nada sai
  assert.equal(c.quadros, 2);
  c.chave(); // recomeça com um decodificador novo
  c.delta();
  assert.equal(c.quadros, 4);
  assert.equal(c.desistiu, 0);
  c.fecha();
});

test("três falhas seguidas sem nenhum quadro: desiste (JPEG por uns minutos)", () => {
  const c = decodificador();
  comportamento = "erro";
  c.chave();
  c.chave();
  assert.equal(c.desistiu, 0);
  c.chave();
  assert.equal(c.desistiu, 1);
  c.fecha();
});

test("falha com a página escondida não conta", () => {
  const c = decodificador();
  comportamento = "erro";
  doc.hidden = true;
  for (let i = 0; i < 5; i++) c.chave();
  assert.equal(c.desistiu, 0);
  doc.hidden = false;
  comportamento = "ok";
  c.chave();
  assert.equal(c.quadros, 1);
  c.fecha();
});

test("a desistência vale por alguns minutos e só nesta abertura do app", () => {
  video.marcaH264Falhou();
  assert.equal(video.h264Falhou(), true);
  guardado.set("zelo.video.semH264", String(Date.now() - 6 * 60_000)); // 6 min atrás
  assert.equal(video.h264Falhou(), false);
  video.marcaH264Falhou();
  video.salvarModoVideo("auto"); // escolher de novo em Ajustes: tenta já
  assert.equal(video.h264Falhou(), false);
});

test("modo do ao vivo: Automático segue o gateway; Normal à mão só cede à perda", () => {
  const base = { pode: true, movel: false, rede: false as const, insiste: false };
  const usa = video.usaEconomico;
  assert.equal(usa({ ...base, modo: "auto" }), false); // Wi-Fi bom: normal
  assert.equal(usa({ ...base, modo: "auto", movel: true }), true); // Android em dados móveis
  assert.equal(usa({ ...base, modo: "auto", rede: "perda" }), true); // iPhone no 4G: o gateway mediu
  assert.equal(usa({ ...base, modo: "auto", rede: "longe" }), true);
  assert.equal(usa({ ...base, modo: "economico" }), true);
  assert.equal(usa({ ...base, modo: "normal", rede: "longe" }), false); // longe e sem perda: fica
  assert.equal(usa({ ...base, modo: "normal", rede: "perda" }), true); // o print de 13/10
  assert.equal(usa({ ...base, modo: "normal", rede: "perda", insiste: true }), false);
  for (const modo of ["auto", "economico", "normal"] as const) {
    assert.equal(usa({ ...base, modo, rede: "perda", pode: false }), false); // sem H.264 não há econômico
  }
});

test("a rede lenta é lembrada por 10 minutos e esquecida quando o gateway diz que está perto", () => {
  assert.equal(video.lembraRedeLenta(), false);
  video.guardaRedeLenta("perda");
  assert.equal(video.lembraRedeLenta(), "perda");
  const agora = Date.now;
  Date.now = () => agora() + 11 * 60_000;
  try {
    assert.equal(video.lembraRedeLenta(), false); // velha demais
  } finally {
    Date.now = agora;
  }
  video.guardaRedeLenta("longe");
  assert.equal(video.lembraRedeLenta(), "longe");
  video.guardaRedeLenta(false);
  assert.equal(video.lembraRedeLenta(), false);
  definitivo.set("zelo.video.lenta", "lixo");
  assert.equal(video.lembraRedeLenta(), false);
});

test("o 'longe' de cada conexão nova não apaga a perda já medida (iPhone no 4G, 14/10)", () => {
  const prox = video.proximaRede;
  assert.equal(prox(false, { lenta: true, motivo: "longe" }), "longe");
  assert.equal(prox("perda", { lenta: true, motivo: "longe" }), "perda"); // reabriu no 4G: segue no econômico
  assert.equal(prox("longe", { lenta: true, motivo: "perda" }), "perda");
  assert.equal(prox("perda", { lenta: false }), false); // chegou em casa (rede local)
  assert.equal(prox("longe", {}), "perda"); // recado antigo, sem motivo
  // o caso do registro: "Normal" à mão, perda lembrada da abertura anterior, gateway diz "longe"
  const rede = prox(video.lembraRedeLenta() || "perda", { lenta: true, motivo: "longe" });
  assert.equal(video.usaEconomico({ modo: "normal", pode: true, movel: false, rede, insiste: false }), true);
});

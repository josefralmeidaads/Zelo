// Central de alarme de mentira: fala o ISECNet v1 do Cloud da Intelbras o bastante para o
// alarme.ts (pedido do byte, pedido da central, estado, armar, desarmar). Serve aos testes
// e a uma pilha de teste inteira, sem tocar na central de verdade:
//
//   node --experimental-transform-types test/central-falsa.ts 9915 9916
//   ZELO_ALARME_NUVEM=127.0.0.1:9915 ALARME_MAC=001122334455 ALARME_SENHA=1234 …gateway…
//   curl http://127.0.0.1:9916/armar        (faz as vezes do teclado do local)
//   curl http://127.0.0.1:9916/desarmar | /ocupada | /livre | /muda | /volta | /estado
import { createServer as http } from "node:http";
import { createServer, type Server, type Socket } from "node:net";

const conferencia = (b: number[]) => b.reduce((x, v) => x ^ v, 0) ^ 0xff;
const quadro = (b: number[]) => Buffer.from([...b, conferencia(b)]);

export class CentralFalsa {
  armada = false;
  ocupada = false; // outro aparelho está com a central
  muda = false; // aceita a conexão e não responde nada
  conexoes = 0;
  leituras = 0;
  comandos: string[] = [];
  readonly servidor: Server;

  constructor() {
    this.servidor = createServer((s) => this.#atende(s));
  }

  escuta(porta = 0): Promise<number> {
    return new Promise((ok) =>
      this.servidor.listen(porta, "127.0.0.1", () => {
        const a = this.servidor.address();
        ok(typeof a === "object" && a ? a.port : porta);
      }),
    );
  }

  fecha(): Promise<void> {
    return new Promise((ok) => this.servidor.close(() => ok()));
  }

  #atende(s: Socket): void {
    this.conexoes++;
    let chegou = Buffer.alloc(0);
    let fase: "byte" | "central" | "comandos" = "byte";
    s.on("error", () => undefined);
    s.on("data", (d: Buffer) => {
      if (this.muda) return;
      chegou = Buffer.concat([chegou, d]);
      for (;;) {
        if (fase === "byte") {
          if (chegou.length < 3) return;
          chegou = chegou.subarray(3);
          s.write(quadro([0x01, 0x5c])); // o byte que embaralha o pedido
          fase = "central";
        } else if (fase === "central") {
          if (chegou.length < 20) return;
          chegou = chegou.subarray(20);
          if (this.ocupada) {
            s.write(Buffer.from([0xe8]));
            return;
          }
          s.write(Buffer.from([0xfe]));
          fase = "comandos";
        } else {
          const n = chegou[0];
          if (n === undefined || chegou.length < n + 2) return;
          const q = chegou.subarray(0, n + 2);
          chegou = chegou.subarray(n + 2);
          // [n][E9][21][senha em dígitos][comando…][21][conferência]
          let i = 3;
          while (i < q.length && (q[i] ?? 0) >= 0x30 && (q[i] ?? 0) <= 0x39) i++;
          const cmd = q[i];
          if (cmd === 0x5a) {
            this.leituras++;
            const c = new Array<number>(43).fill(0);
            c[18] = 0x24; // ANM 24 Net
            c[21] = this.armada ? 0x03 : 0x00;
            s.write(quadro([c.length + 1, 0xe9, ...c]));
          } else {
            if (cmd === 0x41) this.armada = true;
            if (cmd === 0x44) this.armada = false;
            this.comandos.push(cmd === 0x41 ? "armar" : cmd === 0x44 ? "desarmar" : `0x${(cmd ?? 0).toString(16)}`);
            s.write(quadro([0x02, 0xe9, 0xfe]));
          }
        }
      }
    });
  }
}

// Rodado direto: central na 1ª porta, controle por HTTP na 2ª.
if (process.argv[1]?.endsWith("central-falsa.ts")) {
  const c = new CentralFalsa();
  const porta = await c.escuta(Number(process.argv[2] ?? 9915));
  http((req, res) => {
    const rota = req.url ?? "";
    if (rota === "/armar") c.armada = true;
    else if (rota === "/desarmar") c.armada = false;
    else if (rota === "/ocupada") c.ocupada = true;
    else if (rota === "/livre") c.ocupada = false;
    else if (rota === "/muda") c.muda = true;
    else if (rota === "/volta") c.muda = false;
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({ armada: c.armada, ocupada: c.ocupada, muda: c.muda, conexoes: c.conexoes, leituras: c.leituras, comandos: c.comandos }),
    );
  }).listen(Number(process.argv[3] ?? 9916), "127.0.0.1");
  console.log(`central de mentira em 127.0.0.1:${porta}`);
}

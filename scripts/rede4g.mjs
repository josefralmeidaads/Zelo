// "Rede 4G" de mentira entre o painel de teste e o gateway: um proxy TCP que limita a banda
// de descida, atrasa nos dois sentidos e engasga de vez em quando (em TCP a perda de pacote
// aparece como parada + rajada). Um perfil por porta, todos apontando para o mesmo gateway.
// Uso: node scripts/rede4g.mjs <porta do gateway de teste>   (medir com scripts/medir4g.mjs)
import { createConnection, createServer } from "node:net";

const ALVO = Number(process.argv[2] ?? 4801);
// kbps de descida, ms de atraso por sentido, engasgo: a cada ~cadaS segundos, paraMs parado.
// Sorteio com semente (19/10): sem ela, dois blocos A e B do mesmo A/B pegam redes DIFERENTES —
// no 4G médio de 3 Mbps a mesma configuração deu 0 e 20 buracos em corridas seguidas, só pelo
// instante dos engasgos. Com ZELO_REDE_SEMENTE=<n> a rede é a mesma nas duas, e o que sobra de
// diferença é do Zelo. Sem a variável, continua sorteio de verdade.
const SEMENTE = Number(process.env.ZELO_REDE_SEMENTE || 0);
let _s = SEMENTE >>> 0;
const sorte = SEMENTE
  ? () => ((_s = (Math.imul(_s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  : Math.random;

const PERFIS = {
  4900: { nome: "sem limite (Wi-Fi/cabo)", kbps: 0, ms: 0, cadaS: 0, paraMs: 0 },
  4901: { nome: "4G bom (8 Mbps, 40 ms)", kbps: 8000, ms: 40, cadaS: 0, paraMs: 0 },
  4902: { nome: "4G médio (3 Mbps, 70 ms, engasgos)", kbps: 3000, ms: 70, cadaS: 6, paraMs: 400 },
  4903: { nome: "4G ruim (1 Mbps, 120 ms, engasgos)", kbps: 1000, ms: 120, cadaS: 4, paraMs: 800 },
  4904: { nome: "5G (50 Mbps, 20 ms)", kbps: 50000, ms: 20, cadaS: 0, paraMs: 0 },
  // 4G "nervoso" (13/10): o 4G de verdade não é uma torneira de vazão fixa. A banda muda o tempo
  // todo (kbpsMin..kbps, sorteada a cada ~mudaMs), a rádio para por 0,1–0,3 s a cada segundo
  // (retransmissão, troca de célula) e as confirmações do celular atrasam (ackMs). O 4905 é o
  // 4G do usuário nos prints de 13/10 (Vivo, 2 barras: 70 Mbps no pico, 60 ms de ping).
  4905: { nome: "4G bom e nervoso (20–70 Mbps, 60 ms)", kbps: 70000, kbpsMin: 20000, mudaMs: 400, ms: 60, cadaS: 0.9, paraMs: 170, ackMs: 60 },
  4906: { nome: "4G médio e nervoso (2–8 Mbps, 70 ms)", kbps: 8000, kbpsMin: 2000, mudaMs: 400, ms: 70, cadaS: 0.7, paraMs: 220, ackMs: 80 },
  // O caso dos prints de 13/10: o celular responde rápido (~22 ms de ida e volta pelo Tailscale)
  // mas o caminho só leva ~5 Mbps. Pela distância não se conclui nada: quem acusa é a perda.
  4907: { nome: "4G de resposta rápida e caminho estreito (5 Mbps, 11 ms)", kbps: 5000, ms: 11, cadaS: 0, paraMs: 0 },
};
// Fila do "caminho" (proxy do tailscale + buffers do sistema): o que já saiu do gateway e
// ainda não chegou ao celular. De propósito grande, como na vida real: é onde o atraso se
// esconde do gateway (o bufferedAmount dele não vê).
const FILA_MAX = 2_000_000;

for (const [porta, p] of Object.entries(PERFIS)) {
  createServer((cli) => {
    const srv = createConnection(ALVO, "127.0.0.1");
    cli.setNoDelay(true);
    srv.setNoDelay(true);
    const fim = () => (cli.destroy(), srv.destroy());
    cli.on("error", fim).on("close", fim);
    srv.on("error", fim).on("close", fim);
    // subida (painel -> gateway): o atraso, mais o sorteado de cada confirmação (em ordem)
    let subidaEm = 0;
    cli.on("data", (d) => {
      if (!p.ms) return void srv.write(d);
      subidaEm = Math.max(subidaEm, Date.now() + p.ms + (p.ackMs ?? 0) * sorte());
      setTimeout(() => srv.writable && srv.write(d), subidaEm - Date.now());
    });
    // descida (gateway -> painel): atraso + banda + engasgo
    if (!p.kbps) {
      srv.on("data", (d) => (p.ms ? setTimeout(() => cli.writable && cli.write(d), p.ms) : cli.write(d)));
      return;
    }
    const fila = []; // { d, em } — em = quando pode sair (atraso do caminho)
    let naFila = 0;
    let fichas = 0;
    let paradoAte = 0;
    let kbps = p.kbps;
    let mudaEm = 0;
    let proximoEngasgo = p.cadaS ? Date.now() + p.cadaS * 1000 * (0.5 + sorte()) : Infinity;
    srv.on("data", (d) => {
      fila.push({ d, em: Date.now() + p.ms });
      naFila += d.length;
      if (naFila > FILA_MAX) srv.pause();
    });
    const PASSO = 10;
    const t = setInterval(() => {
      const agora = Date.now();
      if (agora >= proximoEngasgo) {
        paradoAte = agora + p.paraMs * (0.5 + sorte());
        proximoEngasgo = agora + p.cadaS * 1000 * (0.5 + sorte());
      }
      if (agora < paradoAte) return;
      if (p.kbpsMin && agora >= mudaEm) {
        kbps = p.kbpsMin + (p.kbps - p.kbpsMin) * sorte();
        mudaEm = agora + p.mudaMs * (0.5 + sorte());
      }
      fichas = Math.min(fichas + (kbps * 125 * PASSO) / 1000, kbps * 125 * 0.1); // rajada de até 100 ms
      while (fila.length && fila[0].em <= agora && fichas > 0) {
        const item = fila[0];
        if (item.d.length <= fichas) {
          fila.shift();
          cli.write(item.d);
          fichas -= item.d.length;
          naFila -= item.d.length;
        } else {
          const n = Math.floor(fichas);
          if (n <= 0) break;
          cli.write(item.d.subarray(0, n));
          item.d = item.d.subarray(n);
          fichas -= n;
          naFila -= n;
        }
      }
      if (naFila < FILA_MAX / 2 && srv.isPaused()) srv.resume();
    }, PASSO);
    const para = () => clearInterval(t);
    cli.on("close", para);
    srv.on("close", para);
  }).listen(Number(porta), "127.0.0.1");
}
console.log("rede de teste no ar:", Object.entries(PERFIS).map(([k, v]) => `${k} = ${v.nome}`).join("; "));

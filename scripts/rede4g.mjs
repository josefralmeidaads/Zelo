// "Rede 4G" de mentira entre o painel de teste e o gateway: um proxy TCP que limita a banda
// de descida, atrasa nos dois sentidos e engasga de vez em quando (em TCP a perda de pacote
// aparece como parada + rajada). Um perfil por porta, todos apontando para o mesmo gateway.
// Uso: node scripts/rede4g.mjs <porta do gateway de teste>   (medir com scripts/medir4g.mjs)
import { createConnection, createServer } from "node:net";

const ALVO = Number(process.argv[2] ?? 4801);
// kbps de descida, ms de atraso por sentido, engasgo: a cada ~cadaS segundos, paraMs parado.
const PERFIS = {
  4900: { nome: "sem limite (Wi-Fi/cabo)", kbps: 0, ms: 0, cadaS: 0, paraMs: 0 },
  4901: { nome: "4G bom (8 Mbps, 40 ms)", kbps: 8000, ms: 40, cadaS: 0, paraMs: 0 },
  4902: { nome: "4G médio (3 Mbps, 70 ms, engasgos)", kbps: 3000, ms: 70, cadaS: 6, paraMs: 400 },
  4903: { nome: "4G ruim (1 Mbps, 120 ms, engasgos)", kbps: 1000, ms: 120, cadaS: 4, paraMs: 800 },
  4904: { nome: "5G (50 Mbps, 20 ms)", kbps: 50000, ms: 20, cadaS: 0, paraMs: 0 },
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
    // subida (painel -> gateway): só o atraso
    cli.on("data", (d) => (p.ms ? setTimeout(() => srv.writable && srv.write(d), p.ms) : srv.write(d)));
    // descida (gateway -> painel): atraso + banda + engasgo
    if (!p.kbps) {
      srv.on("data", (d) => (p.ms ? setTimeout(() => cli.writable && cli.write(d), p.ms) : cli.write(d)));
      return;
    }
    const fila = []; // { d, em } — em = quando pode sair (atraso do caminho)
    let naFila = 0;
    let fichas = 0;
    let paradoAte = 0;
    let proximoEngasgo = p.cadaS ? Date.now() + p.cadaS * 1000 * (0.5 + Math.random()) : Infinity;
    srv.on("data", (d) => {
      fila.push({ d, em: Date.now() + p.ms });
      naFila += d.length;
      if (naFila > FILA_MAX) srv.pause();
    });
    const PASSO = 10;
    const t = setInterval(() => {
      const agora = Date.now();
      if (agora >= proximoEngasgo) {
        paradoAte = agora + p.paraMs * (0.5 + Math.random());
        proximoEngasgo = agora + p.cadaS * 1000 * (0.5 + Math.random());
      }
      if (agora < paradoAte) return;
      fichas = Math.min(fichas + (p.kbps * 125 * PASSO) / 1000, p.kbps * 125 * 0.1); // rajada de até 100 ms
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

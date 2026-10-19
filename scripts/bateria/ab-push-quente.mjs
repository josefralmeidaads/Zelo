// A/B da conexão sempre quente do push (15/10): pilha de teste com o push falso imitando a Apple
// (ATRASO_MS=400 para abrir conexão, FECHA_OCIOSA_MS=20000 para fechar a parada), detecção desligada.
// Para cada lado: N pushes de teste espaçados de ESPACO s (mais que o tempo da conexão parada) e o
// tempo que o serviço levou para aceitar cada um, do registro do gateway.
// Uso (Git Bash, na raiz): node scripts/bateria/ab-push-quente.mjs [rodadas=2] [pushes=4] [espaco=30]
import { spawn, execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const [R, N, ESPACO] = [2, 4, 30].map((d, i) => Number(process.argv[2 + i] ?? d));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const res = { 0: [], 1: [] };
for (let r = 0; r < R; r++) {
  for (const q of [0, 1]) {
    execSync("powershell -NoProfile -File scripts/bateria/mata9.ps1", { stdio: "ignore" });
    await dorme(2000);
    const log = `scripts/bateria/saida/pushq${q}-${r}.log`;
    const env = { ...process.env, ZELO_PUSH_QUENTE: String(q), ATRASO_MS: "400", FECHA_OCIOSA_MS: "20000", CENARIO: "real8", DET: "8", TETO: "4", DVR_RTSP: "1", RTSP_ATRASO_MS: "60" };
    const p = spawn("node", ["scripts/bateria/pilha9.mjs"], { env, stdio: ["ignore", "pipe", "pipe"] });
    let texto = "";
    p.stdout.on("data", (d) => (texto += d));
    p.stderr.on("data", (d) => (texto += d));
    for (let i = 0; i < 90 && !texto.includes("PILHA9 NO AR"); i++) await dorme(2000);
    // segundo aparelho no mesmo serviço (como os dois iPhones da produção): mesma chave, outro endereço
    {
      const insc = JSON.parse(readFileSync("scripts/bateria/inscricao.json", "utf8"));
      const ws0 = new WebSocket("ws://127.0.0.1:4801/ws");
      await new Promise((ok) => (ws0.onopen = ok));
      ws0.send(JSON.stringify({ type: "avisoAparelho", acao: "inscrever", inscricao: { ...insc, endpoint: insc.endpoint + "2" } }));
      await dorme(500);
      ws0.close();
    }
    await dorme(5000);
    for (let k = 0; k < N; k++) {
      await dorme(ESPACO * 1000);
      const ws = new WebSocket("ws://127.0.0.1:4801/ws");
      await new Promise((ok) => (ws.onopen = ok));
      ws.send(JSON.stringify({ type: "zonaTestar", channel: 1 + (k % 2), zona: "campainha" }));
      await dorme(5500);
      ws.close();
    }
    const ms = [...texto.matchAll(/\[push\] 127\.0\.0\.1:8443 aceitou em (\d+) ms \((conexão [^)]+)\)/g)].map((m) => ({ ms: Number(m[1]), conexao: m[2] }));
    res[q].push(...ms);
    console.log(`quente=${q} rodada ${r + 1}:`, ms.map((x) => `${x.ms} ms (${x.conexao})`).join(", "));
    p.kill();
    await dorme(1000);
  }
}
execSync("powershell -NoProfile -File scripts/bateria/mata9.ps1", { stdio: "ignore" });
for (const q of [0, 1]) {
  const v = res[q].map((x) => x.ms).sort((a, b) => a - b);
  console.log(`quente=${q}: ${v.length} pushes, mediana ${v[Math.floor(v.length / 2)]} ms, pior ${v[v.length - 1]} ms, conexão pronta em ${res[q].filter((x) => x.conexao.includes("pronta")).length}`);
}
process.exit(0);

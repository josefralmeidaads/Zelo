// A/B da prioridade da produção sob carga (13/10): alterna o gateway e o detector de produção
// entre "BelowNormal" (o padrão das tarefas agendadas do Windows) e "Normal", com a pilha de teste
// de 9 câmeras rodando ao lado para disputar a máquina, e mede na produção a inferência das câmeras
// que detectam e os quadros/s do ao vivo. Termina sempre em Normal.
// Uso: node scripts/bateria/ab-prioridade.mjs [rodadas=2] [segundos=20]
import { execSync } from "node:child_process";

const N = Number(process.argv[2] ?? 2);
const SEG = Number(process.argv[3] ?? 20);
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const prioridade = (p) =>
  execSync(
    `powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'dist[\\\\/]index' -and $_.CommandLine -notmatch '4801') -or ($_.Name -eq 'python.exe' -and $_.CommandLine -match 'zelo_detector') } | ForEach-Object { try { (Get-Process -Id $_.ProcessId).PriorityClass = '${p}' } catch {} }"`,
    { stdio: "ignore" },
  );
const med = (v) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);
const p95 = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.95)] : null);

async function mede() {
  const ws = new WebSocket("ws://127.0.0.1:4800/ws");
  ws.binaryType = "arraybuffer";
  const inf = [];
  const qs = {};
  let contando = false;
  ws.onmessage = (e) => {
    if (typeof e.data === "string" || !contando) return;
    const k = new DataView(e.data).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, k)));
    qs[h.channel] = (qs[h.channel] ?? 0) + 1;
    if (h.stats?.detectFps > 0 && h.stats.inferMs > 0) inf.push(h.stats.inferMs);
  };
  await new Promise((ok) => (ws.onopen = ok));
  ws.send(JSON.stringify({ type: "assistir", channels: [1, 2, 3, 4, 5, 6, 7] }));
  await dorme(4000);
  contando = true;
  await dorme(SEG * 1000);
  ws.close();
  const q = Object.values(qs).map((n) => n / SEG);
  return { inf_mediana: med(inf), inf_p95: p95(inf), qs_media: +(q.reduce((a, b) => a + b, 0) / Math.max(1, q.length)).toFixed(1), qs_pior_camera: +Math.min(...q).toFixed(1) };
}

const res = { BelowNormal: [], Normal: [] };
for (let r = 0; r < N; r++) {
  for (const p of ["BelowNormal", "Normal"]) {
    prioridade(p);
    await dorme(8000);
    const m = await mede();
    res[p].push(m);
    console.log(p.padEnd(11), JSON.stringify(m));
  }
}
prioridade("Normal");
for (const [p, v] of Object.entries(res)) {
  const pega = (k) => med(v.map((x) => x[k]));
  console.log(`RESUMO ${p.padEnd(11)} inferência mediana ${pega("inf_mediana")} ms, p95 ${pega("inf_p95")} ms, quadros/s ${pega("qs_media")} (pior câmera ${pega("qs_pior_camera")})`);
}
process.exit(0);

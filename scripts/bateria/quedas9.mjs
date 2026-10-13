// Teste de queda de câmera na pilha de 9 (porta 4801): derruba a câmera RTSP de mentira
// (scripts/rtsp-teste.py, que serve as câmeras 5–9), espera FORA segundos, religa com os
// mesmos argumentos e mede, por stream, quanto tempo passou entre a câmera voltar a aceitar
// conexão e o vídeo voltar ("streaming"). É o cenário de câmera Wi-Fi que reinicia ou perde
// o sinal; a troca de caminho do Tailscale (pacote sumindo, sem recusa) não dá para imitar
// sem mexer na rede do Windows — essa mede-se na produção com scripts/quedas.mjs.
// Uso: node scripts/bateria/quedas9.mjs [segundos fora, separados por vírgula = 4,7,12] [saida.jsonl]
import { execSync, spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import net from "node:net";

const FORA = (process.argv[2] ?? "4,7,12").split(",").map(Number);
const SAIDA = process.argv[3];
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => execSync(`powershell -NoProfile -Command "${c}"`, { encoding: "utf8" }).trim();

const ws = new WebSocket("ws://127.0.0.1:4801/ws");
ws.binaryType = "arraybuffer";
const fase = new Map(); // "canal/stream" -> { fase, desde }
ws.onmessage = (e) => {
  if (typeof e.data !== "string") return;
  const m = JSON.parse(e.data);
  if (m.type === "phase") fase.set(`${m.channel}/${m.stream ?? "video"}`, { fase: m.phase, desde: Date.now() });
};
await new Promise((ok) => (ws.onopen = ok));
ws.send(JSON.stringify({ type: "assistir", channels: [1, 2, 3, 4, 5, 6, 7, 8, 9] }));
await dorme(6000);

const aceita = (porta) =>
  new Promise((ok) => {
    const s = net.connect({ host: "127.0.0.1", port: porta, timeout: 300 });
    s.on("connect", () => (s.destroy(), ok(true)));
    s.on("error", () => ok(false));
    s.on("timeout", () => (s.destroy(), ok(false)));
  });

const todas = [];
for (const fora of FORA) {
  const linha = ps("(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -like '*rtsp-teste.py*' } | Select-Object -First 1 | ForEach-Object { '' + $_.ProcessId + '|' + $_.CommandLine })");
  const [pid, cmd] = [linha.slice(0, linha.indexOf("|")), linha.slice(linha.indexOf("|") + 1)];
  const partes = cmd.split(/\s+/).map((p) => p.replace(/^"|"$/g, ""));
  const porta = Number(partes.find((p) => /^\d+=/.test(p)).split("=")[0]);
  const proprias = [...fase.keys()].filter((k) => Number(k.split("/")[0]) >= 5 && fase.get(k).fase === "streaming");
  ps(`Stop-Process -Id ${pid} -Force -Confirm:$false`);
  const caiu = Date.now();
  await dorme(fora * 1000);
  spawn(partes[0], partes.slice(1), { stdio: "ignore", detached: true, cwd: partes[1].replace(/[\\/]scripts[\\/]rtsp-teste\.py$/, "/apps/detector") }).unref();
  while (!(await aceita(porta))) await dorme(40);
  const voltou = Date.now();
  // espera todas voltarem (até 40 s)
  const fim = Date.now() + 40_000;
  const pronto = () => proprias.every((k) => fase.get(k).fase === "streaming" && fase.get(k).desde > voltou);
  while (!pronto() && Date.now() < fim) await dorme(50);
  const demoras = Object.fromEntries(proprias.map((k) => [k, fase.get(k).fase === "streaming" && fase.get(k).desde > voltou ? fase.get(k).desde - voltou : null]));
  const v = Object.values(demoras).filter((x) => x !== null).sort((a, b) => a - b);
  const r = { fora_s: fora, camera_voltou_apos_ms: voltou - caiu, streams: proprias.length, voltaram: v.length, mediana_ms: v[v.length >> 1] ?? null, pior_ms: v.at(-1) ?? null, demoras };
  todas.push(r);
  console.log(JSON.stringify(r));
  if (SAIDA) appendFileSync(SAIDA, `${JSON.stringify(r)}\n`);
  await dorme(8000);
}
process.exit(0);

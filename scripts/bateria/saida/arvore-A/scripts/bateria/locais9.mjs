// Aviso de local sem câmera (15/10, apps/gateway/src/locais.ts) na pilha de 9 (porta 4801), com o
// push falso. Suba a pilha com os locais e prazos curtos:
//   ZELO_LOCAIS="Arquivos=1,2,3,4;Mentira=5,6,7,8,9" ZELO_LOCAL_FORA_S=20 ZELO_LOCAL_VOLTA_S=5 node scripts/bateria/pilha9.mjs
// As câmeras 5–9 vêm todas da câmera RTSP de mentira (scripts/rtsp-teste.py): derrubá-la = o
// local "Mentira" inteiro fora (como a chácara sem a TV box); 1–4 leem gravação e ficam de pé.
// Roteiro: queda curta (8 s, não avisa), queda longa (FORA s, avisa uma vez e a volta uma vez),
// queda que volta e cai de novo dentro do VOLTA (não avisa a volta). Imprime a /saude a cada passo;
// os avisos aparecem na saída da pilha como linhas "LOCAL <hora> <título> | <corpo>".
// Uso: node scripts/bateria/locais9.mjs [segundos da queda longa = 30]
import { execSync, spawn } from "node:child_process";
import net from "node:net";

const LONGA = Number(process.argv[2] ?? 30);
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (c) => execSync(`powershell -NoProfile -Command "${c}"`, { encoding: "utf8" }).trim();
const hora = () => new Date().toISOString().slice(11, 19);
const saude = async (rotulo) => {
  const s = await (await fetch("http://127.0.0.1:4801/saude")).json();
  console.log(hora(), rotulo.padEnd(28), JSON.stringify(s.locais));
};

const ws = new WebSocket("ws://127.0.0.1:4801/ws");
await new Promise((ok) => (ws.onopen = ok));
ws.onmessage = () => {};
ws.send(JSON.stringify({ type: "assistir", channels: [1, 2, 3, 4, 5, 6, 7, 8, 9] }));
await dorme(8000);
await saude("todas no ar");

const aceita = (porta) =>
  new Promise((ok) => {
    const s = net.connect({ host: "127.0.0.1", port: porta, timeout: 300 });
    s.on("connect", () => (s.destroy(), ok(true)));
    s.on("error", () => ok(false));
    s.on("timeout", () => (s.destroy(), ok(false)));
  });
// A câmera de mentira da pilha é achada pela linha de comando uma vez (o PowerShell leva ~3 s);
// depois o teste mata e religa pelo PID, na hora: a "piscada" do passo 3 precisa durar 2 s, não 5.
const linha = ps("(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'python.exe' -and $_.CommandLine -like '*rtsp-teste.py*' } | Select-Object -First 1 | ForEach-Object { '' + $_.ProcessId + '|' + $_.CommandLine })");
let pid = Number(linha.slice(0, linha.indexOf("|")));
const partes = linha.slice(linha.indexOf("|") + 1).split(/\s+/).map((p) => p.replace(/^"|"$/g, ""));
const porta = Number(partes.find((p) => /^\d+=/.test(p)).split("=")[0]);
function derruba() {
  process.kill(pid);
  console.log(hora(), "   câmeras 5–9 derrubadas");
}
async function religa() {
  const p = spawn(partes[0], partes.slice(1), { stdio: "ignore", detached: true, cwd: partes[1].replace(/[\\/]scripts[\\/]rtsp-teste\.py$/, "/apps/detector") });
  p.unref();
  pid = p.pid;
  while (!(await aceita(porta))) await dorme(40);
  console.log(hora(), "   câmeras 5–9 religadas");
}

console.log(hora(), "1) queda curta de 8 s: não deve avisar");
derruba();
await dorme(4000);
await saude("curta, no meio");
await dorme(4000);
await religa();
await dorme(8000);
await saude("curta, depois");

console.log(hora(), `2) queda longa de ${LONGA} s: um aviso de queda e, depois de firmar, um de volta`);
derruba();
await dorme(LONGA * 1000);
await saude("longa, antes de religar");
await religa();
await dorme(2000);
await saude("longa, recém-voltada");
await dorme(12000);
await saude("longa, firmada");

console.log(hora(), `3) cai de novo por ${LONGA} s, volta 2 s e cai: a volta não pode ser avisada`);
derruba();
await dorme(LONGA * 1000);
await religa();
await dorme(2500);
derruba();
await dorme(15000);
await saude("pisca, ainda fora");
await religa();
await dorme(15000);
await saude("pisca, voltou de vez");
ws.close();
process.exit(0);

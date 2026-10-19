// Mede o ao vivo pela "rede 4G" de mentira (rede4g.mjs): para cada perfil de rede e nº de
// câmeras, fica SEG segundos como um painel e anota quadros/s por câmera, atraso de cada
// quadro (agora − hora em que o detector o emitiu), buracos, dados gastos, e quanto demora um
// recado de controle (o caminho dos alertas e do estado do alarme) com o vídeo correndo.
// Precisa de um gateway de teste (outra porta e pasta de dados, câmeras lendo gravações:
// ZELO_PORT, ZELO_DADOS, ZELO_ARQUIVO_<n>) e do rede4g.mjs na frente dele. Nunca na produção.
// Passo a passo em docs/specs/video-rede-movel.md.
// Uso: node scripts/medir4g.mjs <rótulo> [--ack] [--h264] [--cams=2,4,8]
//        [--portas=4900,4901,4902,4903] [--seg=25] [--pid=<pid do gateway de teste>] [--saida=resultados.jsonl]
import { exec } from "node:child_process";
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
const rotulo = args[0] ?? "medida";
const opc = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const ACK = args.includes("--ack");
const H264 = args.includes("--h264");
// --auto: faz como o painel em "Automático" no PC — começa em JPEG e passa ao econômico
// quando o gateway avisa que a rede está lenta (redeLenta). --aquece=<s>: espera antes de medir.
const AUTO = args.includes("--auto");
// --cede: como o painel com "Normal" escolhido à mão — só passa ao econômico quando o gateway
// diz que o vídeo normal está se perdendo (motivo "perda"), e não volta.
const CEDE = args.includes("--cede");
const AQUECE = Number(opc("aquece", "6"));
// O medidor faz o papel de um aparelho DE FORA (como o celular pelo Tailscale): sem isso o gateway o
// trata como painel desta máquina (Host 127.0.0.1, sem x-forwarded-for: ehLocal, 15/10) e nunca manda
// "redeLenta" — o --auto deixou de passar ao econômico. --local mede como o painel do PC.
const CABECALHOS = args.includes("--local") ? {} : { headers: { "x-forwarded-for": "100.64.0.99" } };
const CAMS = opc("cams", "2,4,8").split(",").map(Number);
const PORTAS = opc("portas", "4900,4901,4902,4903").split(",").map(Number);
const SEG = Number(opc("seg", "25"));
const NOMES = { 4900: "sem limite", 4901: "4G bom 8 Mbps", 4902: "4G médio 3 Mbps", 4903: "4G ruim 1 Mbps", 4904: "5G 50 Mbps", 4905: "4G bom e nervoso 20–70 Mbps", 4906: "4G médio e nervoso 2–8 Mbps", 4907: "4G rápido e estreito 5 Mbps" };
const pid = Number(opc("pid", "0")); // sem pid: não mede CPU
const SAIDA = opc("saida", "");
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (v, p) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : null);

// exec assíncrono: o execSync travava este "painel" 1–2 s e ele parava de confirmar.
function cpu() {
  if (!pid) return Promise.resolve({ g: 0, d: 0, t: Date.now() / 1000 });
  const ps = `$f=@(${pid}); $todos=Get-CimInstance Win32_Process; for($i=0;$i -lt 3;$i++){ $f += @($todos | Where-Object { $f -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) }; $f=$f | Select-Object -Unique; $gp=Get-Process -Id ${pid}; $py=@($f | Where-Object { $_ -ne ${pid} } | ForEach-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue } | Where-Object { $_.ProcessName -eq 'python' }); ''+$gp.TotalProcessorTime.TotalSeconds+';'+($py | Measure-Object -Property CPU -Sum).Sum`;
  return new Promise((ok) =>
    exec(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, (_e, saida) => {
      const [g, d] = String(saida).trim().replace(/,/g, ".").split(";").map(Number);
      ok({ g, d, t: Date.now() / 1000 });
    }),
  );
}

async function uma(porta, n) {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, CABECALHOS);
  ws.binaryType = "arraybuffer";
  await new Promise((ok, erro) => ((ws.onopen = ok), (ws.onerror = erro)));
  const conectou = Date.now();
  let emH264 = H264;
  const m = { atrasos: [], porCam: {}, porSeg: {}, bytes: 0, buracos: 0, piorBuraco: 0, lista: [], rtt: [], tipos: {}, chaves: 0, alertas: [], inf: [] };
  const ultimo = {};
  let medindo = false, recebidos = 0, ultAck = 0, pedido = 0, depois, trocou = 0;
  const canais = Array.from({ length: n }, (_, i) => i + 1);
  let pedindo = [];
  const confirma = () => {
    depois = undefined;
    ultAck = Date.now();
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: "recebi", n: recebidos }));
  };
  ws.onmessage = (e) => {
    const agora = Date.now();
    if (typeof e.data === "string") {
      const j = JSON.parse(e.data);
      // alerta de zona (o que toca a sirene no painel): do instante do evento até chegar aqui
      if (j.type === "alerta" && medindo) m.alertas.push(agora - j.ts);
      // como o painel em "Automático": obedece ao gateway nos dois sentidos (lenta: false = voltou
      // à rede local) — o recado pode chegar antes de o vídeo ser pedido
      if (j.type === "redeLenta" && (AUTO || (CEDE && j.lenta !== false && (j.motivo ?? "perda") === "perda"))) {
        const quer = j.lenta !== false;
        if (quer && !trocou) trocou = Date.now();
        if (quer !== emH264) {
          emH264 = quer;
          if (pedindo.length) ws.send(JSON.stringify({ type: "assistir", channels: pedindo, ...(emH264 ? { h264: true } : {}), ...(ACK ? { confirma: true } : {}) }));
        }
      }
      if (j.type === "estado" && pedido) {
        if (medindo) m.rtt.push(agora - pedido);
        pedido = 0;
      }
      return;
    }
    const tam = new DataView(e.data).getUint32(0, true);
    const h = JSON.parse(new TextDecoder().decode(new Uint8Array(e.data, 4, tam)));
    recebidos++;
    if (ACK) {
      if (recebidos <= 16 || agora - ultAck >= 100) confirma(); // as primeiras na hora, como o painel
      else depois ??= setTimeout(confirma, 100); // como o painel: a última confirmação nunca fica por mandar
    }
    if (!medindo) return;
    const ch = h.channel;
    m.bytes += e.data.byteLength;
    m.porCam[ch] = (m.porCam[ch] ?? 0) + 1;
    (m.porSeg[ch] ??= {})[Math.floor(agora / 1000)] = (m.porSeg[ch]?.[Math.floor(agora / 1000)] ?? 0) + 1;
    m.tipos[h.type] = (m.tipos[h.type] ?? 0) + 1;
    if (h.key) m.chaves++;
    m.atrasos.push(agora - h.ts);
    // custo da detecção visto pelo painel: ms da inferência de cada quadro de câmera que detecta
    if (h.stats?.inferMs > 0 && h.stats?.detectFps > 0) m.inf.push(h.stats.inferMs);
    if (ultimo[ch] && agora - ultimo[ch] > 1000) {
      m.buracos++;
      m.piorBuraco = Math.max(m.piorBuraco, agora - ultimo[ch]);
      // A HORA de cada buraco, não só a contagem (19/10): sem ela não dá para casar o buraco
      // com o que o gateway estava fazendo naquele segundo (ver apps/gateway/src/espia.ts).
      if (m.lista.length < 200) m.lista.push({ ch, de: Date.now() - (agora - ultimo[ch]), ate: Date.now(), ms: Math.round(agora - ultimo[ch]) });
    }
    ultimo[ch] = agora;
  };
  // Abre uma câmera de cada vez, com um intervalo: no DVR de verdade os streams abrem em
  // momentos diferentes e os quadros-chave (a cada 2 s) não caem todos no mesmo instante.
  if (AUTO) await dorme(700); // como quem abre o app e toca em "Ao vivo": o gateway já mediu o caminho
  for (let k = 1; k <= n; k++) {
    pedindo = canais.slice(0, k);
    ws.send(JSON.stringify({ type: "assistir", channels: pedindo, ...(emH264 ? { h264: true } : {}), ...(ACK ? { confirma: true } : {}) }));
    await dorme(230);
  }
  const aberto = Date.now();
  await dorme(AQUECE * 1000);
  // A CPU de antes é medida ANTES de começar a contar (14/10): com `medindo` ligado durante a medida
  // (2–10 s de PowerShell), os quadros dela entravam na conta sem entrar no tempo e os quadros/s saíam
  // inflados (22,6 "por câmera" com teto de 15, pior quanto mais câmeras).
  const a = await cpu();
  medindo = true;
  const t0 = Date.now();
  while (Date.now() - t0 < SEG * 1000) {
    if (!pedido) {
      pedido = Date.now();
      ws.send(JSON.stringify({ type: "detectar", channel: 1, enabled: true })); // já ligada: só devolve "estado"
    }
    await dorme(1500);
  }
  // para de contar ANTES de medir a CPU: essa medida leva ~1 s e os quadros que chegavam nela
  // entravam na conta sem entrar no tempo (inflava os quadros/s em ~3–8%)
  medindo = false;
  const seg = (Date.now() - t0) / 1000;
  const b = await cpu();
  ws.close();
  const fps = canais.map((c) => (m.porCam[c] ?? 0) / seg);
  // Pior segundo e 5º percentil dos segundos inteiros de cada câmera (o 1º e o último, que
  // são parciais, ficam de fora; segundo sem quadro nenhum conta como 0).
  const s0 = Math.floor(t0 / 1000) + 1;
  const s1 = Math.floor((t0 + seg * 1000) / 1000) - 1;
  const porSegundo = canais.map((c) => {
    const v = [];
    for (let s = s0; s <= s1; s++) v.push(m.porSeg[c]?.[s] ?? 0);
    return v.sort((a, b) => a - b);
  });
  return {
    rotulo,
    ...(AUTO || CEDE ? { passou_ao_economico_s: trocou ? Math.round((trocou - conectou) / 100) / 10 : null, terminou_em: emH264 ? "economico" : "normal" } : {}),
    rede: NOMES[porta] ?? porta,
    cameras: n,
    quadros_s_por_camera: +(fps.reduce((x, y) => x + y, 0) / n).toFixed(1),
    pior_camera_q_s: +Math.min(...fps).toFixed(1),
    pior_segundo: Math.min(...porSegundo.map((v) => v[0] ?? 0)),
    pior_segundo_por_camera: Object.fromEntries(canais.map((c, i) => [c, porSegundo[i][0] ?? 0])),
    maior_segundo: Math.max(...porSegundo.map((v) => v[v.length - 1] ?? 0)),
    segundo_p5: Math.min(...porSegundo.map((v) => v[Math.floor(v.length * 0.05)] ?? 0)),
    segundos_abaixo_de_11: porSegundo.reduce((n, v) => n + v.filter((x) => x < 11).length, 0),
    segundos_medidos: porSegundo.reduce((n, v) => n + v.length, 0),
    q_s_por_camera: Object.fromEntries(canais.map((c, i) => [c, +fps[i].toFixed(1)])),
    atraso_ms_mediana: pct(m.atrasos, 0.5),
    inferencia_ms_mediana: pct(m.inf, 0.5),
    inferencia_ms_p95: pct(m.inf, 0.95),
    atraso_ms_p95: pct(m.atrasos, 0.95),
    buracos_1s: m.buracos,
    pior_buraco_ms: m.piorBuraco,
    buracos: m.lista,
    mbps: +((m.bytes * 8) / seg / 1e6).toFixed(2),
    controle_ms_mediana: pct(m.rtt, 0.5),
    controle_ms_pior: m.rtt.length ? Math.max(...m.rtt) : null,
    alertas: m.alertas.length,
    alerta_ms_mediana: pct(m.alertas, 0.5),
    alerta_ms_pior: m.alertas.length ? Math.max(...m.alertas) : null,
    detector_cpu: +(((b.d - a.d) / (b.t - a.t)) * 100).toFixed(1),
    gateway_cpu: +(((b.g - a.g) / (b.t - a.t)) * 100).toFixed(1),
    tipos: m.tipos,
  };
}

for (const n of CAMS) {
  for (const porta of PORTAS) {
    const r = await uma(porta, n).catch((e) => ({ rotulo, rede: NOMES[porta], cameras: n, erro: String(e) }));
    console.log(JSON.stringify(r));
    if (SAIDA) appendFileSync(SAIDA, JSON.stringify(r) + "\n");
    await dorme(2500);
  }
}
process.exit(0);

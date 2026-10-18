// Repassa chegadas gravadas (fluidez.mjs --traco) pelo compasso do painel com ajustes diferentes, nos
// MESMOS dados: travadas na tela (intervalo > 200 ms), pulos (dois quadros pintados a menos de 20 ms,
// o olho vê um salto) e a espera acrescentada. A/B exato, sem o ruído de medir ao vivo em horas diferentes.
// Uso: node --experimental-transform-types --no-warnings scripts/bateria/compasso-replay.mjs <traco.jsonl> [modo]
import { readFileSync } from "node:fs";

const { Compasso } = await import(new URL("../../apps/panel/src/lib/compasso.ts", import.meta.url).href);
const [arq, soModo] = process.argv.slice(2);
const tracos = readFileSync(arq, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((t) => !soModo || t.modo === soModo);

const VARIANTES = {
  "atual (3 s, 95%, 250)": { janela: 48, pct: 0.95, maxMs: 250 },
  "6 s, 95%, 250": { janela: 96, pct: 0.95, maxMs: 250 },
  "6 s, 98%, 250": { janela: 96, pct: 0.98, maxMs: 250 },
  "10 s, 98%, 250": { janela: 150, pct: 0.98, maxMs: 250 },
  "10 s, 99%, 250": { janela: 150, pct: 0.99, maxMs: 250 },
  "10 s, 99%, 300": { janela: 150, pct: 0.99, maxMs: 300 },
  "solavanco 10 s": { janela: 48, pct: 0.95, maxMs: 250, picoMeiaVidaS: 10 },
  "solavanco 20 s": { janela: 48, pct: 0.95, maxMs: 250, picoMeiaVidaS: 20 },
  "solavanco 40 s": { janela: 48, pct: 0.95, maxMs: 250, picoMeiaVidaS: 40 },
  "solavanco 20 s, 300": { janela: 48, pct: 0.95, maxMs: 300, picoMeiaVidaS: 20 },
  "solavanco 60 s, 350": { janela: 48, pct: 0.95, maxMs: 350, picoMeiaVidaS: 60 },
  "solavanco 120 s, 450": { janela: 48, pct: 0.95, maxMs: 450, picoMeiaVidaS: 120 },
  "sem compasso": null,
};
const pct = (v, p) => (v.length ? [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] : 0);

let base = 1000; // canais distintos por variante: o compasso lembra o vaivém por canal
console.log(`${tracos.length} gravações (${tracos.map((t) => t.rotulo).join(", ")})`);
for (const [nome, ajuste] of Object.entries(VARIANTES)) {
  let travadas = 0, pulos = 0, quadros = 0;
  const esperas = [];
  for (const t of tracos) {
    base += 100;
    const porCam = new Map();
    for (const [ch, pts, chegada] of t.quadros) {
      let c = porCam.get(ch);
      if (!c) porCam.set(ch, (c = { comp: ajuste ? new Compasso(base + ch, ajuste) : null, pintas: [] }));
      const em = c.comp ? Math.max(chegada, c.comp.quando(pts, chegada)) : chegada;
      c.pintas.push(em);
      esperas.push(em - chegada);
    }
    for (const { pintas } of porCam.values()) {
      pintas.sort((a, b) => a - b);
      quadros += pintas.length;
      for (let i = 1; i < pintas.length; i++) {
        const iv = pintas[i] - pintas[i - 1];
        if (iv > 200) travadas++;
        if (iv < 20) pulos++;
      }
    }
  }
  const min = tracos.reduce((a, t) => a + (t.quadros.length ? (t.quadros.at(-1)[2] - t.quadros[0][2]) / 60000 : 0), 0);
  console.log(
    `${nome.padEnd(24)} travadas ${String(travadas).padStart(4)} (${(travadas / min).toFixed(1)}/min) · pulos ${String(pulos).padStart(5)} (${((100 * pulos) / quadros).toFixed(1)}%) · espera p50 ${Math.round(pct(esperas, 0.5))} p95 ${Math.round(pct(esperas, 0.95))} ms`,
  );
}

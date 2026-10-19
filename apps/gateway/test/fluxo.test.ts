// Controle de atraso do vídeo por painel, com relógio e rede simulados.
// Rodar: node --experimental-transform-types --test test/fluxo.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { Fluxo } from "../src/fluxo.ts";

const KB = 1000;
const jpeg = (f: Fluxo, t: number, bytes = 20 * KB) => f.passa(1, false, false, bytes, false, t);
const video = (f: Fluxo, ch: number, chave: boolean, t: number) => f.passa(ch, true, chave, chave ? 30 * KB : 1 * KB, false, t);

/**
 * Enlace de mentira: `kbps` de banda, `ms` de atraso por sentido, painel que confirma a cada
 * 100 ms. A fonte manda `fps` quadros/s de `bytes`. Devolve o atraso de cada entrega.
 */
function roda(f: Fluxo, o: { fps: number; bytes: number; kbps: number; ms: number; seg: number; h264?: boolean }) {
  let livreEm = 0;
  const entregas: { em: number; n: number; enviado: number }[] = [];
  const acks: { em: number; n: number }[] = [];
  const atrasos: number[] = [];
  let descartadosAte5s = 0;
  let env = 0;
  let recebidos = 0;
  let ultAck = -1e9;
  const passo = Math.round(1000 / o.fps);
  for (let t = 0; t < o.seg * 1000; t++) {
    while (acks.length && acks[0]!.em <= t) f.recebeu(acks.shift()!.n, t);
    while (entregas.length && entregas[0]!.em <= t) {
      const e = entregas.shift()!;
      recebidos = e.n;
      if (t > 5000) atrasos.push(t - e.enviado);
    }
    // como o painel: as 16 primeiras confirmações saem na hora, depois uma a cada 100 ms
    if (recebidos > (acks.at(-1)?.n ?? 0) && (recebidos <= 16 || t - ultAck >= 100)) {
      ultAck = t;
      acks.push({ em: t + o.ms, n: recebidos });
    }
    if (t === 5000) descartadosAte5s = f.descartados;
    if (t % passo !== 0) continue;
    const chave = o.h264 === true && t % 2000 < passo;
    const bytes = chave ? o.bytes * 12 : o.bytes;
    if (f.passa(1, o.h264 === true, chave, bytes, false, t)) {
      env++;
      livreEm = Math.max(livreEm, t) + ((bytes * 8) / o.kbps) * 1000 / 1000;
      entregas.push({ em: livreEm + o.ms, n: env, enviado: t });
    }
  }
  atrasos.sort((a, b) => a - b);
  return { enviados: env, descartadosDepois: f.descartados - descartadosAte5s, mediana: atrasos[atrasos.length >> 1] ?? 0, p95: atrasos[Math.floor(atrasos.length * 0.95)] ?? 0 };
}

test("painel antigo (não confirma) nunca é segurado", () => {
  const f = new Fluxo();
  f.assiste([1], false);
  for (let t = 0; t < 10_000; t += 80) assert.equal(jpeg(f, t), true);
  assert.equal(f.descartados, 0);
});

test("rede boa: nada é descartado (4 e 8 câmeras em JPEG, rede local)", () => {
  for (const fps of [48, 96]) {
    const f = new Fluxo();
    f.assiste([1], false);
    const r = roda(f, { fps, bytes: 20 * KB, kbps: 1_000_000, ms: 1, seg: 20 });
    assert.ok(f.descartados <= 6, `${fps} quadros/s: no máximo um punhado no 1º segundo da conexão (foram ${f.descartados})`);
    assert.equal(r.descartadosDepois, 0, `${fps} quadros/s: nenhum descartado depois do começo`);
    assert.ok(r.mediana <= 5);
  }
});

test("rede lenta: o atraso fica preso e a taxa de quadros se ajusta (JPEG, 4 câmeras)", () => {
  // fonte de 7,7 Mbps; o que a rede não leva é descartado, não enfileirado
  for (const [kbps, ms, teto] of [
    [8000, 40, 800],
    [3000, 70, 1300],
    [1000, 120, 2200],
  ] as const) {
    const f = new Fluxo();
    f.assiste([1], false);
    const r = roda(f, { fps: 48, bytes: 20 * KB, kbps, ms, seg: 40 });
    assert.ok(r.p95 <= teto, `${kbps} kbps: 95% dos quadros com atraso ≤ ${teto} ms (foi ${r.p95}, mediana ${r.mediana})`);
    const usado = (r.enviados * 20 * KB * 8) / 40 / 1000;
    console.log(`  JPEG 4 câmeras em ${kbps} kbps: atraso mediano ${r.mediana} ms, p95 ${r.p95} ms, banda usada ${Math.round(usado)} kbps`);
    assert.ok(usado >= kbps * 0.7, `${kbps} kbps: usa a banda que existe (${Math.round(usado)} kbps)`);
  }
});

test("H.264 de uma câmera cabe até em 1 Mbps sem descartar", () => {
  const f = new Fluxo();
  f.assiste([1], true);
  const r = roda(f, { fps: 15, bytes: 1 * KB, kbps: 1000, ms: 120, seg: 30, h264: true }); // ~230 kbps
  assert.equal(f.descartados, 0);
  assert.ok(r.p95 <= 600, `atraso p95 ${r.p95} ms`);
});

test("H.264: começa em quadro-chave e, se um pacote não couber, só volta no próximo quadro-chave", () => {
  const f = new Fluxo();
  f.assiste([1, 2], true);
  assert.equal(video(f, 1, false, 0), false, "sem quadro-chave ainda: não manda");
  assert.equal(video(f, 1, true, 10), true);
  assert.equal(video(f, 1, false, 80), true);
  assert.equal(video(f, 2, false, 90), false, "a câmera 2 ainda espera o quadro-chave dela");
  assert.equal(video(f, 2, true, 100), true);
  f.recebeu(3, 150);
  f.recebeu(3, 151);
  // o painel para de confirmar: enche e segura
  let t = 200;
  let passou = 0;
  for (; t < 1_900; t += 3) if (f.passa(1, true, false, 20 * KB, false, t)) passou++;
  assert.ok(passou >= 1 && passou <= 20, `enche e segura (${passou} pacotes)`);
  assert.equal(video(f, 1, true, t), false, "quadro-chave com o caminho ainda cheio também não vai");
  f.recebeu(1e9, t + 10);
  assert.equal(video(f, 1, false, t + 20), false, "depois de perder um do meio, quadro comum não serve");
  assert.equal(video(f, 1, true, t + 30), true, "volta no quadro-chave");
  assert.equal(video(f, 1, false, t + 96), true);
});

/**
 * Várias câmeras em H.264 (15 q/s, quadro-chave de 30 KB a cada 2 s, defasadas) por um enlace
 * de `kbps`. Devolve, por câmera, quadros entregues por segundo e o maior intervalo sem imagem.
 */
function rodaCameras(f: Fluxo, o: { cams: number; kbps: number; ms: number; seg: number }) {
  const canais = Array.from({ length: o.cams }, (_, i) => i + 1);
  f.assiste(canais, true, true);
  let livreEm = 0;
  const entregas: { em: number; n: number; enviado: number; ch: number }[] = [];
  const acks: { em: number; n: number }[] = [];
  const atrasos: number[] = [];
  const porCam = new Map<number, { n: number; ultimo: number; buraco: number }>(canais.map((c) => [c, { n: 0, ultimo: 5000, buraco: 0 }]));
  let env = 0;
  let recebidos = 0;
  let ultAck = -1e9;
  for (let t = 0; t < o.seg * 1000; t++) {
    while (acks.length && acks[0]!.em <= t) f.recebeu(acks.shift()!.n, t);
    while (entregas.length && entregas[0]!.em <= t) {
      const e = entregas.shift()!;
      recebidos = e.n;
      if (t > 5000) {
        atrasos.push(t - e.enviado);
        const c = porCam.get(e.ch)!;
        c.n++;
        c.buraco = Math.max(c.buraco, t - c.ultimo);
        c.ultimo = t;
      }
    }
    if (recebidos > (acks.at(-1)?.n ?? 0) && (recebidos <= 16 || t - ultAck >= 100)) {
      ultAck = t;
      acks.push({ em: t + o.ms, n: recebidos });
    }
    for (const ch of canais) {
      const fase = Math.round(((ch - 1) * 2000) / o.cams);
      const rel = t - fase;
      if (rel < 0 || rel % 67 !== 0) continue;
      const chave = (rel / 67) % 30 === 0;
      const bytes = chave ? 30 * KB : 1.3 * KB;
      if (f.passa(ch, true, chave, bytes, false, t)) {
        env++;
        livreEm = Math.max(livreEm, t) + (bytes * 8) / o.kbps;
        entregas.push({ em: livreEm + o.ms, n: env, enviado: t, ch });
      }
    }
  }
  atrasos.sort((a, b) => a - b);
  const seg = o.seg - 5;
  return {
    qps: canais.map((c) => +(porCam.get(c)!.n / seg).toFixed(1)),
    piorBuraco: Math.max(...canais.map((c) => Math.max(porCam.get(c)!.buraco, o.seg * 1000 - porCam.get(c)!.ultimo))),
    mediana: atrasos[atrasos.length >> 1] ?? 0,
    p95: atrasos[Math.floor(atrasos.length * 0.95)] ?? 0,
  };
}

test("H.264, rede que leva todas: 8 câmeras em 3 Mbps correm por inteiro", () => {
  const r = rodaCameras(new Fluxo(), { cams: 8, kbps: 3000, ms: 70, seg: 40 });
  console.log(`  8 câmeras em 3 Mbps: ${r.qps.join(" ")} q/s; atraso ${r.mediana}/${r.p95} ms; maior intervalo sem imagem ${r.piorBuraco} ms`);
  assert.ok(Math.min(...r.qps) >= 14, `todas em vídeo corrido (${r.qps})`);
  assert.ok(r.p95 <= 600);
});

test("H.264, rede fraca: em 1 Mbps nenhuma câmera fica sem imagem (4 e 8 câmeras)", () => {
  for (const cams of [4, 8]) {
    const r = rodaCameras(new Fluxo(), { cams, kbps: 1000, ms: 120, seg: 90 });
    console.log(`  ${cams} câmeras em 1 Mbps: ${r.qps.join(" ")} q/s; atraso ${r.mediana}/${r.p95} ms; maior intervalo sem imagem ${r.piorBuraco} ms`);
    assert.ok(Math.min(...r.qps) >= 1, `${cams} câmeras: todas se atualizam (${r.qps})`);
    assert.ok(Math.min(...r.qps) >= Math.max(...r.qps) * 0.6, `${cams} câmeras: nenhuma fica para trás (${r.qps})`);
    assert.ok(r.piorBuraco <= 9000, `${cams} câmeras: maior intervalo sem imagem ${r.piorBuraco} ms`);
    assert.ok(r.p95 <= 3500, `${cams} câmeras: atraso p95 ${r.p95} ms`);
  }
});

test("parada da rádio não encolhe a janela; fila de verdade encolhe", () => {
  // Os dois casos passam do ALVO_H264_MS. O que os separa é se as confirmações PARARAM de chegar:
  // na fila o painel continua recebendo e confirmando de 100 em 100 ms, e o atraso vai crescendo;
  // na parada da rádio nada chega por meio segundo e aí tudo volta atrasado de uma vez.
  const aquece = (f: Fluxo) => {
    let n = 0;
    let t = 0;
    for (; t < 3_000; t += 100) {
      if (f.passa(1, true, n === 0, 2 * KB, false, t)) n++;
      f.recebeu(n, t + 40);
    }
    return { n, t };
  };

  // Fila de verdade: o atraso cresce de 100 ms a 1,4 s, com confirmação a cada 100 ms o tempo todo.
  const comFila = new Fluxo();
  comFila.assiste([1], true);
  {
    let { n, t } = aquece(comFila);
    const antes = comFila.janela;
    const enviados: { k: number; em: number }[] = [];
    const inicio = t;
    for (let fim = t + 4_000; t < fim; t += 20) {
      if (comFila.passa(1, true, false, 2 * KB, false, t)) enviados.push({ k: ++n, em: t });
      if (t % 100 === 0) {
        const atraso = 100 + ((t - inicio) / 4_000) * 1_300; // a fila vai engrossando
        const pronto = enviados.filter((e) => e.em <= t - atraso).pop();
        if (pronto) comFila.recebeu(pronto.k, t);
      }
    }
    console.log(`  fila de verdade: janela ${Math.round(antes)} -> ${Math.round(comFila.janela)}`);
    assert.ok(comFila.janela < antes * 0.9, `fila: a janela tem de encolher (${Math.round(comFila.janela)} de ${Math.round(antes)})`);
  }

  // Parada da rádio: 12 quadros em voo, meio segundo de silêncio, e todas as confirmações juntas.
  const comParada = new Fluxo();
  comParada.assiste([1], true);
  {
    let { n, t } = aquece(comParada);
    const antes = comParada.janela;
    const emVoo: number[] = [];
    for (let k = 0; k < 12; k++, t += 20) {
      if (comParada.passa(1, true, false, 2 * KB, false, t)) emVoo.push(++n);
    }
    t += 500; // a rádio parou
    for (const k of emVoo) comParada.recebeu(k, t + 1_200);
    console.log(`  parada da rádio: janela ${Math.round(antes)} -> ${Math.round(comParada.janela)}`);
    assert.equal(comParada.janela, antes, "parada da rádio: a janela fica onde estava");
  }
});

test("quadro-chave avulso (para quem entra) conta como vídeo em voo e não libera os pacotes comuns", () => {
  const f = new Fluxo();
  assert.deepEqual(f.assiste([1, 2], true, true), [1, 2], "as duas acabaram de entrar");
  assert.equal(f.avulso(30 * KB, false, 0), true);
  assert.equal(video(f, 1, false, 10), false, "depois do avulso, ainda espera o quadro-chave ao vivo");
  assert.equal(video(f, 1, true, 20), true);
  assert.equal(video(f, 1, false, 90), true);
  assert.deepEqual(f.assiste([1, 2, 3], true, true), [3], "só a 3 entrou agora");
  assert.equal(f.avulso(30 * KB, true, 100), false, "fila do Node cheia: não manda");
});

test("H.264: trocar as câmeras assistidas não interrompe as que já estavam passando", () => {
  const f = new Fluxo();
  f.assiste([1, 2], true);
  assert.equal(video(f, 1, true, 0), true);
  assert.equal(video(f, 2, true, 5), true);
  f.recebeu(2, 20);
  f.assiste([1, 2, 3], true); // abriu mais uma
  assert.equal(video(f, 1, false, 70), true, "a câmera 1 continua do ponto em que estava");
  assert.equal(video(f, 3, false, 75), false, "a 3 espera o quadro-chave dela");
  assert.equal(video(f, 3, true, 80), true);
  f.assiste([2], true); // ficou só a 2
  assert.equal(video(f, 2, false, 140), true);
  f.assiste([1, 2], true); // a 1 voltou: começa de novo em quadro-chave
  assert.equal(video(f, 1, false, 200), false);
  assert.equal(video(f, 1, true, 210), true);
});

test("começo da conexão em rede lenta não dispara a janela (8 quadros-chave juntos em 1 Mbps)", () => {
  const f = new Fluxo();
  f.assiste([1, 2, 3, 4, 5, 6, 7, 8], true);
  // H.264 de 8 câmeras (~2 Mbps) num enlace de 1 Mbps: não cabe; o atraso tem de ficar preso
  const r = roda(f, { fps: 120, bytes: 1.7 * KB, kbps: 1000, ms: 120, seg: 40, h264: true });
  assert.ok(r.p95 <= 3000, `atraso p95 ${r.p95} ms (mediana ${r.mediana})`);
  assert.ok(f.janela < 600_000, `janela ${Math.round(f.janela)} bytes`);
});

test("painel que diz que confirma é limitado desde o 1º quadro (antes da 1ª confirmação)", () => {
  const f = new Fluxo();
  f.assiste([1], false, true);
  let passaram = 0;
  for (let t = 0; t < 1_500; t += 10) if (jpeg(f, t)) passaram++; // 2 MB/s e nenhuma confirmação
  assert.ok(passaram <= 8, `só a janela do começo entra no caminho (${passaram} quadros)`);
});

test("painel que parou de confirmar recebe uma sonda a cada 2 s e volta inteiro quando confirma", () => {
  const f = new Fluxo();
  f.assiste([1], false);
  let t = 0;
  let n = 0;
  for (; t < 1_000; t += 80) {
    jpeg(f, t);
    f.recebeu(++n, t + 40);
  }
  let passaram = 0;
  const inicio = t;
  for (; t < inicio + 10_000; t += 80) if (jpeg(f, t)) passaram++;
  assert.ok(passaram >= 4 && passaram <= 14, `enche, depois só sondas (~1 a cada 2 s): ${passaram}`);
  f.recebeu(1e9, t);
  let depois = 0;
  for (const fim = t + 800; t < fim; t += 80) {
    if (jpeg(f, t)) depois++;
    f.recebeu(1e9, t + 30);
  }
  assert.equal(depois, 10);
});

test("fila do Node cheia descarta, com ou sem confirmação", () => {
  const f = new Fluxo();
  f.assiste([1], false);
  assert.equal(f.passa(1, false, false, 20 * KB, true, 0), false);
  assert.equal(f.passa(1, false, false, 20 * KB, false, 10), true);
});

test("confirmação maluca não quebra nada", () => {
  const f = new Fluxo();
  f.assiste([1], false);
  f.recebeu(Number.NaN, 0);
  f.recebeu(-5, 0);
  f.recebeu(1e12, 0); // mais do que foi mandado
  assert.equal(jpeg(f, 10), true);
  f.recebeu(0.5, 20);
  assert.equal(f.cheio(20 * KB, 30), false);
});

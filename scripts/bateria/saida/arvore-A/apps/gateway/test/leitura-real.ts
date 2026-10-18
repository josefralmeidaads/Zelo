// Custo de uma leitura da vigia na central DE VERDADE: só lê (comando 0x5A), nunca arma nem
// desarma. Não imprime MAC nem senha. Não entra no `pnpm test` (precisa de internet e do .env).
// Uso: node --experimental-transform-types --no-warnings test/leitura-real.ts [n=10] [pausa ms=2000]
import { config } from "../src/config.ts";
import { Alarme } from "../src/alarme.ts";

const n = Number(process.argv[2] ?? 10);
const pausa = Number(process.argv[3] ?? 2000);
if (!config.alarme.mac || !config.alarme.senha) throw new Error("sem ALARME_MAC/ALARME_SENHA no .env");
const alarme = new Alarme(config.alarme.mac.trim(), config.alarme.senha.trim(), () => {}, (m) => console.log(m.replace(/\d{4,}/g, "****")));
const ms: number[] = [];
const res: Record<string, number> = {};
const cpu0 = process.cpuUsage();
for (let i = 0; i < n; i++) {
  const t = performance.now();
  const r = await alarme.espiar();
  ms.push(performance.now() - t);
  res[r] = (res[r] ?? 0) + 1;
  if (i < n - 1) await new Promise((ok) => setTimeout(ok, pausa));
}
const cpu = process.cpuUsage(cpu0);
ms.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    leituras: n,
    resultados: res,
    situacao: alarme.estado.situacao,
    ms_mediana: Math.round(ms[n >> 1] ?? 0),
    ms_min: Math.round(ms[0] ?? 0),
    ms_max: Math.round(ms[n - 1] ?? 0),
    cpu_ms_por_leitura: +((cpu.user + cpu.system) / 1000 / n).toFixed(2),
  }),
);

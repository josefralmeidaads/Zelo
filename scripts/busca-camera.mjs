// Procurar pelo terminal a câmera que mudou de endereço — o mesmo que o botão de Ajustes faz.
//
// Existe porque nem sempre dá para abrir o painel (acesso remoto por SSH, máquina do cliente
// sem ninguém na frente). Fala com o gateway que já está no ar pelo WebSocket, como um painel
// qualquer: não sobe processo nenhum, não abre vídeo e não mexe na produção.
//
//   node scripts/busca-camera.mjs              lista as câmeras com busca e onde cada uma está
//   node scripts/busca-camera.mjs 6            procura só a câmera 6
//   node scripts/busca-camera.mjs todas        procura todas de uma vez
//   node scripts/busca-camera.mjs auto on|off  liga/desliga a procura sozinha (fica guardada)
const porta = Number(process.env.ZELO_PORT || 4800);
const base = `127.0.0.1:${porta}`;
const arg = (process.argv[2] ?? "").toLowerCase();
const PRAZO_MS = 120_000; // uma varredura de /24 leva ~15 s por câmera; aqui é só o teto

const TEXTO = {
  procurando: "procurando na rede dela…",
  achou: "achei",
  igual: "responde no endereço de sempre",
  varias: "mais de uma câmera igual: não troquei o endereço",
  nao_achou: "não achei; confira se ela e a rede dela estão ligadas",
  erro: "a busca falhou",
};

function sai(codigo, texto) {
  if (texto) console.log(texto);
  process.exit(codigo);
}

async function saude() {
  const r = await fetch(`http://${base}/saude`).catch(() => null);
  if (!r?.ok) sai(1, `Zelo não respondeu em ${base}. Ligue pelo atalho ZELO SECURY (INICIAR-REINICIAR).`);
  return r.json();
}

/** Abre o WebSocket e devolve o `hello` junto com ele (é o hello que diz quem tem busca). */
function conecta() {
  return new Promise((ok, erro) => {
    const ws = new WebSocket(`ws://${base}/ws`);
    const prazo = setTimeout(() => erro(new Error("o gateway não mandou o hello")), 10_000);
    ws.onerror = () => erro(new Error(`não deu para falar com o Zelo em ${base}`));
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      const msg = JSON.parse(ev.data);
      if (msg.type === "hello") {
        clearTimeout(prazo);
        ok({ ws, hello: msg });
      }
    };
  });
}

const { ws, hello } = await conecta().catch((e) => sai(1, e.message));
const comBusca = hello.busca ?? [];
const nome = (ch) => hello.nomes?.[ch] ?? `Canal ${ch}`;

if (!comBusca.length) {
  sai(0, "Nenhuma câmera tem faixa de busca. Ponha ZELO_BUSCA_<n>=\"192.168.1.0/24\" no .env (e, se quiser desempate, ZELO_MAC_<n>).");
}

// ── sem argumento: só mostra o que está valendo ─────────────────────────────────────────
if (!arg) {
  const s = await saude();
  console.log(`Procurar sozinho: ${hello.buscaAuto === false ? "DESLIGADO" : "ligado"}`);
  for (const ch of comBusca) {
    const onde = s.rede?.cameras?.[ch] ?? "endereço do .env";
    const fase = s.cameras?.[`${ch}/deteccao`]?.fase ?? s.cameras?.[`${ch}/video`]?.fase ?? "parado";
    console.log(`  ${ch} ${nome(ch).padEnd(18)} ${onde.padEnd(26)} ${fase}   procura em ${hello.buscaFaixa?.[ch] ?? "?"}`);
  }
  sai(0, "\nProcurar: node scripts/busca-camera.mjs <n|todas>");
}

// ── auto on|off ─────────────────────────────────────────────────────────────────────────
if (arg === "auto") {
  const v = (process.argv[3] ?? "").toLowerCase();
  if (!["on", "off", "liga", "desliga", "1", "0"].includes(v)) sai(1, "Use: auto on | auto off");
  const ligado = ["on", "liga", "1"].includes(v);
  ws.send(JSON.stringify({ type: "buscaAuto", ligado }));
  setTimeout(() => sai(0, `Procurar sozinho: ${ligado ? "ligado" : "desligado"}.`), 500);
} else {
  // ── procurar uma ou todas ─────────────────────────────────────────────────────────────
  const todas = arg === "todas" || arg === "all";
  const canal = todas ? 0 : Number(arg);
  if (!todas && !comBusca.includes(canal)) {
    sai(1, `A câmera ${arg} não tem busca. Têm: ${comBusca.join(", ")}.`);
  }
  const esperando = new Set(todas ? comBusca : [canal]);
  console.log(`Procurando ${todas ? "todas" : nome(canal)}… (até ${PRAZO_MS / 1000}s)`);

  ws.onmessage = (ev) => {
    if (typeof ev.data !== "string") return;
    const msg = JSON.parse(ev.data);
    if (msg.type !== "busca" || !esperando.has(msg.channel)) return;
    const onde = msg.endereco ? ` ${msg.endereco}` : "";
    console.log(`  ${nome(msg.channel)}: ${TEXTO[msg.estado] ?? msg.estado}${onde}${msg.detalhe ? ` (${msg.detalhe})` : ""}`);
    if (msg.estado !== "procurando") {
      esperando.delete(msg.channel);
      if (!esperando.size) sai(0);
    }
  };
  ws.send(JSON.stringify({ type: "buscarCamera", channel: canal }));
  setTimeout(() => sai(1, "A busca não terminou no prazo. Veja logs/servico.log."), PRAZO_MS);
}

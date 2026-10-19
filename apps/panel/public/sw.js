// Service worker mínimo do PWA: só o "casco" do painel. Nunca toca no WebSocket nem
// em vídeo/fotos (vêm pelo /ws). Objetivo: abrir rápido no celular e ser instalável.
//  - /assets/* (nome com hash, nunca muda): cache primeiro, depois rede.
//  - página e manifest: rede primeiro (versão nova sempre), cache só se offline.
const CACHE = "zelo-v5";
const CASCO = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCO)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname === "/ws") return;

  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate" || CASCO.includes(url.pathname)) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(req.mode === "navigate" ? "/" : req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req.mode === "navigate" ? "/" : req)),
    );
  }
});

// ── Avisos (Web Push) ────────────────────────────────────────────────────────
// Painel visível só cala o som do sistema se CONFIRMAR que toca a sirene ele mesmo (áudio liberado
// por um toque e ligado). Pergunta com prazo: página suspensa (iPhone com o app em segundo plano,
// mesmo "visible" para o service worker) ou áudio travado = push com o som do aparelho (16/10:
// no celular o push saía mudo e a página não tocava — nenhum som).
const PERGUNTA_MS = 250;
function tocaAi(janela) {
  return new Promise((ok) => {
    const canal = new MessageChannel();
    const fim = (sim) => {
      clearTimeout(t);
      canal.port1.close(); // porta aberta segura o service worker acordado
      ok(sim);
    };
    const t = setTimeout(() => fim(false), PERGUNTA_MS);
    canal.port1.onmessage = (ev) => fim(ev.data === true);
    try {
      janela.postMessage({ type: "somPronto?" }, [canal.port2]);
    } catch {
      fim(false);
    }
  });
}
async function algumaToca(janelas) {
  const visiveis = janelas.filter((j) => j.visibilityState === "visible");
  if (!visiveis.length) return false;
  return (await Promise.all(visiveis.map(tocaAi))).some(Boolean);
}

// O gateway manda {titulo, corpo, tag, imagem, url, silencioso}. Mesma tag = mesma visita:
// a saída troca a notificação em silêncio ("ficou 3 min") em vez de criar outra.
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    /* payload inválido: mostra o genérico */
  }
  // Alerta de zona: a web não deixa escolher o som da notificação (é o do aparelho), mas o
  // Android aceita vibração: longa e repetida na invasão, "dim-dom" na campainha. A invasão
  // fica na tela até alguém tocar.
  const vibra = d.alerta === "invasao" ? [600, 200, 600, 200, 600, 200, 600] : d.alerta === "campainha" ? [200, 120, 400] : undefined;
  const partes = String(d.tag || "").split("-");
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (janelas) => {
      // Painel aberto, visível e com o áudio pronto neste aparelho: quem toca é ele (sirene ou
      // campainha). O alerta de zona chega sem som do sistema, que no iPhone interrompia o áudio
      // da página e só o "plim" padrão era ouvido (15/10). Senão, som normal do aparelho.
      const toca = d.alerta && !d.silencioso ? await algumaToca(janelas) : false;
      const silencioso = Boolean(d.silencioso) || (Boolean(d.alerta) && toca);
      const mostra = self.registration.showNotification(d.titulo || "Zelo", {
        body: d.corpo || "",
        tag: d.tag,
        renotify: Boolean(d.tag) && !silencioso,
        silent: silencioso,
        requireInteraction: d.alerta === "invasao",
        vibrate: toca ? undefined : vibra,
        image: d.imagem, // Android mostra; iPhone ignora (a foto abre ao tocar)
        icon: "/icons/icon-192.png",
        data: { url: d.url || "/" },
      });
      // Alerta de zona: avisa também o painel aberto neste aparelho, para a sirene ou a campainha
      // tocarem mesmo se o WebSocket dele estiver reconectando (celular que acabou de acordar). O
      // painel ignora o que já recebeu pelo WebSocket.
      if (d.alerta && partes.length === 3) {
        const msg = {
          type: "alerta",
          channel: Number(partes[0]),
          zona: d.alerta,
          visita: d.tag,
          ts: Number(partes[2]),
          foto: d.imagem || null,
          ...(d.teste ? { teste: true } : {}),
        };
        for (const j of janelas) j.postMessage(msg);
      }
      return mostra;
    }),
  );
});

// Tocar no aviso abre (ou foca) o painel direto na câmera ao vivo, com a foto do evento.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      // Painel já aberto: só o traz para a frente e manda abrir a câmera/foto do aviso (16/10). Até
      // aqui fazia navigate(url), que RECARREGAVA o painel: o áudio destravado (iPhone), a conexão e o
      // vídeo começavam do zero, e o 1º som depois de tocar no push não saía.
      for (const j of janelas) {
        if (new URL(j.url).origin === self.location.origin && "focus" in j) {
          j.postMessage({ type: "abrir", url });
          return j.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

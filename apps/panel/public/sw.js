// Service worker mínimo do PWA: só o "casco" do painel. Nunca toca no WebSocket nem
// em vídeo/fotos (vêm pelo /ws). Objetivo: abrir rápido no celular e ser instalável.
//  - /assets/* (nome com hash, nunca muda): cache primeiro, depois rede.
//  - página e manifest: rede primeiro (versão nova sempre), cache só se offline.
const CACHE = "zelo-v3";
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
// O gateway manda {titulo, corpo, tag, imagem, url, silencioso}. Mesma tag = mesma visita:
// a saída troca a notificação em silêncio ("ficou 3 min") em vez de criar outra.
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    /* payload inválido: mostra o genérico */
  }
  const silencioso = Boolean(d.silencioso);
  // Alerta de zona: a web não deixa escolher o som da notificação (é o do aparelho), mas o
  // Android aceita vibração: longa e repetida na invasão, "dim-dom" na campainha. A invasão
  // fica na tela até alguém tocar.
  const vibra = d.alerta === "invasao" ? [600, 200, 600, 200, 600, 200, 600] : d.alerta === "campainha" ? [200, 120, 400] : undefined;
  e.waitUntil(
    self.registration.showNotification(d.titulo || "Zelo", {
      body: d.corpo || "",
      tag: d.tag,
      renotify: Boolean(d.tag) && !silencioso,
      silent: silencioso,
      requireInteraction: d.alerta === "invasao",
      vibrate: vibra,
      image: d.imagem, // Android mostra; iPhone ignora (a foto abre ao tocar)
      icon: "/icons/icon-192.png",
      data: { url: d.url || "/" },
    }),
  );
});

// Tocar no aviso abre (ou foca) o painel direto na câmera ao vivo, com a foto do evento.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const j of janelas) {
        if (new URL(j.url).origin === self.location.origin && "focus" in j) {
          return j.navigate(url).then((x) => (x || j).focus());
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

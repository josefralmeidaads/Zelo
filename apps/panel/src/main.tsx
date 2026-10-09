import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker só no celular (HTTPS do `tailscale serve`): instalável e abre rápido.
// No PC (localhost) não traz ganho, então nem registra.
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
if ("serviceWorker" in navigator && window.isSecureContext && !local) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* sem SW o painel funciona igual, só não fica em cache */
    });
  });
}

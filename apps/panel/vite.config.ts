import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Gera .br de cada texto no build (qualidade máxima, uma vez só): o gateway serve o
// .br pronto, sem comprimir por requisição. JS 281 → 77 KB na 1ª carga do celular.
function brotli(): Plugin {
  return {
    name: "zelo-brotli",
    apply: "build",
    closeBundle() {
      const dist = resolve(__dirname, "dist");
      for (const nome of readdirSync(dist, { recursive: true }) as string[]) {
        if (!/\.(js|css|html|svg|webmanifest|json)$/.test(nome)) continue;
        const arq = join(dist, nome);
        const br = brotliCompressSync(readFileSync(arq), {
          params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
        });
        writeFileSync(`${arq}.br`, br);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brotli()],
  resolve: {
    alias: { "@": resolve(__dirname, "src") },
  },
  server: {
    port: 5173,
    // em dev, o WebSocket e o fallback vão para o gateway
    proxy: {
      "/ws": { target: "ws://localhost:4800", ws: true },
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});

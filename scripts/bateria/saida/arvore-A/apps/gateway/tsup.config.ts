import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  clean: true,
  // @zelo/protocol aponta para o .ts (sem build próprio): embute no bundle para o
  // gateway poder usar valores dele (ex.: MAX_DETECCOES), não só tipos.
  noExternal: ["@zelo/protocol"],
});

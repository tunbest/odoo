import { defineConfig } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  base: "/frigo_management/static/lib/frigo_react/",
  build: {
    outDir: resolve(here, "../static/lib/frigo_react"),
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    minify: "esbuild",
    lib: {
      entry: resolve(here, "src/main.jsx"),
      name: "FrigoReact",
      formats: ["iife"],
      fileName: () => "frigo_react.js"
    },
    rollupOptions: {
      output: { assetFileNames: "frigo_react.[ext]" }
    }
  }
});

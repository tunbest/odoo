import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: __dirname,
  base: "/frigo_management/static/lib/frigo_react/",
  plugins: [],
  build: {
    outDir: resolve(__dirname, "../static/lib/frigo_react"),
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    minify: "esbuild",
    lib: {
      entry: resolve(__dirname, "src/main.jsx"),
      name: "FrigoReact",
      formats: ["iife"],
      fileName: () => "frigo_react.js"
    },
    rollupOptions: {
      output: {
        assetFileNames: "frigo_react.[ext]"
      }
    }
  }
});

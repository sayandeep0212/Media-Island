import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname, "src/mobile"),
  base: "./",
  build: {
    outDir: path.resolve(__dirname, "mobile"),
    emptyOutDir: false,
    assetsDir: "assets",
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "src/shared"),
    },
  },
});

import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// Tauri sets this when it runs the dev server for a phone or emulator.
const mobileHost = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  // Keep Rust compiler errors visible instead of clearing the terminal.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: mobileHost || false,
    // The Rust side has its own watcher.
    watch: { ignored: (path) => path.includes("src-tauri") },
  },
  test: {
    environment: "node",
    // Test files sit next to the code they cover, anywhere under src.
    dir: "src",
  },
});

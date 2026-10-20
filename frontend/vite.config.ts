import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        // Preserve the browser Host (localhost:5173) for origin checks.
        // Rewriting it to 127.0.0.1:8000 makes legitimate forms fail with 403.
        changeOrigin: false
      }
    }
  }
});

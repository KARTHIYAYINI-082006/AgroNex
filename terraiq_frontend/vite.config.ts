import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  // A production build without the API URL would silently call http://localhost:8000 from users' browsers.
  if (command === "build" && process.env.VERCEL && !env.VITE_API_URL) {
    throw new Error("VITE_API_URL is not set. In Vercel: Project → Settings → Environment Variables → VITE_API_URL=https://<your-api>");
  }
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve(__dirname, "src") } },
    server: { port: 5173 },
    build: {
      rollupOptions: {
        output: {
          // Split big vendor libraries so the first load is smaller and they cache across deploys.
          manualChunks: {
            react: ["react", "react-dom"],
            router: ["@tanstack/react-router", "@tanstack/react-query"],
            motion: ["framer-motion"],
            i18n: ["i18next", "react-i18next"],
          },
        },
      },
    },
  };
});

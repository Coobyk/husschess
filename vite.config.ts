import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    plugins: [react()],
    server: {
        host: "127.0.0.1",
        port: 5173,
        proxy: {
            "/engine-api": {
                target: "https://anal.coobyk.com",
                changeOrigin: true
            },
            "/api": {
                target: "https://anal.coobyk.com",
                changeOrigin: true
            }
        }
    },
    preview: {
        host: "127.0.0.1",
        port: 4173
    },
    build: {
        target: "es2022",
        chunkSizeWarningLimit: 1500
    }
});

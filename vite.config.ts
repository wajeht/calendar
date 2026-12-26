// @ts-nocheck
import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import { config } from "./src/config.js";
import tailwindcss from "@tailwindcss/vite";

const isDev = process.env.NODE_ENV === "development";

export default defineConfig({
    plugins: [
        vue({
            template: {
                compilerOptions: {
                    isCustomElement: (tag) => tag === "cap-widget",
                },
            },
        }),
        tailwindcss(),
        !isDev && {
            name: "umami-analytics",
            apply: "build",
            transformIndexHtml: () => [
                {
                    tag: "script",
                    injectTo: "head",
                    attrs: {
                        defer: true,
                        src: "https://umami.jaw.dev/script.js",
                        "data-website-id": "911ab20f-6c29-4f6d-a5da-761cf3d36bd6",
                    },
                },
            ],
        },
    ],
    resolve: {
        alias: {
            "@": fileURLToPath(new URL("./src/vue", import.meta.url)),
        },
    },
    root: "./src/vue",
    publicDir: "./public",
    server: {
        port: config.app.vuePort,
        host: true,
        strictPort: true, // fail if 3000 is taken
        allowedHosts: ["localhost"],
        proxy: {
            "^/api/(?!.*\\.js$).*": {
                target: `http://localhost:${config.app.port}`,
                changeOrigin: true,
                rewrite: (path) => path.replace(/^\/api/, "/api"),
            },
            "/healthz": {
                target: `http://localhost:${config.app.port}`,
                changeOrigin: true,
                rewrite: (path) => path,
            },
            "/favicon.ico": {
                target: `http://localhost:${config.app.port}`,
                changeOrigin: true,
                rewrite: (path) => path,
            },
        },
    },
    build: {
        outDir: "../../public",
        reportCompressedSize: true,
        chunkSizeWarningLimit: 500,
        emptyOutDir: false,
        rollupOptions: {
            output: {
                entryFileNames: isDev ? `assets/[name].js` : `assets/[name]-[hash].js`,
                chunkFileNames: isDev ? `assets/[name].js` : `assets/[name]-[hash].js`,
                assetFileNames: isDev ? `assets/[name].[ext]` : `assets/[name]-[hash].[ext]`,
                manualChunks(id) {
                    if (id.includes("node_modules/vue/")) return "vendor";
                    if (id.includes("node_modules/@fullcalendar/")) return "fullcalendar";
                },
            },
        },
    },
    test: {
        root: ".",
        env: {
            NODE_ENV: "test",
            APP_ENV: "test",
            APP_PORT: "80",
            APP_VUE_PORT: "3000",
            SESSION_SECRET: "your-session-secret-change-in-production",
        },
        testTimeout: 10000,
        hookTimeout: 10000,
        teardownTimeout: 10000,
    },
});

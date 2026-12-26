import fs from "node:fs/promises";
import path from "node:path";

import type { BunPlugin } from "bun";

import { tailwindPlugin } from "./tools/bun/tailwind-plugin.js";
import { createVuePlugin } from "./tools/bun/vue-plugin.js";

const clientDirectory = "dist/client";

/** Only builds count visits, so development does not. */
const analyticsPlugin: BunPlugin = {
    name: "analytics",
    setup(build) {
        build.onLoad({ filter: /\/index\.html$/ }, async ({ path: filename }) => {
            const html = await Bun.file(filename).text();
            const script =
                '<script defer src="https://umami.jaw.dev/script.js" data-website-id="911ab20f-6c29-4f6d-a5da-761cf3d36bd6"></script>';
            return { contents: html.replace("</head>", `${script}</head>`), loader: "html" };
        });
    },
};

await fs.rm("dist", { recursive: true, force: true });
await fs.cp("public", clientDirectory, { recursive: true });

const client = await Bun.build({
    entrypoints: ["src/vue/index.html"],
    outdir: clientDirectory,
    publicPath: "/",
    splitting: true,
    minify: true,
    define: {
        "process.env.NODE_ENV": '"production"',
        __VUE_OPTIONS_API__: "true",
        __VUE_PROD_DEVTOOLS__: "false",
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
    naming: {
        entry: "[name].[ext]",
        chunk: "assets/[name]-[hash].[ext]",
        asset: "assets/[name]-[hash].[ext]",
    },
    // Files in public/ keep their names because browsers request them by path.
    external: ["/*.ico", "https://*"],
    plugins: [analyticsPlugin, createVuePlugin({ styles: true }), tailwindPlugin],
});

// Bun writes the styles of lazy components to separate files, but does not load them.
const indexFile = Bun.file(`${clientDirectory}/index.html`);
const index = await indexFile.text();
const missingStyles = client.outputs
    .map((output) => `/${path.relative(path.resolve(clientDirectory), output.path)}`)
    .filter((url) => url.endsWith(".css") && !index.includes(url))
    .map((url) => `<link rel="stylesheet" crossorigin href="${url}">`);
await indexFile.write(index.replace("</head>", `${missingStyles.join("")}</head>`));

await Bun.build({
    entrypoints: ["src/server.ts"],
    minify: true,
    compile: {
        aot: true,
        trim: true,
        autoloadDotenv: true,
        assets: [clientDirectory, "src/db/migrations"],
        outfile: "dist/calendar",
    },
});

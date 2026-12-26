import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

const dataDirectory = path.join(os.tmpdir(), "calendar-browser-tests");
const url = "http://127.0.0.1:4173";

fs.rmSync(dataDirectory, { recursive: true, force: true });
fs.mkdirSync(dataDirectory, { recursive: true });

export default defineConfig({
    testDir: "src/vue",
    testMatch: "**/*.browser.test.ts",
    workers: 1,
    reporter: process.env.CI ? "github" : "list",
    use: {
        ...devices["Desktop Chrome"],
        baseURL: url,
        timezoneId: "UTC",
        // The reverse proxy sends this in production, and the server redirects without it.
        extraHTTPHeaders: { "x-forwarded-proto": "https" },
        trace: "retain-on-failure",
    },
    webServer: {
        command: "bun run start",
        url: `${url}/healthz`,
        timeout: 30_000,
        env: {
            APP_PORT: "4173",
            DATA_DIR: dataDirectory,
            SESSION_SECRET: "browser-test-session-secret",
        },
    },
});

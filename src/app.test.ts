import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createApp, type AppType } from "./app.js";
import { createConfiguration } from "./config.js";
import { createContext, type AppContext } from "./context.js";
import { ConfigurationError } from "./errors.js";
import { testPassword } from "./test/test-server.js";

const script = `console.log(${JSON.stringify("calendar".repeat(500))});`;

describe("app", () => {
    let clientDirectory: string;
    const contexts: AppContext[] = [];

    beforeAll(async () => {
        clientDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "calendar-client-"));
        await Bun.write(path.join(clientDirectory, "index.html"), "<title>Calendar</title>");
        await Bun.write(path.join(clientDirectory, "robots.txt"), "User-agent: *");
        await Bun.write(path.join(clientDirectory, "assets/client-1a2b3c4d.js"), script);
    });

    afterEach(() => {
        for (const { database } of contexts.splice(0)) database.close();
    });

    afterAll(() => fs.rm(clientDirectory, { recursive: true }));

    function setup(environment: NodeJS.ProcessEnv = {}): { app: AppType; context: AppContext } {
        const configuration = createConfiguration({
            APP_ENV: "production",
            SESSION_SECRET: "secret",
            ...environment,
        });
        configuration.database.filename = ":memory:";
        const context = createContext(configuration);
        contexts.push(context);
        return { app: createApp(context, clientDirectory), context };
    }

    const https = { "x-forwarded-proto": "https" };

    describe("client files", () => {
        let app: AppType;
        const get = (url: string, headers: Record<string, string> = {}) =>
            app.request(url, { headers: { ...https, ...headers } });

        beforeEach(() => ({ app } = setup()));

        it("revalidates the index, also for the routes of the client", async () => {
            for (const url of ["/", "/index.html", "/calendar/settings"]) {
                const response = await get(url);
                expect(response.status).toBe(200);
                expect(response.headers.get("content-type")).toStartWith("text/html");
                expect(response.headers.get("cache-control")).toBe("no-cache");
                expect(await response.text()).toBe("<title>Calendar</title>");
            }
        });

        it("caches files with a hash in the name", async () => {
            const response = await get("/assets/client-1a2b3c4d.js");
            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toBe(
                "public, max-age=31536000, immutable",
            );
        });

        it("does not send the index instead of a missing file", async () => {
            const response = await get("/assets/client-old.js");
            expect(response.status).toBe(404);
            expect(response.headers.get("cache-control")).toBeNull();
        });

        it("revalidates other files, and answers when they did not change", async () => {
            const response = await get("/robots.txt");
            expect(response.headers.get("cache-control")).toBe("no-cache");

            const etag = response.headers.get("etag") ?? "";
            const unchanged = await get("/robots.txt", { "if-none-match": etag });
            expect(unchanged.status).toBe(304);
        });

        it("compresses files", async () => {
            const response = await get("/assets/client-1a2b3c4d.js", { "accept-encoding": "gzip" });
            expect(response.headers.get("content-encoding")).toBe("gzip");
            expect(response.headers.get("vary")).toContain("Accept-Encoding");
            const body = Bun.gunzipSync(await response.arrayBuffer());
            expect(new TextDecoder().decode(body)).toBe(script);
        });
    });

    it("sends security headers, also with errors", async () => {
        const { app } = setup();
        for (const url of ["/", "/api/unknown", "/api/settings/cron"]) {
            const { headers } = await app.request(url, { headers: https });
            expect(headers.get("content-security-policy")).toContain("default-src 'self';");
            expect(headers.get("content-security-policy")).toEndWith("upgrade-insecure-requests");
            expect(headers.get("strict-transport-security")).toBe(
                "max-age=31536000; includeSubDomains; preload",
            );
            expect(headers.get("x-frame-options")).toBe("DENY");
            expect(headers.get("x-content-type-options")).toBe("nosniff");
            expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
        }
    });

    it("redirects to HTTPS in production", async () => {
        const { app } = setup();
        const response = await app.request("/calendar?view=week", {
            headers: { host: "calendar.example.com" },
        });
        expect(response.status).toBe(302);
        expect(response.headers.get("location")).toBe(
            "https://calendar.example.com/calendar?view=week",
        );

        expect((await app.request("/healthz")).status).toBe(200);

        const development = setup({ APP_ENV: "development" });
        expect((await development.app.request("/")).status).toBe(200);
    });

    it("limits the number of requests of each address", async () => {
        const { app } = setup({ RATE_LIMIT_MAX: "2" });
        const requestFrom = (address: string) =>
            app.request("/healthz", { headers: https }, { requestIP: () => ({ address }) });
        const responses = [];
        for (let request = 0; request < 3; request++) {
            responses.push(await requestFrom("192.0.2.1"));
        }
        expect((await requestFrom("192.0.2.2")).status).toBe(200);

        expect(responses.map(({ status }) => status)).toEqual([200, 200, 429]);
        expect(responses[0]?.headers.get("ratelimit-remaining")).toBe("1");
        expect(await responses[2]?.json()).toEqual({
            message: "Too many requests, please try again later.",
        });
    });

    it("only sends CORS headers when an origin is configured", async () => {
        const headers = { ...https, origin: "https://other.example.com" };
        const closed = await setup().app.request("/api/calendars", { headers });
        expect(closed.headers.get("access-control-allow-origin")).toBeNull();

        const { app } = setup({ CORS_ORIGIN: "https://other.example.com" });
        const open = await app.request("/api/calendars", { headers });
        expect(open.headers.get("access-control-allow-origin")).toBe("https://other.example.com");
    });

    describe("errors", () => {
        const login = (app: AppType, body: string, headers: Record<string, string> = {}) =>
            app.request("/api/auth", {
                method: "POST",
                headers: { ...https, "content-type": "application/json", ...headers },
                body,
            });

        it("answers unknown API routes with JSON", async () => {
            const response = await setup().app.request("/api/unknown", { headers: https });
            expect(response.status).toBe(404);
            expect(await response.json()).toEqual({
                success: false,
                message: "Route not found",
                errors: null,
                data: null,
            });
        });

        it("rejects bodies that are not a JSON object", async () => {
            const { app } = setup();
            expect((await login(app, "{")).status).toBe(400);

            const list = await login(app, "[]");
            expect(list.status).toBe(400);
            expect(await list.json()).toMatchObject({
                errors: { body: "Request body must be a valid JSON object" },
            });
        });

        it("rejects bodies that are too large", async () => {
            const { app } = setup({ JSON_LIMIT: "100b" });
            const body = JSON.stringify({ password: "a".repeat(200) });
            const response = await login(app, body, { "content-length": String(body.length) });
            expect(response.status).toBe(413);
            expect(await response.json()).toMatchObject({ success: false });
        });

        it("hides the details of internal errors outside development", async () => {
            for (const [environment, message] of [
                ["production", "Database error occurred"],
                ["development", "Failed to fetch calendars for access level"],
            ] as const) {
                const { app, context } = setup({ APP_ENV: environment });
                context.database.sqlite.run("DROP TABLE calendars");
                const response = await app.request("/api/calendars", { headers: https });
                expect(response.status).toBe(500);
                expect(await response.json()).toMatchObject({ success: false, message });
            }
        });

        it("reports a captcha server that does not respond as a configuration error", async () => {
            const { context } = setup({ CAP_SITE_KEY: "site", CAP_SECRET: "secret" });
            context.captcha.verify = () => Promise.reject(new ConfigurationError("unreachable"));
            const app = createApp(context, clientDirectory);
            const response = await login(app, JSON.stringify({ password: "a", capToken: "token" }));
            expect(response.status).toBe(500);
            expect(await response.json()).toMatchObject({ message: "Configuration error" });
        });

        it("locks the login after five failed attempts", async () => {
            const { app, context } = setup();
            await context.settings.set("app_password", await Bun.password.hash(testPassword));

            const first = await login(app, JSON.stringify({ password: "wrong" }));
            expect(first.status).toBe(400);
            expect(first.headers.getSetCookie()).toEqual([
                "failed_attempts=1; Max-Age=3600; Path=/; HttpOnly; Secure; SameSite=Strict",
            ]);

            const cookie = "failed_attempts=4";
            const fifth = await login(app, JSON.stringify({ password: "wrong" }), { cookie });
            const [locked = ""] = fifth.headers.getSetCookie();
            expect(locked).toMatch(/^locked_until=\d+; Max-Age=900;/);

            const correct = await login(app, JSON.stringify({ password: testPassword }), {
                cookie: locked.split(";")[0] ?? "",
            });
            expect(await correct.json()).toMatchObject({
                errors: { password: "Account locked. Try again in 15 minutes" },
            });
        });
    });

    it("reports the health of the database", async () => {
        const { app, context } = setup();
        const healthy = await app.request("/healthz", { headers: https });
        expect(await healthy.json()).toEqual({
            status: "healthy",
            timestamp: expect.any(String),
            uptime: expect.any(Number),
            database: { healthy: true },
        });

        context.database.close();
        const unhealthy = await app.request("/healthz", { headers: https });
        expect(unhealthy.status).toBe(503);
        expect(await unhealthy.json()).toMatchObject({ status: "unhealthy" });
    });
});

import path from "node:path";

import { serveStatic } from "@hono/bun";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { etag } from "hono/etag";
import { HTTPException } from "hono/http-exception";

import { createAuthRouter } from "./auth/auth.routes.js";
import { createCalendarsRouter } from "./calendars/calendars.routes.js";
import type { AppContext } from "./context.js";
import { errorMessage } from "./errors.js";
import { createFeedRouter } from "./feed/feed.routes.js";
import {
    createErrorHandler,
    createRequestLogger,
    createSecurityHeaders,
    redirectToHttps,
} from "./middleware.js";
import { createRateLimit } from "./rate-limit.js";
import { failure } from "./responses.js";
import { createSettingsRouter } from "./settings/settings.routes.js";

function createApiRouter(context: AppContext) {
    return new Hono()
        .route("/auth", createAuthRouter(context))
        .route("/calendars", createCalendarsRouter(context))
        .route("/settings", createSettingsRouter(context))
        .route("/feed", createFeedRouter(context))
        .all("*", (c) => {
            context.logger.warn("route not found");
            return c.json(failure("Route not found"), 404);
        });
}

function createClientRouter(clientDirectory: string) {
    const cacheControl = (value: string) => ({
        root: clientDirectory,
        onFound: (_path: string, c: { header(name: string, value: string): void }) =>
            c.header("Cache-Control", value),
    });

    return (
        new Hono()
            // The names of these files contain a hash of the content.
            .get("/assets/*", serveStatic(cacheControl("public, max-age=31536000, immutable")))
            .get("/assets/*", (c) => c.text("Not found", 404))
            .get("*", etag())
            .get("*", serveStatic(cacheControl("no-cache")))
            // The client has its own routes.
            .get("*", serveStatic({ ...cacheControl("no-cache"), path: "index.html" }))
    );
}

export function createApp(
    context: AppContext,
    clientDirectory = path.join(import.meta.dir, "../dist/client"),
) {
    const { configuration, database, logger } = context;
    const app = new Hono({ strict: false });

    app.use("*", createSecurityHeaders(configuration));
    if (configuration.cors.origin) {
        const { origin, credentials } = configuration.cors;
        app.use("*", cors({ origin, credentials }));
    }
    if (configuration.app.env === "production") {
        app.use("*", createRateLimit(configuration.rateLimit), redirectToHttps);
    }
    app.use("*", createRequestLogger(logger));
    app.use("*", compress(configuration.compression));
    app.use("/api/*", etag());
    app.use(
        "*",
        bodyLimit({
            maxSize: configuration.app.jsonLimit,
            onError: () => {
                throw new HTTPException(413, { message: "Request body is too large" });
            },
        }),
    );

    const routedApp = app
        .get("/healthz", (c) => {
            const timestamp = new Date().toISOString();
            try {
                database.sqlite.query("SELECT 1").get();
            } catch (error) {
                return c.json({ status: "unhealthy", timestamp, error: errorMessage(error) }, 503);
            }
            return c.json({
                status: "healthy",
                timestamp,
                uptime: process.uptime(),
                database: { healthy: true },
            });
        })
        .route("/api", createApiRouter(context))
        .route("/", createClientRouter(clientDirectory));

    routedApp.notFound((c) => c.json(failure("Route not found"), 404));
    routedApp.onError(createErrorHandler(logger, configuration));
    return routedApp;
}

export type AppType = ReturnType<typeof createApp>;

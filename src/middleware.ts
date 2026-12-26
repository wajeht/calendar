import type { ErrorHandler, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";

import type { Configuration } from "./config.js";
import { AppError, ConfigurationError, DatabaseError, ValidationError } from "./errors.js";
import type { Logger } from "./logger.js";
import { failure } from "./responses.js";

export function createSecurityHeaders({ cap }: Configuration): MiddlewareHandler {
    return secureHeaders({
        contentSecurityPolicy: {
            defaultSrc: ["'self'"],
            baseUri: ["'self'"],
            formAction: ["'self'"],
            frameAncestors: ["'self'"],
            scriptSrc: [
                "'self'",
                "'unsafe-inline'",
                "'unsafe-eval'",
                "blob:",
                "cdn.jsdelivr.net",
                "static.cloudflareinsights.com",
                "umami.jaw.dev",
            ],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "cdn.jsdelivr.net"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: [
                "'self'",
                "cloudflareinsights.com",
                "umami.jaw.dev",
                "cdn.jsdelivr.net",
                cap.apiUrl,
            ],
            workerSrc: ["'self'", "blob:"],
            fontSrc: ["'self'", "data:", "cdn.jsdelivr.net"],
            objectSrc: ["'none'"],
            mediaSrc: ["'self'"],
            frameSrc: ["'none'"],
            upgradeInsecureRequests: [],
        },
        strictTransportSecurity: "max-age=31536000; includeSubDomains; preload",
        referrerPolicy: "strict-origin-when-cross-origin",
        xFrameOptions: "DENY",
        xXssProtection: "1; mode=block",
    });
}

/**
 * The reverse proxy handles HTTPS, and sends the original protocol in a header. Docker checks the
 * health without the proxy, and a redirect would hide a problem from it.
 */
export const redirectToHttps: MiddlewareHandler = async (c, next) => {
    if (c.req.header("x-forwarded-proto") === "https" || c.req.path === "/healthz") return next();
    const { host, pathname, search } = new URL(c.req.url);
    return c.redirect(`https://${c.req.header("host") ?? host}${pathname}${search}`);
};

export function createRequestLogger(logger: Logger): MiddlewareHandler {
    return (c, next) => {
        const start = performance.now();
        const context = {
            request_id: c.req.header("x-request-id") ?? `req_${Bun.randomUUIDv7()}`,
            method: c.req.method,
            path: c.req.path,
        };
        return logger.withContext(context, async () => {
            await next();
            logger.info("request", {
                status: c.res.status,
                ms: Math.round(performance.now() - start),
            });
        });
    };
}

export function createErrorHandler(logger: Logger, { app }: Configuration): ErrorHandler {
    /** These messages can describe the server, so clients only see them in development. */
    const publicMessage = (error: Error, message: string) =>
        failure(app.env === "development" ? error.message || message : message);

    return (error, c) => {
        if (error instanceof ValidationError) {
            return c.json(failure(error.message, error.errors), error.statusCode);
        }
        if (error instanceof AppError) {
            const level = error.statusCode < 500 ? "warn" : "error";
            logger[level]("request failed", { error: error.message, error_type: error.name });
            return c.json(failure(error.message), error.statusCode);
        }
        if (error instanceof HTTPException) {
            return c.json(failure(error.message), error.status);
        }

        logger.error("request failed", {
            error: error.message,
            error_type: error.name,
            cause: error.cause instanceof Error ? error.cause.message : undefined,
            stack: error.stack,
        });
        if (error instanceof DatabaseError) {
            return c.json(publicMessage(error, "Database error occurred"), 500);
        }
        if (error instanceof ConfigurationError) {
            return c.json(publicMessage(error, "Configuration error"), 500);
        }
        return c.json(publicMessage(error, "Internal server error"), 500);
    };
}

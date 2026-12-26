import path from "node:path";

import { z } from "zod";

const minute = 60 * 1000;
const day = 24 * 60 * minute;
const sizeUnits = { b: 1, kb: 1024, mb: 1024 ** 2 };

const positiveInteger = z.coerce.number().int().positive();

/** Accepts sizes such as `1mb`, `500kb`, or a number of bytes. */
const byteSize = z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^\d+(?:b|kb|mb)?$/, "Expected a size such as 1mb, 500kb, or a number of bytes")
    .transform((size) => {
        const unit = /[a-z]+$/.exec(size)?.[0] as keyof typeof sizeUnits | undefined;
        return Number.parseInt(size, 10) * sizeUnits[unit ?? "b"];
    });

const environmentSchema = z.object({
    APP_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_PORT: positiveInteger.default(80),
    DATA_DIR: z.string().default("src/db/sqlite"),
    JSON_LIMIT: byteSize.default(sizeUnits.mb),

    CORS_ORIGIN: z.string().optional(),
    CORS_CREDENTIALS: z.stringbool().default(false),

    CALENDAR_FETCH_TIMEOUT: positiveInteger.default(30_000),
    SHUTDOWN_TIMEOUT: positiveInteger.default(10_000),
    COMPRESSION_THRESHOLD: positiveInteger.default(1024),
    RATE_LIMIT_WINDOW_MS: positiveInteger.default(15 * minute),
    RATE_LIMIT_MAX: positiveInteger.default(1000),

    SESSION_SECRET: z.string().optional(),
    COOKIE_DOMAIN: z.string().optional(),
    SESSION_IDLE_TIMEOUT: positiveInteger.default(7 * day),
    SESSION_ABSOLUTE_TIMEOUT: positiveInteger.default(30 * day),

    CAP_SITE_KEY: z.string().default(""),
    CAP_SECRET: z.string().default(""),
    CAP_API_URL: z.url().default("https://cap.jaw.dev"),
});

export type AppEnvironment = z.infer<typeof environmentSchema>["APP_ENV"];

export interface Configuration {
    app: { env: AppEnvironment; port: number; jsonLimit: number };
    database: { filename: string };
    cors: { origin?: string; credentials: boolean };
    timeouts: { calendarFetch: number; shutdown: number };
    compression: { threshold: number };
    rateLimit: { windowMs: number; max: number };
    auth: {
        sessionSecret: string;
        cookieDomain?: string;
        idleTimeout: number;
        absoluteTimeout: number;
    };
    cap: { siteKey: string; secret: string; apiUrl: string };
}

export function createConfiguration(environment: NodeJS.ProcessEnv = process.env): Configuration {
    // `.env.example` has empty values, and those mean the same as leaving the variable out.
    const defined = Object.fromEntries(Object.entries(environment).filter(([, value]) => value));
    const parsed = environmentSchema.parse({
        ...defined,
        APP_ENV: defined.APP_ENV ?? defined.NODE_ENV,
    });
    if (parsed.APP_ENV === "production" && !parsed.SESSION_SECRET) {
        throw new Error("SESSION_SECRET must be set in production");
    }

    return {
        app: { env: parsed.APP_ENV, port: parsed.APP_PORT, jsonLimit: parsed.JSON_LIMIT },
        database: {
            filename:
                parsed.APP_ENV === "test" ? ":memory:" : path.resolve(parsed.DATA_DIR, "db.sqlite"),
        },
        cors: { origin: parsed.CORS_ORIGIN, credentials: parsed.CORS_CREDENTIALS },
        timeouts: {
            calendarFetch: parsed.CALENDAR_FETCH_TIMEOUT,
            shutdown: parsed.SHUTDOWN_TIMEOUT,
        },
        compression: { threshold: parsed.COMPRESSION_THRESHOLD },
        rateLimit: { windowMs: parsed.RATE_LIMIT_WINDOW_MS, max: parsed.RATE_LIMIT_MAX },
        auth: {
            sessionSecret: parsed.SESSION_SECRET ?? `development-session-secret-${Date.now()}`,
            cookieDomain: parsed.COOKIE_DOMAIN,
            idleTimeout: parsed.SESSION_IDLE_TIMEOUT,
            absoluteTimeout: parsed.SESSION_ABSOLUTE_TIMEOUT,
        },
        cap: {
            siteKey: parsed.CAP_SITE_KEY,
            secret: parsed.CAP_SECRET,
            apiUrl: parsed.CAP_API_URL,
        },
    };
}

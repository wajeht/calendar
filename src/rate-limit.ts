import { getConnInfo } from "@hono/bun";
import type { MiddlewareHandler } from "hono";

import type { Configuration } from "./config.js";

interface Visitor {
    requests: number;
    resetsAt: number;
}

/** Limits the requests of each IP address in a fixed period. */
export function createRateLimit({ windowMs, max }: Configuration["rateLimit"]): MiddlewareHandler {
    const visitors = new Map<string, Visitor>();
    let nextCleanup = Date.now() + windowMs;

    function getVisitor(address: string, now: number): Visitor {
        if (now >= nextCleanup) {
            for (const [key, { resetsAt }] of visitors) if (resetsAt <= now) visitors.delete(key);
            nextCleanup = now + windowMs;
        }

        const known = visitors.get(address);
        if (known && known.resetsAt > now) return known;
        const visitor = { requests: 0, resetsAt: now + windowMs };
        visitors.set(address, visitor);
        return visitor;
    }

    return async (c, next) => {
        // Tests can send requests without a server, and those have no address.
        const address = c.env ? getConnInfo(c).remote.address : undefined;
        const now = Date.now();
        const visitor = getVisitor(address ?? "unknown", now);
        visitor.requests++;

        const resetSeconds = Math.ceil((visitor.resetsAt - now) / 1000);
        c.header("RateLimit-Policy", `${max};w=${Math.ceil(windowMs / 1000)}`);
        c.header("RateLimit-Limit", String(max));
        c.header("RateLimit-Remaining", String(Math.max(0, max - visitor.requests)));
        c.header("RateLimit-Reset", String(resetSeconds));
        if (visitor.requests > max) {
            c.header("Retry-After", String(resetSeconds));
            return c.json({ message: "Too many requests, please try again later." }, 429);
        }
        await next();
    };
}

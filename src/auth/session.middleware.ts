import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { CookieOptions } from "hono/utils/cookie";

import type { Configuration } from "../config.js";
import { AuthenticationError } from "../errors.js";
import type { Sessions } from "./session.js";

/** Browsers do not keep cookies for longer, and Hono rejects a longer time. */
const maximumCookieAge = 400 * 24 * 60 * 60;

export interface SessionCookies {
    isAuthenticated(c: Context): boolean;
    start(c: Context): void;
    clear(c: Context): void;
    /** Rejects visitors, and extends the session of signed-in users. */
    requireAuth: MiddlewareHandler;
}

export function createSessionCookies(
    { app, auth }: Pick<Configuration, "app" | "auth">,
    sessions: Sessions,
): SessionCookies {
    const options: CookieOptions = {
        httpOnly: true,
        secure: app.env === "production",
        sameSite: "Strict",
        path: "/",
        domain: auth.cookieDomain,
    };
    const toCookieAge = (milliseconds: number) =>
        Math.min(Math.floor(milliseconds / 1000), maximumCookieAge);

    function store(c: Context, token: string): void {
        setCookie(c, "session_token", token, {
            ...options,
            maxAge: toCookieAge(auth.absoluteTimeout),
        });
        setCookie(c, "session_activity", sessions.createActivity(token), {
            ...options,
            maxAge: toCookieAge(auth.idleTimeout),
        });
    }

    const getValidToken = (c: Context): string | null => {
        const token = getCookie(c, "session_token");
        return token && sessions.isValid(token, getCookie(c, "session_activity")) ? token : null;
    };

    return {
        isAuthenticated: (c) => getValidToken(c) !== null,

        start: (c) => store(c, sessions.create()),

        clear(c) {
            deleteCookie(c, "session_token", options);
            deleteCookie(c, "session_activity", options);
        },

        async requireAuth(c, next) {
            const token = getValidToken(c);
            if (!token) throw new AuthenticationError();
            store(c, token);
            await next();
        },
    };
}

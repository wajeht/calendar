import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { AppContext } from "../context.js";
import { ValidationError } from "../errors.js";
import { success } from "../responses.js";
import { validateJson } from "../validation.js";
import { changePasswordSchema, loginSchema, setupPasswordSchema } from "./auth.schema.js";

const maximumAttempts = 5;
const attemptsAge = 60 * 60;
const lockMinutes = 15;

export function createAuthRouter({
    configuration,
    logger,
    settings,
    passwords,
    captcha,
    sessionCookies,
    userContext,
}: AppContext) {
    const cookieOptions = {
        httpOnly: true,
        secure: configuration.app.env === "production",
        sameSite: "Strict",
        path: "/",
    } as const;

    async function getPasswordHash(): Promise<string | null> {
        const hash = await settings.get("app_password");
        return typeof hash === "string" ? hash : null;
    }

    function getCookieNumber(c: Context, name: string): number {
        return Number.parseInt(getCookie(c, name) ?? "0", 10) || 0;
    }

    function rejectLockedVisitor(c: Context): void {
        const remaining = getCookieNumber(c, "locked_until") - Date.now();
        if (remaining <= 0) return;

        const minutes = Math.ceil(remaining / 1000 / 60);
        logger.warn("login attempt on locked session", { minutes_remaining: minutes });
        throw new ValidationError({ password: `Account locked. Try again in ${minutes} minutes` });
    }

    function recordFailedAttempt(c: Context): ValidationError {
        const attempts = getCookieNumber(c, "failed_attempts") + 1;
        if (attempts >= maximumAttempts) {
            const lockAge = lockMinutes * 60;
            setCookie(c, "locked_until", String(Date.now() + lockAge * 1000), {
                ...cookieOptions,
                maxAge: lockAge,
            });
            logger.warn("account locked after failed attempts", { attempts: maximumAttempts });
            return new ValidationError({
                password: `Too many failed attempts. Account locked for ${lockMinutes} minutes`,
            });
        }

        setCookie(c, "failed_attempts", String(attempts), {
            ...cookieOptions,
            maxAge: attemptsAge,
        });
        logger.warn("failed login attempt", { attempt: attempts, max_attempts: maximumAttempts });
        return new ValidationError({ password: "Invalid password" });
    }

    async function verifyCaptcha(token: string | undefined): Promise<void> {
        if (!captcha.enabled) return;
        if (!token) {
            throw new ValidationError({ password: "Captcha verification failed: Missing token" });
        }
        if (!(await captcha.verify(token))) {
            throw new ValidationError({ password: "Captcha verification failed" });
        }
    }

    return new Hono()
        .post("/", validateJson(loginSchema), async (c) => {
            const { password, capToken } = c.req.valid("json");
            await verifyCaptcha(capToken);
            rejectLockedVisitor(c);

            const hash = await getPasswordHash();
            if (!hash) {
                throw new ValidationError({ password: "Application password not configured" });
            }
            if (!(await passwords.verify(password, hash))) throw recordFailedAttempt(c);

            deleteCookie(c, "failed_attempts", cookieOptions);
            deleteCookie(c, "locked_until", cookieOptions);
            sessionCookies.start(c);
            logger.info("login successful");
            return c.json(success("Authentication successful"));
        })
        .post("/logout", (c) => {
            sessionCookies.clear(c);
            logger.info("user logged out");
            return c.json(success("Logged out successfully"));
        })
        .get("/me", async (c) => {
            const data = await userContext.get(
                sessionCookies.isAuthenticated(c),
                c.req.query("version"),
            );
            return c.json(success("User context retrieved successfully", data));
        })
        .post("/password", validateJson(setupPasswordSchema), async (c) => {
            if (await getPasswordHash()) {
                throw new ValidationError({
                    password: "Application password is already configured",
                });
            }
            await settings.set("app_password", await passwords.hash(c.req.valid("json").password));
            logger.info("initial password configured");
            return c.json(success("Password configured successfully"));
        })
        .put(
            "/password",
            sessionCookies.requireAuth,
            validateJson(changePasswordSchema),
            async (c) => {
                const { currentPassword, newPassword } = c.req.valid("json");
                const hash = await getPasswordHash();
                if (!hash) {
                    throw new ValidationError({
                        currentPassword: "Application password not configured",
                    });
                }
                if (!(await passwords.verify(currentPassword, hash))) {
                    throw new ValidationError({ currentPassword: "Current password is incorrect" });
                }
                await settings.set("app_password", await passwords.hash(newPassword));
                logger.info("password changed");
                return c.json(success("Password changed successfully"));
            },
        );
}

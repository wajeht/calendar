import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import type { AppEnvironment } from "../config.js";
import { createCaptcha } from "./captcha.js";

const cap = { siteKey: "site", secret: "test-secret", apiUrl: "https://cap.example.test" };

function captchaIn(env: AppEnvironment, overrides: Partial<typeof cap> = {}) {
    return createCaptcha({ app: { env, port: 80, jsonLimit: 1 }, cap: { ...cap, ...overrides } });
}

function respondWith(respond: () => Promise<Response>) {
    return spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(respond, { preconnect: fetch.preconnect }),
    );
}

afterEach(() => mock.restore());

describe("captcha", () => {
    it("is enabled in production with a site key and a secret", () => {
        expect(captchaIn("production").enabled).toBe(true);
        expect(captchaIn("production", { siteKey: "" }).enabled).toBe(false);
        expect(captchaIn("production", { secret: "" }).enabled).toBe(false);
        expect(captchaIn("development").enabled).toBe(false);
    });

    it("posts the secret and the token to the Cap server", async () => {
        const request = respondWith(async () => Response.json({ success: true }));

        expect(await captchaIn("production").verify("token-123")).toBe(true);
        const [url, options] = request.mock.calls[0] ?? [];
        expect(url).toBe("https://cap.example.test/siteverify");
        expect(options?.method).toBe("POST");
        expect(JSON.parse(String(options?.body))).toEqual({
            secret: "test-secret",
            response: "token-123",
        });
    });

    it("rejects a token that the Cap server rejects", async () => {
        respondWith(async () => Response.json({ success: false }));
        expect(await captchaIn("production").verify("bad-token")).toBe(false);
    });

    it("throws when the Cap server is unreachable", async () => {
        respondWith(() => Promise.reject(new Error("network down")));
        await expect(captchaIn("production").verify("token")).rejects.toThrow(
            "Failed to verify Cap token",
        );
    });
});

import { describe, expect, it } from "bun:test";

import { createSessions } from "./session.js";

const day = 24 * 60 * 60 * 1000;
const sessions = createSessions({
    sessionSecret: "test-session-secret",
    idleTimeout: 7 * day,
    absoluteTimeout: 30 * day,
});

describe("sessions", () => {
    it("accepts a generated session with signed activity", () => {
        const token = sessions.create(Date.now() - day);
        expect(sessions.isValid(token, sessions.createActivity(token))).toBe(true);
    });

    it("accepts a session that the Node.js version signed", () => {
        const restored = createSessions({
            sessionSecret: "test-session-secret",
            idleTimeout: Number.MAX_SAFE_INTEGER,
            absoluteTimeout: Number.MAX_SAFE_INTEGER,
        });
        const token =
            "1700000000000.000102030405060708090a0b0c0d0e0f.fe25f5d3f77a7ab0522ffe81f3254780ae0a10fe3339815796e1d410b89b4b05";
        expect(
            restored.isValid(
                token,
                "1700000001000.3286de0bebb26f7428926f4063e91da1a3f248d362c2cd9c6a8f017ee6d659b6",
            ),
        ).toBe(true);
    });

    it("rejects a token with a forged signature", () => {
        const [createdAt, nonce] = sessions.create().split(".");
        const forged = `${createdAt}.${nonce}.${"0".repeat(64)}`;
        expect(sessions.isValid(forged, sessions.createActivity(forged))).toBe(false);
    });

    it("rejects the activity of another session", () => {
        const activity = sessions.createActivity(sessions.create());
        expect(sessions.isValid(sessions.create(), activity)).toBe(false);
    });

    it("rejects missing, unsigned, and malformed values", () => {
        const token = sessions.create();
        const activity = sessions.createActivity(token);
        expect(sessions.isValid(undefined, activity)).toBe(false);
        expect(sessions.isValid(token, undefined)).toBe(false);
        expect(sessions.isValid(token, String(Date.now()))).toBe(false);
        expect(sessions.isValid(`${token}.extra`, activity)).toBe(false);
        expect(sessions.isValid(token, `${activity}.extra`)).toBe(false);
    });
});

import { describe, expect, it } from "bun:test";

import { createPasswords, isPasswordTooLong } from "./password.js";

const passwords = createPasswords("test");

describe("passwords", () => {
    it("verifies its own hashes", async () => {
        const hash = await passwords.hash("correct horse");
        expect(hash).toStartWith("$2b$");
        expect(await passwords.verify("correct horse", hash)).toBe(true);
        expect(await passwords.verify("wrong horse", hash)).toBe(false);
    });

    it("verifies hashes from bcryptjs, which ignored the bytes after 72", async () => {
        const hash = "$2b$04$il9OY0qmQgO2o4BdQn2qSuc3DvovpR5jKRY42JvmsRQEY3pnoeYFO";
        expect(await passwords.verify("é".repeat(40), hash)).toBe(true);
        expect(await passwords.verify("é".repeat(35), hash)).toBe(false);
    });

    it("rejects every password when the stored value is not a hash", async () => {
        expect(await passwords.verify("password", "not-a-hash")).toBe(false);
    });

    it("counts bytes instead of characters", () => {
        expect(isPasswordTooLong("a".repeat(72))).toBe(false);
        expect(isPasswordTooLong("é".repeat(37))).toBe(true);
    });
});

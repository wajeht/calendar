import type { AppEnvironment } from "../config.js";

/** Bcrypt only uses the first 72 bytes of a password. */
const maximumBytes = 72;

export function isPasswordTooLong(password: string): boolean {
    return Buffer.byteLength(password) > maximumBytes;
}

export interface Passwords {
    hash(password: string): Promise<string>;
    verify(password: string, hash: string): Promise<boolean>;
}

export function createPasswords(environment: AppEnvironment): Passwords {
    const cost = environment === "test" ? 4 : 12;

    return {
        hash: (password) => Bun.password.hash(password, { algorithm: "bcrypt", cost }),

        async verify(password, hash) {
            // Bun hashes a longer password before it uses bcrypt. The hashes that bcryptjs stored
            // used only the first 72 bytes, so this must do the same.
            const bytes = new TextEncoder().encode(password).subarray(0, maximumBytes);
            try {
                return await Bun.password.verify(bytes, hash);
            } catch {
                // The stored value is not a password hash.
                return false;
            }
        },
    };
}

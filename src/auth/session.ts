import type { Configuration } from "../config.js";

export interface Sessions {
    /** Creates a signed token, which holds the time the session started. */
    create(createdAt?: number): string;
    /** Creates a signed time of the last activity, which is only valid with this token. */
    createActivity(token: string, activeAt?: number): string;
    isValid(token: string | undefined, activity: string | undefined): boolean;
}

function parseTimestamp(value: string): number | null {
    if (!/^\d+$/.test(value)) return null;
    const timestamp = Number(value);
    return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null;
}

export function createSessions({
    sessionSecret,
    idleTimeout,
    absoluteTimeout,
}: Configuration["auth"]): Sessions {
    function sign(value: string): string {
        return new Bun.CryptoHasher("sha256", sessionSecret).update(value).digest("hex");
    }

    function isSigned(value: string, signature: string): boolean {
        if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
        return crypto.timingSafeEqual(
            Buffer.from(signature, "hex"),
            Buffer.from(sign(value), "hex"),
        );
    }

    return {
        create(createdAt = Date.now()) {
            const nonce = crypto.getRandomValues(new Uint8Array(16)).toHex();
            const payload = `${createdAt}.${nonce}`;
            return `${payload}.${sign(payload)}`;
        },

        createActivity(token, activeAt = Date.now()) {
            return `${activeAt}.${sign(`${token}.${activeAt}`)}`;
        },

        isValid(token, activity) {
            const [createdAtValue, nonce, tokenSignature, ...extraTokenParts] =
                token?.split(".") ?? [];
            const [activeAtValue, activitySignature, ...extraActivityParts] =
                activity?.split(".") ?? [];
            if (!createdAtValue || !nonce || !tokenSignature || extraTokenParts.length)
                return false;
            if (!activeAtValue || !activitySignature || extraActivityParts.length) return false;
            if (!/^[0-9a-f]{32}$/i.test(nonce)) return false;
            if (!isSigned(`${createdAtValue}.${nonce}`, tokenSignature)) return false;
            if (!isSigned(`${token}.${activeAtValue}`, activitySignature)) return false;

            const createdAt = parseTimestamp(createdAtValue);
            const activeAt = parseTimestamp(activeAtValue);
            if (createdAt === null || activeAt === null) return false;

            const now = Date.now();
            return (
                createdAt <= activeAt &&
                activeAt <= now &&
                now - createdAt <= absoluteTimeout &&
                now - activeAt <= idleTimeout
            );
        },
    };
}

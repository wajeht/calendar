import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { api } from "./api.js";

describe("calendar API", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal("window", { location: { origin: "http://localhost" } });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("should allow manual refresh requests to run beyond the default timeout", async () => {
        const signals: AbortSignal[] = [];
        vi.stubGlobal("fetch", (_url: string, { signal }: { signal: AbortSignal }) => {
            signals.push(signal);
            return new Promise((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
            });
        });

        const refreshError = api.calendar.refresh().catch((error: unknown) => error);

        await vi.advanceTimersByTimeAsync(15_000);
        expect(signals[0]?.aborted).toBe(false);

        await vi.advanceTimersByTimeAsync(105_000);
        expect(signals[0]?.aborted).toBe(true);
        expect(await refreshError).toHaveProperty("name", "AbortError");
    });

    it("should return the message and field errors of a rejected request", async () => {
        const errors = { name: "Calendar name is required" };
        vi.stubGlobal("fetch", async () =>
            Response.json(
                { success: false, message: "Validation failed", errors, data: null },
                { status: 400 },
            ),
        );

        expect(await api.calendar.delete(1)).toEqual({
            success: false,
            message: "Validation failed",
            errors,
            data: null,
            status: 400,
        });
    });

    it("should describe a failure that is not JSON by its status", async () => {
        vi.stubGlobal(
            "fetch",
            async () => new Response("<h1>Bad</h1>", { status: 502, statusText: "Bad Gateway" }),
        );

        expect(await api.auth.logout()).toEqual({
            success: false,
            message: "Bad Gateway",
            errors: null,
            data: null,
            status: 502,
        });
    });
});

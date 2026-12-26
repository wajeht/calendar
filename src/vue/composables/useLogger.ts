const DEBUG = process.env.NODE_ENV !== "production";

export function useLogger(prefix = "") {
    const formatPrefix = prefix ? `[${prefix}]` : "";

    return {
        log: (...args: unknown[]) => DEBUG && console.log(formatPrefix, ...args),
        info: (...args: unknown[]) => DEBUG && console.info(formatPrefix, ...args),
        warn: (...args: unknown[]) => DEBUG && console.warn(formatPrefix, ...args),
        error: (...args: unknown[]) => console.error(formatPrefix, ...args), // Always show errors
    };
}

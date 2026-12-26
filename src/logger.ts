import { AsyncLocalStorage } from "node:async_hooks";
import { styleText } from "node:util";

export type LogFields = Record<string, unknown>;

export interface Logger {
    debug(message: string, fields?: LogFields): void;
    info(message: string, fields?: LogFields): void;
    warn(message: string, fields?: LogFields): void;
    error(message: string, fields?: LogFields): void;
    /** Adds fields to every later line of the current context, such as the current request. */
    set(fields: LogFields): void;
    /** Runs a function in a new context, and adds the fields to every line it logs. */
    withContext<Result>(fields: LogFields, run: () => Result): Result;
}

const levelColors = { debug: "magenta", info: "cyan", warn: "yellow", error: "red" } as const;

export function createLogger(service = "calendar"): Logger {
    const contexts = new AsyncLocalStorage<LogFields>();

    function log(level: keyof typeof levelColors, message: string, fields: LogFields = {}): void {
        if (process.env.LOG_LEVEL === "silent") return;
        const line = JSON.stringify({
            ts: new Date().toISOString(),
            level,
            service,
            msg: message,
            ...contexts.getStore(),
            ...fields,
        });
        process.stdout.write(`${styleText(levelColors[level], line)}\n`);
    }

    return {
        debug: (message, fields) => log("debug", message, fields),
        info: (message, fields) => log("info", message, fields),
        warn: (message, fields) => log("warn", message, fields),
        error: (message, fields) => log("error", message, fields),
        set(fields) {
            const context = contexts.getStore();
            if (context) Object.assign(context, fields);
        },
        withContext: (fields, run) => contexts.run({ ...contexts.getStore(), ...fields }, run),
    };
}

import { createApp, type AppType } from "./app.js";
import { createContext, type AppContext } from "./context.js";
import { resetPassword } from "./db/reset-password.js";
import { errorMessage } from "./errors.js";

export interface ServerInfo {
    server: Bun.Server<undefined>;
    context: AppContext;
}

export interface DevelopmentClient {
    client: Bun.HTMLBundle;
    publicFiles: Record<string, Bun.BunFile>;
}

/** Lets Bun bundle the client on request, and leaves the other paths to the application. */
function createDevelopmentOptions(app: AppType, { client, publicFiles }: DevelopmentClient) {
    const handleRequest = (request: Request, server: Bun.Server<undefined>) =>
        app.fetch(request, server);
    return {
        development: { hmr: true },
        routes: {
            ...publicFiles,
            "/api/*": handleRequest,
            "/healthz": handleRequest,
            "/*": client,
        },
    };
}

export async function startServer(
    context: AppContext,
    development?: DevelopmentClient,
): Promise<ServerInfo> {
    const { configuration, cron, logger } = context;
    const app = createApp(context);
    const server = Bun.serve({
        ...(development && createDevelopmentOptions(app, development)),
        fetch: app.fetch,
        port: configuration.app.port,
        // A refresh of all calendars can take longer than the default of 10 seconds.
        idleTimeout: 120,
    });
    logger.info("server started", { url: server.url.href });

    try {
        await cron.start();
    } catch (error) {
        logger.error("failed to start cron service", { error: errorMessage(error) });
    }
    return { server, context };
}

/** Waits for open requests before it closes the database. */
export async function stopServer({ server, context }: ServerInfo): Promise<void> {
    context.cron.stop();
    await server.stop();
    context.database.close();
}

export async function runApplication(development?: DevelopmentClient): Promise<void> {
    process.title = "calendar";
    const context = createContext();
    const { configuration, logger } = context;
    const info = await startServer(context, development);

    let stopping = false;
    async function stopApplication(signal: string): Promise<void> {
        if (stopping) return;
        stopping = true;
        logger.info("shutdown initiated", { signal });
        setTimeout(() => {
            logger.error("shutdown timeout", { timeout_ms: configuration.timeouts.shutdown });
            process.exit(1);
        }, configuration.timeouts.shutdown).unref();

        try {
            await stopServer(info);
            logger.info("shutdown complete");
            process.exit(0);
        } catch (error) {
            logger.error("error during graceful shutdown", { error: errorMessage(error) });
            process.exit(1);
        }
    }

    for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"] as const) {
        process.on(signal, () => void stopApplication(signal));
    }
    process.on("uncaughtException", (error) => {
        logger.error("uncaught exception", { error: error.message, stack: error.stack });
        process.exit(1);
    });
    process.on("unhandledRejection", (reason) => {
        logger.error("unhandled rejection", {
            error: errorMessage(reason),
            stack: reason instanceof Error ? reason.stack : undefined,
        });
        process.exit(1);
    });
}

if (import.meta.main) {
    // The Docker image only has this executable, so it also has to do maintenance.
    if (process.argv[2] === "reset-password") await resetPassword();
    else await runApplication();
}

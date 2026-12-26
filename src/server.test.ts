import { expect, it } from "bun:test";

import { createConfiguration } from "./config.js";
import { createContext } from "./context.js";
import { startServer, stopServer } from "./server.js";

it("starts the server and the cron job, and finishes open requests before it stops", async () => {
    const configuration = createConfiguration({ APP_ENV: "test" });
    configuration.app.port = 0;
    const context = createContext(configuration);
    const info = await startServer(context);
    expect(context.cron.getStatus()).toMatchObject({ enabled: true, jobCount: 1 });

    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    context.calendarsRepository.getAllForAccess = async () => {
        started.resolve();
        await finish.promise;
        return [];
    };
    const response = fetch(new URL("/api/calendars", info.server.url));
    await started.promise;
    const stopped = stopServer(info);
    finish.resolve();
    expect((await response).status).toBe(200);
    await stopped;

    expect(context.cron.getStatus().jobCount).toBe(0);
    expect(() => context.database.sqlite.query("SELECT 1").get()).toThrow();
});

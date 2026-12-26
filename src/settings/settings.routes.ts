import { Hono } from "hono";

import type { AppContext } from "../context.js";
import { success } from "../responses.js";
import { validateJson } from "../validation.js";
import { cronSettingsSchema, feedCalendarsSchema, themeSchema } from "./settings.schema.js";

export function createSettingsRouter({
    logger,
    settings,
    feedSettings,
    cron,
    sessionCookies,
}: AppContext) {
    return new Hono()
        .use("*", sessionCookies.requireAuth)
        .get("/cron", (c) =>
            c.json(success("Cron settings retrieved successfully", cron.getStatus())),
        )
        .put("/cron", validateJson(cronSettingsSchema), async (c) => {
            const { enabled, schedule } = c.req.valid("json");
            const status = await cron.updateSettings({ enabled, schedule: schedule ?? undefined });
            logger.info("cron settings updated", { enabled, schedule });
            return c.json(success("Cron settings updated successfully", status));
        })
        .put("/theme", validateJson(themeSchema), async (c) => {
            const { theme } = c.req.valid("json");
            await settings.set("theme", theme);
            logger.info("theme updated", { theme });
            return c.json(success("Theme updated successfully", { theme }));
        })
        .get("/feed-token", async (c) => {
            const feed = await feedSettings.get();
            return c.json(
                feed
                    ? success("Feed token retrieved successfully", feed)
                    : success("No feed token configured"),
            );
        })
        .post("/feed-token/regenerate", async (c) => {
            const feed = await feedSettings.regenerateToken();
            logger.info("feed token regenerated");
            return c.json(success("Feed token regenerated successfully", feed));
        })
        .put("/feed-token/calendars", validateJson(feedCalendarsSchema), async (c) => {
            const { calendars } = c.req.valid("json");
            await feedSettings.setCalendars(calendars);
            logger.info("feed calendars updated", {
                calendar_count: calendars.length,
                calendar_ids: calendars,
            });
            return c.json(success("Feed calendars updated successfully", { calendars }));
        });
}

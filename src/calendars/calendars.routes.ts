import { Hono } from "hono";

import type { AppContext } from "../context.js";
import { NotFoundError, ValidationError } from "../errors.js";
import { success } from "../responses.js";
import { validateId, validateJson } from "../validation.js";
import {
    createCalendarSchema,
    importCalendarsSchema,
    randomColor,
    updateCalendarSchema,
} from "./calendars.schema.js";

export function createCalendarsRouter({
    logger,
    calendars,
    calendarsRepository,
    cron,
    sessionCookies,
}: AppContext) {
    const { requireAuth } = sessionCookies;

    return new Hono()
        .get("/", async (c) => {
            const data = await calendarsRepository.getAllForAccess(
                sessionCookies.isAuthenticated(c),
            );
            return c.json(success("Calendars retrieved successfully", data));
        })
        .get("/export", requireAuth, async (c) =>
            c.json(success("Calendars exported successfully", await calendars.exportCalendars())),
        )
        .post("/import", requireAuth, validateJson(importCalendarsSchema), async (c) => {
            const summary = await calendars.importCalendars(c.req.valid("json").calendars);
            return c.json(success("Calendars imported successfully", summary));
        })
        .post("/refresh", requireAuth, async (c) => {
            logger.set({ trigger: "manual" });
            const summary = await calendars.refreshAll();
            await cron.updateLastRun();
            return c.json(success("Calendars refreshed successfully", summary));
        })
        .get("/:id", requireAuth, validateId, async (c) => {
            const calendar = await calendarsRepository.getById(c.req.valid("param").id);
            if (!calendar) throw new NotFoundError("Calendar");
            return c.json(success("Calendar retrieved successfully", calendar));
        })
        .post("/", requireAuth, validateJson(createCalendarSchema), async (c) => {
            const { color, ...body } = c.req.valid("json");
            if (await calendarsRepository.getByUrl(body.url)) {
                throw new ValidationError({ url: "Calendar with this URL already exists" });
            }

            const calendar = await calendars.create({ ...body, color: color ?? randomColor() });
            logger.info("calendar created", { name: calendar.name, id: calendar.id });
            return c.json(success("Calendar created successfully", calendar), 201);
        })
        .put("/:id", requireAuth, validateId, validateJson(updateCalendarSchema), async (c) => {
            const calendar = await calendars.update(c.req.valid("param").id, c.req.valid("json"));
            if (!calendar) throw new NotFoundError("Calendar");
            logger.info("calendar updated", { name: calendar.name, id: calendar.id });
            return c.json(success("Calendar updated successfully", calendar));
        })
        .delete("/:id", requireAuth, validateId, async (c) => {
            const calendar = await calendarsRepository.delete(c.req.valid("param").id);
            if (!calendar) throw new NotFoundError("Calendar");
            logger.info("calendar deleted", { name: calendar.name, id: calendar.id });
            return c.json(success("Calendar deleted successfully"));
        });
}

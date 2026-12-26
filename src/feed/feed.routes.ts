import { Hono } from "hono";

import type { AppContext } from "../context.js";
import { NotFoundError } from "../errors.js";

/** Calendar apps cannot sign in, so the token in the URL gives access. */
export function createFeedRouter({
    logger,
    calendars,
    calendarsRepository,
    feedSettings,
}: AppContext) {
    return new Hono().get("/:file{.+\\.ics}", async (c) => {
        const feed = await feedSettings.get();
        if (!feed || c.req.param("file") !== `${feed.token}.ics`) throw new NotFoundError("Feed");

        const allCalendars = await calendarsRepository.getAll();
        const selected = feed.calendars.length
            ? allCalendars.filter(({ id }) => feed.calendars.includes(id))
            : allCalendars;
        const ical = calendars.createFeed(selected);
        logger.info("feed accessed", {
            calendar_count: selected.length,
            selected_ids: feed.calendars.length ? feed.calendars : "all",
            ical_bytes: ical.length,
        });

        return c.body(ical, 200, {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": 'attachment; filename="calendar.ics"',
        });
    });
}

import { z } from "zod";

import { jsonObject } from "../validation.js";

export const cronSettingsSchema = z
    .object(
        {
            enabled: z.boolean({ error: "Enabled must be a boolean value" }),
            schedule: z
                .string({ error: "Schedule is required when enabling cron" })
                .refine((schedule) => !schedule || schedule.split(" ").length === 5, {
                    error: "Invalid cron schedule format. Expected 5 parts (minute hour day month weekday)",
                })
                .nullish(),
        },
        jsonObject,
    )
    .refine(({ enabled, schedule }) => !enabled || schedule, {
        path: ["schedule"],
        error: "Schedule is required when enabling cron",
    });

export const themeSchema = z.object(
    {
        theme: z.enum(["light", "dark", "system"], {
            error: "Theme must be 'light', 'dark', or 'system'",
        }),
    },
    jsonObject,
);

const calendarIdsMessage = "Calendars must be an array of IDs";

export const feedCalendarsSchema = z.object(
    {
        calendars: z.array(z.number({ error: calendarIdsMessage }).int(calendarIdsMessage), {
            error: calendarIdsMessage,
        }),
    },
    jsonObject,
);

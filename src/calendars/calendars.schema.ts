import { z } from "zod";

import { jsonObject } from "../validation.js";

const colors = [
    "#447dfc",
    "#e74c3c",
    "#2ecc71",
    "#f39c12",
    "#9b59b6",
    "#1abc9c",
    "#34495e",
    "#e67e22",
    "#95a5a6",
    "#16a085",
    "#27ae60",
    "#2980b9",
] as const;

export function randomColor(): string {
    return colors[Math.floor(Math.random() * colors.length)] ?? colors[0];
}

export function stripHtml(value: string): string {
    return value
        .trim()
        .replace(/<[^>]*>/g, "")
        .trim();
}

const importedText = z.string().nullish().catch(undefined);

/** A value that is not valid hides the calendar, because the owner did not ask to share it. */
const importedFlag = z
    .union([z.boolean(), z.literal([0, 1])])
    .nullish()
    .catch(false);

/** Loose, because one entry that is not valid must not stop the others. */
const importedCalendarSchema = z
    .looseObject({
        name: importedText,
        url: importedText,
        color: importedText,
        visible_to_public: importedFlag,
        show_details_to_public: importedFlag,
    })
    .catch({});

export type ImportedCalendar = z.infer<typeof importedCalendarSchema>;

export const importCalendarsSchema = z.object(
    {
        calendars: z
            .array(importedCalendarSchema, { error: "Calendars must be an array" })
            .max(100, "Cannot import more than 100 calendars at once"),
    },
    jsonObject,
);

const urlMessage = "Invalid calendar URL format. Supported protocols: http://, https://, webcal://";

const calendarUrl = z
    .string({ error: urlMessage })
    .refine((url) => /^(?:https?|webcal):$/.test(URL.parse(url)?.protocol ?? ""), {
        error: urlMessage,
    });

/** An empty color means that the user did not choose one. */
const color = z
    .union(
        [
            z.string().regex(/^#[0-9a-f]{6}$/i),
            z.literal("").transform(() => undefined),
            z.null().transform(() => undefined),
        ],
        { error: "Color must be a valid hex color (e.g., #447dfc)" },
    )
    .optional();

function flag(name: string) {
    return z
        .union([z.boolean(), z.literal([0, 1])], {
            error: `${name} must be a boolean value or 0/1`,
        })
        .optional();
}

function calendarName(emptyMessage: string, sanitizedMessage: string) {
    return z
        .string({
            error: ({ input }) =>
                input == null ? emptyMessage : "Calendar name must be a non-empty string",
        })
        .refine((name) => name.trim() !== "", { error: emptyMessage, abort: true })
        .transform(stripHtml)
        .refine((name) => name !== "", { error: sanitizedMessage });
}

const privacy = {
    visible_to_public: flag("visible_to_public"),
    show_details_to_public: flag("show_details_to_public"),
};

export const createCalendarSchema = z.object(
    {
        name: calendarName(
            "Calendar name is required",
            "Calendar name cannot be empty after sanitization",
        ),
        url: z
            .string({
                error: ({ input }) => (input == null ? "Calendar URL is required" : urlMessage),
            })
            .min(1, { error: "Calendar URL is required", abort: true })
            .pipe(calendarUrl),
        color,
        ...privacy,
    },
    jsonObject,
);

export const updateCalendarSchema = z
    .object(
        {
            name: calendarName(
                "Calendar name must be a non-empty string",
                "Name cannot be empty after sanitization",
            ).optional(),
            url: calendarUrl.optional(),
            color,
            ...privacy,
        },
        jsonObject,
    )
    .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
        path: ["general"],
        error: "At least one field must be provided for update",
    });

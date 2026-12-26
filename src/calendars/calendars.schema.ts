import { z } from "zod";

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

export const importCalendarsSchema = z.object({
    calendars: z
        .array(importedCalendarSchema, { error: "Calendars must be an array" })
        .max(100, "Cannot import more than 100 calendars at once"),
});

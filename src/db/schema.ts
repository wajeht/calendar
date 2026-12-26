import { sql } from "drizzle-orm";
import { customType, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Stored as 0 or 1, and sent to clients that way. */
const flag = customType<{ data: number }>({ dataType: () => "boolean" });

/** New rows get `CURRENT_TIMESTAMP` text. Updates store milliseconds since the epoch. */
const timestamp = customType<{ data: number | string }>({ dataType: () => "datetime" });

export const calendars = sqliteTable(
    "calendars",
    {
        id: integer().primaryKey({ autoIncrement: true }),
        name: text().notNull().default(""),
        url: text().notNull().unique(),
        color: text().notNull().default("#447dfc"),
        visible_to_public: flag().notNull().default(1),
        show_details_to_public: flag().notNull().default(1),
        ical_data: text(),
        events_processed: text(),
        events_public: text(),
        events_private: text(),
        created_at: timestamp()
            .notNull()
            .default(sql`CURRENT_TIMESTAMP`),
        updated_at: timestamp()
            .notNull()
            .default(sql`CURRENT_TIMESTAMP`),
    },
    (table) => [
        index("calendars_url_index").on(table.url),
        index("calendars_visible_to_public_index").on(table.visible_to_public),
        index("calendars_created_at_index").on(table.created_at),
        index("calendars_updated_at_index").on(table.updated_at),
    ],
);

export const settings = sqliteTable(
    "settings",
    {
        key: text().primaryKey(),
        value: text(),
        created_at: timestamp().default(sql`CURRENT_TIMESTAMP`),
        updated_at: timestamp().default(sql`CURRENT_TIMESTAMP`),
    },
    (table) => [
        index("settings_created_at_index").on(table.created_at),
        index("settings_updated_at_index").on(table.updated_at),
    ],
);

export type Calendar = typeof calendars.$inferSelect;

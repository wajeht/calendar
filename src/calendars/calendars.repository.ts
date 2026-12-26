import { and, asc, eq } from "drizzle-orm";

import type { DatabaseConnection } from "../db/db.js";
import { calendars, type Calendar } from "../db/schema.js";
import { DatabaseError, hasErrorCode, ValidationError } from "../errors.js";

export type CalendarSummary = Pick<
    Calendar,
    | "id"
    | "name"
    | "url"
    | "color"
    | "visible_to_public"
    | "show_details_to_public"
    | "created_at"
    | "updated_at"
>;

export interface AccessibleCalendar {
    id: number;
    name: string;
    /** Only signed-in users see the source URL, because it can contain a secret token. */
    url?: string;
    color: string;
    visible_to_public: number;
    show_details_to_public: number;
    events: unknown[];
}

export interface CalendarPrivacy {
    visible_to_public: boolean | number;
    show_details_to_public: boolean | number;
}

export type NewCalendar = Pick<Calendar, "name" | "url"> &
    Partial<CalendarPrivacy & Pick<Calendar, "color" | "ical_data" | "events_processed">>;

export type CalendarEventData = Pick<
    Calendar,
    "ical_data" | "events_processed" | "events_public" | "events_private"
>;

export type CalendarChanges = Partial<
    Pick<Calendar, "name" | "url" | "color"> & CalendarPrivacy & CalendarEventData
>;

export interface CalendarsRepository {
    getAll(): Promise<Calendar[]>;
    /** Leaves out the event data, which can be large. */
    getSummaries(): Promise<CalendarSummary[]>;
    getAllForAccess(isAuthenticated: boolean): Promise<AccessibleCalendar[]>;
    /** Returns a string that changes when one of the visible calendars changes. */
    getAccessVersion(isAuthenticated: boolean): Promise<string>;
    getById(id: number): Promise<Calendar | null>;
    getByUrl(url: string): Promise<Calendar | null>;
    create(calendar: NewCalendar): Promise<Calendar>;
    update(id: number, changes: CalendarChanges): Promise<Calendar | null>;
    /** Stores event views only when the privacy settings used to build them still match. */
    updateEventViews(
        id: number,
        views: CalendarEventData,
        privacy: CalendarPrivacy,
    ): Promise<boolean>;
    delete(id: number): Promise<Calendar | null>;
}

const isPublic = eq(calendars.visible_to_public, 1);

function parseEvents(...candidates: (string | null)[]): unknown[] {
    for (const candidate of candidates) {
        if (!candidate) continue;
        try {
            const events: unknown = JSON.parse(candidate);
            if (Array.isArray(events)) return events;
        } catch {
            // Try the next candidate.
        }
    }
    return [];
}

function toFlags({ visible_to_public, show_details_to_public }: Partial<CalendarPrivacy>) {
    return {
        visible_to_public: visible_to_public === undefined ? undefined : Number(visible_to_public),
        show_details_to_public:
            show_details_to_public === undefined ? undefined : Number(show_details_to_public),
    };
}

function writeError(message: string, cause: unknown): Error {
    return hasErrorCode(cause, "SQLITE_CONSTRAINT_UNIQUE")
        ? new ValidationError({ url: "Calendar with this URL already exists" }, { cause })
        : new DatabaseError(message, { cause });
}

export function createCalendarsRepository(database: DatabaseConnection): CalendarsRepository {
    function getPrivateCalendars(): AccessibleCalendar[] {
        return database
            .select({
                id: calendars.id,
                name: calendars.name,
                url: calendars.url,
                color: calendars.color,
                visible_to_public: calendars.visible_to_public,
                show_details_to_public: calendars.show_details_to_public,
                events_private: calendars.events_private,
                events_processed: calendars.events_processed,
            })
            .from(calendars)
            .all()
            .map(({ events_private, events_processed, ...calendar }) => ({
                ...calendar,
                events: parseEvents(events_private, events_processed),
            }));
    }

    function getPublicCalendars(): AccessibleCalendar[] {
        return database
            .select({
                id: calendars.id,
                name: calendars.name,
                color: calendars.color,
                visible_to_public: calendars.visible_to_public,
                show_details_to_public: calendars.show_details_to_public,
                events_public: calendars.events_public,
            })
            .from(calendars)
            .where(isPublic)
            .all()
            .map(({ events_public, ...calendar }) => ({
                ...calendar,
                events: parseEvents(events_public),
            }));
    }

    return {
        async getAll() {
            try {
                return database.select().from(calendars).all();
            } catch (error) {
                throw new DatabaseError("Failed to fetch calendars", { cause: error });
            }
        },

        async getSummaries() {
            try {
                return database
                    .select({
                        id: calendars.id,
                        name: calendars.name,
                        url: calendars.url,
                        color: calendars.color,
                        visible_to_public: calendars.visible_to_public,
                        show_details_to_public: calendars.show_details_to_public,
                        created_at: calendars.created_at,
                        updated_at: calendars.updated_at,
                    })
                    .from(calendars)
                    .all();
            } catch (error) {
                throw new DatabaseError("Failed to fetch calendars", { cause: error });
            }
        },

        async getAllForAccess(isAuthenticated) {
            try {
                return isAuthenticated ? getPrivateCalendars() : getPublicCalendars();
            } catch (error) {
                throw new DatabaseError("Failed to fetch calendars for access level", {
                    cause: error,
                });
            }
        },

        async getAccessVersion(isAuthenticated) {
            try {
                return database
                    .select({ id: calendars.id, updatedAt: calendars.updated_at })
                    .from(calendars)
                    .where(isAuthenticated ? undefined : isPublic)
                    .orderBy(asc(calendars.id))
                    .all()
                    .map(({ id, updatedAt }) => `${id}:${updatedAt || "missing"}`)
                    .join("|");
            } catch (error) {
                throw new DatabaseError("Failed to get calendar access version", { cause: error });
            }
        },

        async getById(id) {
            try {
                return database.select().from(calendars).where(eq(calendars.id, id)).get() ?? null;
            } catch (error) {
                throw new DatabaseError(`Failed to fetch calendar ${id}`, { cause: error });
            }
        },

        async getByUrl(url) {
            try {
                return (
                    database.select().from(calendars).where(eq(calendars.url, url)).get() ?? null
                );
            } catch (error) {
                throw new DatabaseError("Failed to fetch calendar by URL", { cause: error });
            }
        },

        async create({ name, url, color, ical_data, events_processed, ...privacy }) {
            try {
                return database
                    .insert(calendars)
                    .values({ name, url, color, ical_data, events_processed, ...toFlags(privacy) })
                    .returning()
                    .get();
            } catch (error) {
                throw writeError("Failed to create calendar", error);
            }
        },

        async update(id, changes) {
            try {
                return (
                    database
                        .update(calendars)
                        .set({ ...changes, ...toFlags(changes), updated_at: Date.now() })
                        .where(eq(calendars.id, id))
                        .returning()
                        .get() ?? null
                );
            } catch (error) {
                throw writeError(`Failed to update calendar ${id}`, error);
            }
        },

        async updateEventViews(id, views, privacy) {
            try {
                const updated = database
                    .update(calendars)
                    .set({ ...views, updated_at: Date.now() })
                    .where(
                        and(
                            eq(calendars.id, id),
                            eq(calendars.visible_to_public, Number(privacy.visible_to_public)),
                            eq(
                                calendars.show_details_to_public,
                                Number(privacy.show_details_to_public),
                            ),
                        ),
                    )
                    .returning({ id: calendars.id })
                    .get();
                return updated !== undefined;
            } catch (error) {
                throw new DatabaseError(`Failed to update calendar ${id} event views`, {
                    cause: error,
                });
            }
        },

        async delete(id) {
            try {
                return (
                    database.delete(calendars).where(eq(calendars.id, id)).returning().get() ?? null
                );
            } catch (error) {
                throw new DatabaseError(`Failed to delete calendar ${id}`, { cause: error });
            }
        },
    };
}

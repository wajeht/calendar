import type { Configuration } from "../config.js";
import type { Calendar } from "../db/schema.js";
import {
    CalendarFetchError,
    errorMessage,
    ICalParseError,
    NotFoundError,
    TimeoutError,
} from "../errors.js";
import type { Logger } from "../logger.js";
import type { CalendarChanges, CalendarsRepository, NewCalendar } from "./calendars.repository.js";
import { randomColor, stripHtml, type ImportedCalendar } from "./calendars.schema.js";
import { createEventViews, type EventViews } from "./event-views.js";
import { combineCalendars, parseCalendar, type CalendarEvent } from "./ical.js";

const refreshConcurrency = 4;

export interface RefreshedCalendar extends EventViews {
    rawData: string;
    events: CalendarEvent[];
}

export type RefreshResult =
    | ({ success: true; calendarId: number } & RefreshedCalendar)
    | { success: false; calendarId: number; message: string };

export interface RefreshSummary {
    total: number;
    successful: number;
    failed: number;
    results: RefreshResult[];
}

export interface ImportSummary {
    imported: number;
    skipped: number;
    errors: { calendar: unknown; message: string }[];
}

export interface CalendarExport {
    calendars: Pick<
        Calendar,
        "name" | "url" | "color" | "visible_to_public" | "show_details_to_public"
    >[];
    exportedAt: string;
    version: string;
}

export interface CalendarsService {
    /** Downloads the events in the background, so the new calendar does not have them yet. */
    create(calendar: NewCalendar): Promise<Calendar>;
    update(id: number, changes: CalendarChanges): Promise<Calendar | null>;
    exportCalendars(): Promise<CalendarExport>;
    importCalendars(calendars: ImportedCalendar[]): Promise<ImportSummary>;
    refresh(id: number, url: string): Promise<RefreshedCalendar>;
    refreshAll(): Promise<RefreshSummary>;
    /** Returns one iCalendar file with the events of all these calendars. */
    createFeed(calendars: Pick<Calendar, "ical_data">[]): string;
}

interface CalendarsServiceDependencies {
    repository: CalendarsRepository;
    logger: Logger;
    timeouts: Pick<Configuration["timeouts"], "calendarFetch">;
    now?: () => Date;
}

export function createCalendarsService({
    repository,
    logger,
    timeouts,
    now = () => new Date(),
}: CalendarsServiceDependencies): CalendarsService {
    const pendingRefreshes = new Map<number, { rerun: boolean }>();

    /** A refresh that is still running starts again afterwards, because the URL can be new. */
    function queueRefresh(id: number): void {
        const pending = pendingRefreshes.get(id);
        if (pending) {
            pending.rerun = true;
            return;
        }

        const state = { rerun: false };
        pendingRefreshes.set(id, state);
        setImmediate(async () => {
            try {
                const calendar = await repository.getById(id);
                if (calendar) await refresh(calendar.id, calendar.url);
            } catch (error) {
                logger.error("background calendar refresh failed", {
                    calendar_id: id,
                    error: errorMessage(error),
                });
            } finally {
                pendingRefreshes.delete(id);
                if (state.rerun) queueRefresh(id);
            }
        });
    }

    async function download(url: string): Promise<string> {
        const downloadUrl = url.replace(/^webcal:\/\//, "https://");
        const start = Date.now();
        logger.set({ url_host: new URL(downloadUrl).host });

        try {
            const response = await fetch(downloadUrl, {
                headers: {
                    "User-Agent": "Calendar-App/1.0",
                    Accept: "text/calendar, application/calendar, text/plain",
                },
                signal: AbortSignal.timeout(timeouts.calendarFetch),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);

            const icalData = await response.text();
            logger.set({ response_status: response.status, response_bytes: icalData.length });
            return icalData;
        } catch (error) {
            if (error instanceof Error && error.name === "TimeoutError") {
                throw new TimeoutError(
                    `Request timeout after ${timeouts.calendarFetch}ms for ${url}`,
                    { cause: error },
                );
            }
            throw new CalendarFetchError(
                `Failed to fetch iCal data from ${url}: ${errorMessage(error)}`,
                { cause: error },
            );
        } finally {
            logger.set({ fetch_ms: Date.now() - start });
        }
    }

    function parse(icalData: string): CalendarEvent[] {
        try {
            const { events, failures, summary } = parseCalendar(icalData, now());
            for (const failure of failures) logger.warn("event parse error", { ...failure });
            logger.set(summary);
            return events;
        } catch (error) {
            throw new ICalParseError(`Failed to parse iCal data: ${errorMessage(error)}`, {
                cause: error,
            });
        }
    }

    /** Tries again when someone changes the privacy settings at the same time. */
    async function storeEvents(
        id: number,
        rawData: string,
        events: CalendarEvent[],
    ): Promise<EventViews> {
        for (;;) {
            const calendar = await repository.getById(id);
            if (!calendar) throw new NotFoundError(`Calendar ${id}`);
            logger.set({
                calendar_name: calendar.name,
                visible_to_public: calendar.visible_to_public,
            });

            const views = createEventViews(events, calendar);
            const stored = await repository.updateEventViews(
                id,
                {
                    ical_data: rawData,
                    events_processed: JSON.stringify(events),
                    events_public: JSON.stringify(views.publicEvents),
                    events_private: JSON.stringify(views.authenticatedEvents),
                },
                calendar,
            );
            if (stored) return views;
        }
    }

    async function refresh(id: number, url: string): Promise<RefreshedCalendar> {
        const start = Date.now();

        return logger.withContext({ calendar_id: id }, async () => {
            try {
                const rawData = await download(url);
                const events = parse(rawData);
                const views = await storeEvents(id, rawData, events);

                logger.info("calendar sync complete", {
                    total_events: events.length,
                    public_events: views.publicEvents.length,
                    private_events: views.authenticatedEvents.length,
                    duration_ms: Date.now() - start,
                    success: true,
                });
                return { rawData, events, ...views };
            } catch (error) {
                logger.error("calendar sync failed", {
                    error: errorMessage(error),
                    error_type: error instanceof Error ? error.name : typeof error,
                    duration_ms: Date.now() - start,
                    success: false,
                });
                throw error;
            }
        });
    }

    function parseStoredEvents({
        id,
        events_processed,
    }: Pick<Calendar, "id" | "events_processed">): CalendarEvent[] {
        if (!events_processed) return [];
        try {
            const events: unknown = JSON.parse(events_processed);
            if (!Array.isArray(events)) throw new TypeError("Stored events must be an array");
            return events;
        } catch (error) {
            logger.warn("stored calendar events invalid", {
                calendar_id: id,
                error: errorMessage(error),
            });
            return [];
        }
    }

    return {
        async create(calendar) {
            const created = await repository.create(calendar);
            queueRefresh(created.id);
            return created;
        },

        async update(id, changes) {
            const changesPrivacy =
                changes.visible_to_public !== undefined ||
                changes.show_details_to_public !== undefined;
            let publicEvents: string | undefined;

            if (changesPrivacy) {
                const calendar = await repository.getById(id);
                if (!calendar) return null;
                const views = createEventViews(parseStoredEvents(calendar), {
                    visible_to_public: changes.visible_to_public ?? calendar.visible_to_public,
                    show_details_to_public:
                        changes.show_details_to_public ?? calendar.show_details_to_public,
                });
                publicEvents = JSON.stringify(views.publicEvents);
            }

            const updated = await repository.update(id, {
                ...changes,
                ...(publicEvents && { events_public: publicEvents }),
            });
            if (updated && changes.url !== undefined) queueRefresh(id);
            return updated;
        },

        async exportCalendars() {
            const calendars = await repository.getSummaries();
            logger.info("exported calendars", { count: calendars.length });
            return {
                calendars: calendars.map(
                    ({ name, url, color, visible_to_public, show_details_to_public }) => ({
                        name,
                        url,
                        color,
                        visible_to_public,
                        show_details_to_public,
                    }),
                ),
                exportedAt: new Date().toISOString(),
                version: "1.0",
            };
        },

        async importCalendars(calendars) {
            const summary: ImportSummary = { imported: 0, skipped: 0, errors: [] };

            for (const calendar of calendars) {
                const reject = (message: string) => summary.errors.push({ calendar, message });
                try {
                    if (!calendar.name || !calendar.url) {
                        reject("Name and URL are required");
                        continue;
                    }
                    if (await repository.getByUrl(calendar.url)) {
                        summary.skipped++;
                        continue;
                    }
                    const name = stripHtml(calendar.name);
                    if (!name) {
                        reject("Calendar name cannot be empty after sanitization");
                        continue;
                    }

                    const created = await repository.create({
                        name,
                        url: calendar.url,
                        color: calendar.color || randomColor(),
                        visible_to_public: calendar.visible_to_public ?? true,
                        show_details_to_public: calendar.show_details_to_public ?? true,
                    });
                    queueRefresh(created.id);
                    summary.imported++;
                } catch (error) {
                    reject(errorMessage(error));
                }
            }

            logger.info("calendar import completed", {
                imported: summary.imported,
                skipped: summary.skipped,
                errors: summary.errors.length,
            });
            return summary;
        },

        refresh,

        async refreshAll() {
            const start = Date.now();
            const calendars = await repository.getSummaries();
            const results: RefreshResult[] = [];
            const queue = calendars.entries();

            async function refreshNext(): Promise<void> {
                for (const [index, { id, url }] of queue) {
                    try {
                        results[index] = {
                            success: true,
                            calendarId: id,
                            ...(await refresh(id, url)),
                        };
                    } catch (error) {
                        results[index] = {
                            success: false,
                            calendarId: id,
                            message: errorMessage(error),
                        };
                    }
                }
            }
            await Promise.all(Array.from({ length: refreshConcurrency }, refreshNext));

            const successful = results.filter((result) => result.success).length;
            const failed = results.length - successful;
            logger.info("batch calendar sync complete", {
                total_calendars: calendars.length,
                successful,
                failed,
                total_events: results.reduce(
                    (total, result) => total + (result.success ? result.events.length : 0),
                    0,
                ),
                duration_ms: Date.now() - start,
                calendars_processed: calendars.map(({ name }) => name),
            });
            return { total: calendars.length, successful, failed, results };
        },

        createFeed: (calendars) =>
            combineCalendars(calendars.flatMap(({ ical_data }) => ical_data || [])),
    };
}

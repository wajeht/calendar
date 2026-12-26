import ICAL from "ical.js";

import { errorMessage } from "../errors.js";

type Component = InstanceType<typeof ICAL.Component>;
type IcalEvent = InstanceType<typeof ICAL.Event>;
type Property = InstanceType<typeof ICAL.Property>;
type Time = InstanceType<typeof ICAL.Time>;
type OccurrenceDetails = ReturnType<IcalEvent["getOccurrenceDetails"]>;

export interface Organizer {
    name: string;
    email: string;
}

export interface Attendee extends Organizer {
    role: string;
    status: string;
    type: string;
}

export interface CalendarEvent {
    uid: string;
    title: string;
    description: string;
    location: string;
    /** A date for all-day events, local time without an offset for floating times, or UTC. */
    start: string;
    end?: string;
    allDay: boolean;
    organizer: Organizer | null;
    attendees: Attendee[] | null;
    created: string | null;
    lastModified: string | null;
    dtStamp: string | null;
    status: string | null;
    transparency: string | null;
    sequence: string | number | null;
    url: string | null;
}

type EventDetails = Omit<CalendarEvent, "start" | "end">;

export interface ParsedCalendar {
    events: CalendarEvent[];
    /** Counts for the log. */
    summary: Record<string, number>;
    failures: { uid: string | null; error: string }[];
}

interface EventExceptions {
    components: Component[];
    byRecurrenceId: Map<string, Component>;
}

interface ExpandedEvent {
    events: CalendarEvent[];
    cancelled: number;
    windowed: boolean;
    capped: boolean;
}

const day = 24 * 60 * 60 * 1000;
const maximumOccurrences = 365;
const maximumPastOccurrences = 100;
const maximumUpcomingOccurrences = maximumOccurrences - maximumPastOccurrences;
const maximumIterations = 10_000;
const pastWindow = 365 * day;
const futureWindow = 2 * 365 * day;

function formatTime(time: Time): string {
    if (time.isDate) return time.toJSDate().toISOString().slice(0, 10);

    // Floating times have no timezone, so they keep their original values.
    if (!time.zone || time.zone.tzid === "floating") {
        const pad = (value: number) => String(value).padStart(2, "0");
        const date = `${time.year}-${pad(time.month)}-${pad(time.day)}`;
        return `${date}T${pad(time.hour)}:${pad(time.minute)}:${pad(time.second)}`;
    }

    return time.toJSDate().toISOString();
}

function getText(component: Component, name: string): string | null {
    const value = component.getFirstPropertyValue(name);
    return value === null ? null : String(value);
}

function getTime(component: Component, name: string): Time | null {
    const value = component.getFirstPropertyValue(name);
    return value instanceof ICAL.Time ? value : null;
}

function getTimestamp(component: Component, name: string): string | null {
    return getTime(component, name)?.toJSDate().toISOString() ?? null;
}

function parseOrganizer(property: Property): Organizer {
    return {
        name: property.getFirstParameter("cn") || "",
        email: String(property.getFirstValue() ?? "").replace("mailto:", ""),
    };
}

function parseAttendee(property: Property): Attendee {
    return {
        ...parseOrganizer(property),
        role: property.getFirstParameter("role") || "",
        status: property.getFirstParameter("partstat") || "",
        type: property.getFirstParameter("cutype") || "",
    };
}

function getDetails({ component, uid, summary, description, location }: IcalEvent): EventDetails {
    const organizer = component.getFirstProperty("organizer");
    const sequence = component.getFirstPropertyValue("sequence");
    return {
        uid,
        title: summary || "Untitled Event",
        description: description || "",
        location: location || "",
        allDay: getTime(component, "dtstart")?.isDate ?? false,
        organizer: organizer && parseOrganizer(organizer),
        attendees: component.getAllProperties("attendee").map(parseAttendee),
        created: getTimestamp(component, "created"),
        lastModified: getTimestamp(component, "last-modified"),
        dtStamp: getTimestamp(component, "dtstamp"),
        status: getText(component, "status"),
        transparency: getText(component, "transp"),
        sequence: typeof sequence === "number" ? sequence : getText(component, "sequence"),
        url: getText(component, "url"),
    };
}

/** An exception only lists the properties it changes, so the others come from the series. */
function getOccurrenceEventDetails(series: IcalEvent, item: IcalEvent): EventDetails {
    const details = getDetails(series);
    if (item === series) return details;

    const changes = getDetails(item);
    const has = (name: string) => item.component.hasProperty(name);
    return {
        ...details,
        ...(has("summary") && { title: changes.title }),
        ...(has("description") && { description: changes.description }),
        ...(has("location") && { location: changes.location }),
        ...(has("organizer") && { organizer: changes.organizer }),
        ...(has("attendee") && { attendees: changes.attendees }),
        ...(has("created") && { created: changes.created }),
        ...(has("last-modified") && { lastModified: changes.lastModified }),
        ...(has("dtstamp") && { dtStamp: changes.dtStamp }),
        ...(has("status") && { status: changes.status }),
        ...(has("transp") && { transparency: changes.transparency }),
        ...(has("sequence") && { sequence: changes.sequence }),
        ...(has("url") && { url: changes.url }),
    };
}

function createSingleEvent(event: IcalEvent): CalendarEvent {
    return {
        ...getDetails(event),
        start: formatTime(event.startDate),
        ...(event.endDate && { end: formatTime(event.endDate) }),
    };
}

function getInheritedEnd(series: IcalEvent, start: Time): Time {
    const end = start.clone();
    end.addDuration(series.duration);
    return end;
}

function getOccurrenceEnd(series: IcalEvent, { item, startDate, endDate }: OccurrenceDetails) {
    const hasOwnEnd =
        item === series ||
        item.component.hasProperty("dtend") ||
        item.component.hasProperty("duration");
    return hasOwnEnd ? endDate : getInheritedEnd(series, startDate);
}

function createOccurrence(series: IcalEvent, details: OccurrenceDetails): CalendarEvent {
    const end = getOccurrenceEnd(series, details);
    return {
        ...getOccurrenceEventDetails(series, details.item),
        uid: `${series.uid}_${(details.recurrenceId ?? details.startDate).toString()}`,
        start: formatTime(details.startDate),
        ...(end && { end: formatTime(end) }),
        allDay: details.startDate.isDate,
    };
}

function toUtcKey(time: Time): string {
    return time.convertToZone(ICAL.Timezone.utcTimezone).toString();
}

function groupExceptions(components: Component[]): Map<string, EventExceptions> {
    const exceptionsByUid = new Map<string, EventExceptions>();

    for (const component of components) {
        const uid = getText(component, "uid");
        if (!uid || !component.hasProperty("recurrence-id")) continue;

        const exceptions = exceptionsByUid.getOrInsertComputed(uid, () => ({
            components: [],
            byRecurrenceId: new Map(),
        }));
        exceptions.components.push(component);

        const recurrenceId = getTime(component, "recurrence-id");
        if (!recurrenceId) continue;
        exceptions.byRecurrenceId.set(recurrenceId.toString(), component);
        if (recurrenceId.zone) exceptions.byRecurrenceId.set(toUtcKey(recurrenceId), component);
    }

    return exceptionsByUid;
}

function isCancelled(component: Component): boolean {
    return getText(component, "status")?.toUpperCase() === "CANCELLED";
}

function hasOnlyFiniteRules({ component }: IcalEvent): boolean {
    return component.getAllProperties("rrule").every((property) => {
        const rule = property.getFirstValue();
        return rule instanceof ICAL.Recur && rule.isFinite();
    });
}

/** Returns `null` for a cancelled occurrence. */
function getOccurrenceDetails(
    series: IcalEvent,
    occurrence: Time,
    exceptions: EventExceptions | undefined,
): OccurrenceDetails | null {
    const exception =
        exceptions?.byRecurrenceId.get(occurrence.toString()) ??
        exceptions?.byRecurrenceId.get(toUtcKey(occurrence));
    const hasStart = exception?.hasProperty("dtstart") ?? true;
    if (exception && !hasStart && isCancelled(exception)) return null;

    let details: OccurrenceDetails;
    try {
        details = series.getOccurrenceDetails(occurrence);
    } catch (error) {
        if (exception && isCancelled(exception)) return null;
        if (!exception || hasStart) throw error;

        // The exception only changes details, so the occurrence keeps the time of the series.
        const item = new ICAL.Event(exception);
        const recurrenceId = getTime(exception, "recurrence-id") ?? occurrence;
        return {
            recurrenceId,
            item,
            startDate: occurrence,
            endDate: getInheritedEnd(series, occurrence),
        };
    }
    return isCancelled(details.item.component) ? null : details;
}

/**
 * Lists the occurrences of a recurring event. A short series is complete. A long or endless series
 * only has the occurrences around the current time.
 */
function expandEvent(
    series: IcalEvent,
    exceptions: EventExceptions | undefined,
    now: number,
): ExpandedEvent {
    const windowStart = now - pastWindow;
    const windowEnd = now + futureWindow;
    const iterator = series.iterator();
    let completeSeries: CalendarEvent[] = [];
    const past: CalendarEvent[] = [];
    const upcoming: CalendarEvent[] = [];
    let windowed = !hasOnlyFiniteRules(series);
    let cancelled = 0;
    let iterations = 0;

    while (iterations < maximumIterations) {
        const next: Time | null | undefined = iterator.next();
        if (!next) break;

        iterations++;
        if (!windowed && iterations > maximumOccurrences) {
            completeSeries = [];
            windowed = true;
        }
        if (windowed && next.toJSDate().getTime() > windowEnd) break;

        const details = getOccurrenceDetails(series, next, exceptions);
        if (!details) {
            cancelled++;
            continue;
        }

        const occurrence = createOccurrence(series, details);
        const time = details.startDate.toJSDate().getTime();
        if (!windowed) completeSeries.push(occurrence);

        if (time >= windowStart && time < now) {
            past.push(occurrence);
            if (past.length > maximumPastOccurrences) past.shift();
        } else if (
            time >= now &&
            time <= windowEnd &&
            upcoming.length < maximumUpcomingOccurrences
        ) {
            upcoming.push(occurrence);
        }
        if (windowed && upcoming.length === maximumUpcomingOccurrences) break;
    }

    return {
        events: windowed ? [...past, ...upcoming] : completeSeries,
        cancelled,
        windowed,
        capped: iterations === maximumIterations,
    };
}

/** Lists the events of an iCalendar file. An event that is not valid does not stop the others. */
export function parseCalendar(icalData: string, now: Date): ParsedCalendar {
    const calendar = new ICAL.Component(ICAL.parse(icalData));
    const components = calendar.getAllSubcomponents("vevent");
    const exceptionsByUid = groupExceptions(components);
    const events: CalendarEvent[] = [];
    const failures: ParsedCalendar["failures"] = [];
    let recurringEvents = 0;
    let singleEvents = 0;
    let skippedExceptions = 0;
    let cancelledOccurrences = 0;
    let windowedRecurringEvents = 0;
    let cappedIterations = 0;

    for (const component of components) {
        if (component.hasProperty("recurrence-id")) {
            skippedExceptions++;
            continue;
        }

        const uid = getText(component, "uid");
        try {
            const exceptions = uid ? exceptionsByUid.get(uid) : undefined;
            const event = new ICAL.Event(component, {
                exceptions: exceptions?.components ?? [],
                strictExceptions: true,
            });

            if (!event.isRecurring()) {
                singleEvents++;
                events.push(createSingleEvent(event));
                continue;
            }

            recurringEvents++;
            const expanded = expandEvent(event, exceptions, now.getTime());
            events.push(...expanded.events);
            cancelledOccurrences += expanded.cancelled;
            windowedRecurringEvents += Number(expanded.windowed);
            cappedIterations += Number(expanded.capped);
        } catch (error) {
            failures.push({ uid, error: errorMessage(error) });
        }
    }

    return {
        events,
        failures,
        summary: {
            vevent_count: components.length,
            recurring_events: recurringEvents,
            single_events: singleEvents,
            skipped_exceptions: skippedExceptions,
            cancelled_occurrences: cancelledOccurrences,
            windowed_recurring_events: windowedRecurringEvents,
            capped_recurrence_iterations: cappedIterations,
            parse_errors: failures.length,
        },
    };
}

function extractBlocks(icalData: string, name: "VEVENT" | "VTIMEZONE"): string[] {
    const blocks: string[] = [];
    let block: string[] | null = null;

    for (const line of icalData.split(/\r?\n/)) {
        if (line === `BEGIN:${name}`) {
            block = [line];
        } else if (block) {
            block.push(line);
            if (line === `END:${name}`) {
                blocks.push(block.join("\r\n"));
                block = null;
            }
        }
    }

    return blocks;
}

/** Joins the original events and timezones of several iCalendar files into one file. */
export function combineCalendars(icalFiles: string[]): string {
    const timezones = new Set(icalFiles.flatMap((file) => extractBlocks(file, "VTIMEZONE")));
    const events = icalFiles.flatMap((file) => extractBlocks(file, "VEVENT"));

    return [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Calendar App//Combined Feed//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Combined Calendar Feed",
        ...timezones,
        ...events,
        "END:VCALENDAR",
    ].join("\r\n");
}

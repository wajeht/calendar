import type { CalendarEvent } from "./ical.js";
import type { CalendarPrivacy } from "./calendars.repository.js";

/** An event in the shape that FullCalendar expects. */
export interface EventView {
    title: string;
    start: string;
    end?: string;
    allDay: boolean;
    url?: string;
    extendedProps: Record<string, string | boolean>;
}

export interface EventViews {
    publicEvents: EventView[];
    authenticatedEvents: EventView[];
}

function describePeople({ organizer, attendees }: CalendarEvent): Record<string, string> {
    const names = attendees?.map(({ name }) => name).filter(Boolean) ?? [];
    const emails = attendees?.map(({ email }) => email).filter(Boolean) ?? [];
    return {
        ...(organizer?.name && { organizerName: organizer.name }),
        ...(organizer?.email && { organizerEmail: organizer.email }),
        ...(names.length > 0 && { attendeeNames: names.join(", ") }),
        ...(emails.length > 0 && { attendeeEmails: emails.join(", ") }),
        ...(attendees?.length && { attendeeCount: String(attendees.length) }),
    };
}

function toEventView(event: CalendarEvent, showDetails: boolean): EventView {
    return {
        title: event.title || (showDetails ? "Untitled Event" : ""),
        start: event.start,
        ...(event.end && { end: event.end }),
        allDay: event.allDay || false,
        ...(event.url && { url: event.url }),
        extendedProps: {
            description: event.description || "",
            location: event.location || "",
            uid: event.uid || "",
            duration: "",
            status: event.status || "",
            transparency: event.transparency || "",
            sequence: String(event.sequence ?? 0),
            ...(event.dtStamp && { dtStamp: event.dtStamp }),
            ...(event.created && { created: event.created }),
            ...(event.lastModified && { lastModified: event.lastModified }),
            ...describePeople(event),
            show_details_to_public: showDetails,
        },
    };
}

function removePrivateDetails(event: CalendarEvent, showTitle: boolean): CalendarEvent {
    return {
        ...event,
        title: showTitle ? event.title : "Private",
        description: "",
        location: "",
        organizer: null,
        attendees: null,
        url: null,
    };
}

/** Builds what signed-in users see, and what everyone else sees. */
export function createEventViews(events: CalendarEvent[], privacy: CalendarPrivacy): EventViews {
    const validEvents = events.filter((event) => event.start || event.title);
    const showDetails = Boolean(privacy.show_details_to_public);

    return {
        authenticatedEvents: validEvents.map((event) => toEventView(event, true)),
        publicEvents: privacy.visible_to_public
            ? validEvents.map((event) =>
                  toEventView(removePrivateDetails(event, showDetails), showDetails),
              )
            : [],
    };
}

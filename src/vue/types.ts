import type { UserContext } from "../auth/user-context.js";
import type { AccessibleCalendar } from "../calendars/calendars.repository.js";
import type { FeedSettings } from "../settings/feed-settings.js";

export type Theme = "light" | "dark" | "system";

/** What the event dialog can show. Private events leave most of it out. */
export interface EventDetails {
    uid?: string;
    location?: string;
    description?: string;
    status?: string;
    organizerName?: string;
    organizerEmail?: string;
    attendeeCount?: string;
    attendeeNames?: string;
    attendeeEmails?: string;
    transparency?: string;
    created?: string;
    lastModified?: string;
    show_details_to_public?: boolean;
}

/** An event from the server, or the same event after FullCalendar parsed its dates. */
export interface DisplayedEvent {
    title: string;
    start: Date | string | null;
    end?: Date | string | null;
    allDay: boolean;
    url?: string;
    extendedProps: EventDetails;
}

export interface CalendarEvent extends DisplayedEvent {
    start: string;
    end?: string;
}

export interface Calendar extends Omit<AccessibleCalendar, "events"> {
    events: CalendarEvent[];
}

export type CalendarSource = Pick<Calendar, "id" | "name" | "color">;

export interface CalendarForm {
    name: string;
    url: string;
    color: string;
    visible_to_public: boolean;
    show_details_to_public: boolean;
}

export interface Feed extends Omit<FeedSettings, "calendars"> {
    calendars: number[];
}

export interface AppData extends Omit<UserContext, "calendars" | "feedToken" | "notModified"> {
    calendars?: Calendar[];
    feedToken?: Feed;
    notModified?: boolean;
}

import type { SettingsRepository } from "./settings.repository.js";

export interface FeedSettings {
    token: string;
    feedUrl: string;
    /** The calendars in the feed. An empty list means all of them. */
    calendars: unknown[];
}

export interface FeedSettingsService {
    /** Returns `null` until someone creates a token. */
    get(): Promise<FeedSettings | null>;
    /** Creates a new token, so the previous feed URL stops working. */
    regenerateToken(): Promise<FeedSettings>;
    setCalendars(calendars: number[]): Promise<void>;
}

export function createFeedSettingsService(settings: SettingsRepository): FeedSettingsService {
    async function get(): Promise<FeedSettings | null> {
        const { feed_token, feed_calendars } = await settings.getMany([
            "feed_token",
            "feed_calendars",
        ]);
        if (!feed_token) return null;
        const token = String(feed_token);
        return {
            token,
            feedUrl: `/api/feed/${token}.ics`,
            calendars: Array.isArray(feed_calendars) ? feed_calendars : [],
        };
    }

    return {
        get,

        async regenerateToken() {
            const token = crypto.getRandomValues(new Uint8Array(48)).toHex();
            await settings.set("feed_token", token);
            const feed = await get();
            if (!feed) throw new Error("The feed token was not stored");
            return feed;
        },

        setCalendars: (calendars) => settings.set("feed_calendars", calendars),
    };
}

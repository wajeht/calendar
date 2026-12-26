import type { AccessibleCalendar, CalendarsRepository } from "../calendars/calendars.repository.js";
import type { CronService, CronStatus } from "../cron.js";
import type { FeedSettings } from "../settings/feed-settings.js";
import type { SettingsRepository } from "../settings/settings.repository.js";
import type { Captcha } from "./captcha.js";

/** What the client needs to start. */
export interface UserContext {
    isAuthenticated: boolean;
    isPasswordConfigured: boolean;
    access: "auth" | "public";
    version: string;
    cap: { enabled: boolean; apiEndpoint: string };
    cronSettings?: CronStatus;
    theme?: string;
    feedToken?: FeedSettings;
    /** Missing when the client already has this version. */
    calendars?: AccessibleCalendar[];
    notModified?: true;
}

export interface UserContextService {
    get(isAuthenticated: boolean, clientVersion?: string): Promise<UserContext>;
}

interface UserContextDependencies {
    calendars: CalendarsRepository;
    settings: SettingsRepository;
    feed: { get(): Promise<FeedSettings | null> };
    cron: Pick<CronService, "getStatus">;
    captcha: Captcha;
}

const maximumCacheSize = 8;
const publicSettings = ["app_password"];
const privateSettings = ["app_password", "theme", "feed_token", "feed_calendars", "cron_settings"];

export function createUserContextService({
    calendars,
    settings,
    feed,
    cron,
    captcha,
}: UserContextDependencies): UserContextService {
    const cache = new Map<string, UserContext>();

    async function getVersion(isAuthenticated: boolean): Promise<string> {
        const parts = [
            isAuthenticated ? "auth" : "public",
            await calendars.getAccessVersion(isAuthenticated),
            await settings.getVersion(isAuthenticated ? privateSettings : publicSettings),
            isAuthenticated ? JSON.stringify(cron.getStatus()) : "",
        ];
        const hash = new Bun.CryptoHasher("sha256").update(parts.join("\n")).digest("hex");
        return `ctx_${hash.slice(0, 24)}`;
    }

    async function getSettings(isAuthenticated: boolean, version: string): Promise<UserContext> {
        const { app_password, theme } = await settings.getMany(["app_password", "theme"]);
        const context: UserContext = {
            isAuthenticated,
            isPasswordConfigured: Boolean(app_password),
            access: isAuthenticated ? "auth" : "public",
            version,
            cap: { enabled: captcha.enabled, apiEndpoint: captcha.apiEndpoint },
        };
        if (!isAuthenticated) return context;

        const feedToken = await feed.get();
        return {
            ...context,
            cronSettings: cron.getStatus(),
            theme: typeof theme === "string" ? theme : "system",
            ...(feedToken && { feedToken }),
        };
    }

    return {
        async get(isAuthenticated, clientVersion) {
            const version = await getVersion(isAuthenticated);
            if (clientVersion === version) {
                return { ...(await getSettings(isAuthenticated, version)), notModified: true };
            }

            const cached = cache.get(version);
            if (cached) return cached;

            const context = {
                ...(await getSettings(isAuthenticated, version)),
                calendars: await calendars.getAllForAccess(isAuthenticated),
            };
            cache.set(version, context);
            const [oldest] = cache.keys();
            if (cache.size > maximumCacheSize && oldest) cache.delete(oldest);
            return context;
        },
    };
}

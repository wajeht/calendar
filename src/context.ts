import { createCaptcha, type Captcha } from "./auth/captcha.js";
import { createPasswords, type Passwords } from "./auth/password.js";
import { createSessionCookies, type SessionCookies } from "./auth/session.middleware.js";
import { createSessions, type Sessions } from "./auth/session.js";
import { createUserContextService, type UserContextService } from "./auth/user-context.js";
import {
    createCalendarsRepository,
    type CalendarsRepository,
} from "./calendars/calendars.repository.js";
import { createCalendarsService, type CalendarsService } from "./calendars/calendars.service.js";
import { createConfiguration, type Configuration } from "./config.js";
import { createCronService, type CronService } from "./cron.js";
import { createDatabase, type Database } from "./db/db.js";
import { createLogger, type Logger } from "./logger.js";
import { createFeedSettingsService, type FeedSettingsService } from "./settings/feed-settings.js";
import {
    createSettingsRepository,
    type SettingsRepository,
} from "./settings/settings.repository.js";

export interface AppContext {
    configuration: Configuration;
    logger: Logger;
    database: Database;
    settings: SettingsRepository;
    feedSettings: FeedSettingsService;
    calendarsRepository: CalendarsRepository;
    calendars: CalendarsService;
    cron: CronService;
    passwords: Passwords;
    sessions: Sessions;
    sessionCookies: SessionCookies;
    captcha: Captcha;
    userContext: UserContextService;
}

export function createContext(configuration: Configuration = createConfiguration()): AppContext {
    const logger = createLogger();
    const database = createDatabase(configuration.database.filename);
    const settings = createSettingsRepository(database.orm);
    const feedSettings = createFeedSettingsService(settings);
    const calendarsRepository = createCalendarsRepository(database.orm);
    const calendars = createCalendarsService({
        repository: calendarsRepository,
        logger,
        timeouts: configuration.timeouts,
    });
    const cron = createCronService({ calendars, settings, logger });
    const sessions = createSessions(configuration.auth);
    const captcha = createCaptcha(configuration);

    return {
        configuration,
        logger,
        database,
        settings,
        feedSettings,
        calendarsRepository,
        calendars,
        cron,
        passwords: createPasswords(configuration.app.env),
        sessions,
        sessionCookies: createSessionCookies(configuration, sessions),
        captcha,
        userContext: createUserContextService({
            calendars: calendarsRepository,
            settings,
            feed: feedSettings,
            cron,
            captcha,
        }),
    };
}

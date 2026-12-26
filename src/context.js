import {
    TimeoutError,
    NotFoundError,
    DatabaseError,
    ICalParseError,
    ValidationError,
    CalendarFetchError,
    ConfigurationError,
    AuthenticationError,
} from "./errors.js";
import ICAL from "ical.js";
import { createConfiguration } from "./config.js";
import { createDatabase } from "./db/db.js";
import { createCronService } from "./cron.js";
import { createUtils } from "./utils/utils.js";
import { createLogger } from "./utils/logger.js";
import { createValidators } from "./utils/validators.js";
import { createCalendarsRepository } from "./calendars/calendars.repository.js";
import { createSettingsRepository } from "./settings/settings.repository.js";
import { createAuthMiddleware } from "./api/auth/middleware.js";
import { createCalendarService } from "./api/calendar/service.js";

export function createContext(customConfig = {}) {
    if (customConfig && typeof customConfig !== "object") {
        throw new ConfigurationError("customConfig must be an object");
    }

    const config = createConfiguration();
    const finalConfig = {
        ...config,
        ...customConfig,
    };

    const icalLibrary = customConfig.ICAL || ICAL;

    const logger = createLogger("calendar");
    const db = createDatabase(finalConfig.database.filename);
    const errors = {
        TimeoutError,
        NotFoundError,
        DatabaseError,
        ICalParseError,
        ValidationError,
        CalendarFetchError,
        ConfigurationError,
        AuthenticationError,
    };
    const utils = createUtils({ logger, config: finalConfig, errors });
    const validators = createValidators({ errors, utils });
    const models = {
        calendar: createCalendarsRepository(db.orm),
        settings: createSettingsRepository(db.orm),
    };

    const middleware = {
        auth: createAuthMiddleware({ utils, errors, config: finalConfig }),
    };

    const services = {
        calendar: createCalendarService({
            logger,
            models,
            errors,
            utils,
            config: finalConfig,
            ICAL: icalLibrary,
        }),
    };

    services.cron = createCronService({
        logger,
        models,
        errors,
        services,
    });

    const context = {
        config: finalConfig,
        db,
        utils,
        logger,
        errors,
        models,
        services,
        middleware,
        validators,
    };

    return config.app.env === "test" ? context : Object.freeze(context);
}

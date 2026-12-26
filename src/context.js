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
import { createConfiguration } from "./config.js";
import { createDatabase } from "./db/db.js";
import { createCronService } from "./cron.js";
import { createUtils } from "./utils/utils.js";
import { createLogger } from "./logger.js";
import { createCaptcha } from "./auth/captcha.js";
import { createPasswords } from "./auth/password.js";
import { createSessions } from "./auth/session.js";
import { createValidators } from "./utils/validators.js";
import { createCalendarsRepository } from "./calendars/calendars.repository.js";
import { createSettingsRepository } from "./settings/settings.repository.js";
import { createAuthMiddleware } from "./api/auth/middleware.js";
import { createCalendarsService } from "./calendars/calendars.service.js";

export function createContext(customConfig = {}) {
    if (customConfig && typeof customConfig !== "object") {
        throw new ConfigurationError("customConfig must be an object");
    }

    const config = createConfiguration();
    const finalConfig = {
        ...config,
        ...customConfig,
    };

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
    const utils = createUtils();
    const sessions = createSessions(finalConfig.auth);
    const passwords = createPasswords(finalConfig.app.env);
    const captcha = createCaptcha(finalConfig);
    const validators = createValidators({ errors, utils });
    const models = {
        calendar: createCalendarsRepository(db.orm),
        settings: createSettingsRepository(db.orm),
    };

    const middleware = {
        auth: createAuthMiddleware({ sessions, captcha, errors, config: finalConfig }),
    };

    const services = {
        calendar: createCalendarsService({
            repository: models.calendar,
            logger,
            timeouts: finalConfig.timeouts,
        }),
    };

    services.cron = createCronService({
        calendars: services.calendar,
        settings: models.settings,
        logger,
    });

    const context = {
        config: finalConfig,
        db,
        utils,
        sessions,
        passwords,
        captcha,
        logger,
        errors,
        models,
        services,
        middleware,
        validators,
    };

    return config.app.env === "test" ? context : Object.freeze(context);
}

/** An error with a message that is safe to send to clients. */
export class AppError extends Error {
    readonly statusCode: 400 | 401 | 404 | 408 | 422 | 500 | 502 = 500;
}

export type FieldErrors = Record<string, string>;

export class ValidationError extends AppError {
    override readonly name = "ValidationError";
    override readonly statusCode = 400;
    readonly errors: FieldErrors;

    constructor(errors: FieldErrors, options?: ErrorOptions) {
        super(Object.values(errors)[0] ?? "Validation failed", options);
        this.errors = errors;
    }
}

export class AuthenticationError extends AppError {
    override readonly name = "AuthenticationError";
    override readonly statusCode = 401;

    constructor(message = "Access token required", options?: ErrorOptions) {
        super(message, options);
    }
}

export class NotFoundError extends AppError {
    override readonly name = "NotFoundError";
    override readonly statusCode = 404;

    constructor(resource = "Resource", options?: ErrorOptions) {
        super(`${resource} not found`, options);
    }
}

export class TimeoutError extends AppError {
    override readonly name = "TimeoutError";
    override readonly statusCode = 408;
}

export class ICalParseError extends AppError {
    override readonly name = "ICalParseError";
    override readonly statusCode = 422;
}

export class CalendarFetchError extends AppError {
    override readonly name = "CalendarFetchError";
    override readonly statusCode = 502;
}

/** The message can describe the database, so clients only see it in development. */
export class DatabaseError extends Error {
    override readonly name = "DatabaseError";
}

/** The message can describe the setup, so clients only see it in development. */
export class ConfigurationError extends Error {
    override readonly name = "ConfigurationError";
}

export function errorMessage(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause);
}

/** Drizzle can wrap an SQLite error, so this also looks at the causes. */
export function hasErrorCode(cause: unknown, code: string): boolean {
    if (!(cause instanceof Error)) return false;
    return ("code" in cause && cause.code === code) || hasErrorCode(cause.cause, code);
}

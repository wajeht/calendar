import type { FieldErrors } from "../../errors.js";

export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Shows the errors of the fields that the form has, and ignores the others. */
export function showFieldErrors(fields: FieldErrors, errors: FieldErrors | null): void {
    for (const [field, message] of Object.entries(errors ?? {})) {
        if (Object.hasOwn(fields, field)) fields[field] = message;
    }
}

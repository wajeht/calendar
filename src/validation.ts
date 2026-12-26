import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import { ValidationError } from "./errors.js";

export const jsonObject = { error: "Request body must be a valid JSON object" };

/** Reports the first problem of each field. */
export function toValidationError({ issues }: z.core.$ZodError): ValidationError {
    const errors: Record<string, string> = {};
    for (const { path, message } of issues) errors[String(path[0] ?? "body")] ??= message;
    return new ValidationError(errors);
}

export function validateJson<Schema extends z.ZodType>(schema: Schema) {
    return zValidator("json", schema, (result) => {
        if (!result.success) throw toValidationError(result.error);
    });
}

const idSchema = z.object({ id: z.coerce.number({ error: "Invalid ID" }).int().positive() });

export const validateId = zValidator("param", idSchema, (result) => {
    if (!result.success) throw new ValidationError({ id: "Invalid ID" });
});

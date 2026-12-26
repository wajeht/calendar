import { z } from "zod";

import { jsonObject } from "../validation.js";
import { isPasswordTooLong } from "./password.js";

function required(message: string) {
    return z.string({ error: message }).min(1, message);
}

function newPassword(requiredMessage: string, lengthMessage: string) {
    return required(requiredMessage)
        .min(8, lengthMessage)
        .refine((password) => !isPasswordTooLong(password), {
            error: "Password is too long (maximum 72 bytes when UTF-8 encoded)",
        });
}

const confirmPassword = required("Password confirmation is required");
const mismatch = { path: ["confirmPassword"], error: "Passwords do not match" };

export const loginSchema = z.object(
    {
        password: required("Password is required"),
        capToken: z.string().optional().catch(undefined),
    },
    jsonObject,
);

export const setupPasswordSchema = z
    .object(
        {
            password: newPassword(
                "Password is required",
                "Password must be at least 8 characters long",
            ),
            confirmPassword,
        },
        jsonObject,
    )
    .refine((body) => body.password === body.confirmPassword, mismatch);

export const changePasswordSchema = z
    .object(
        {
            currentPassword: required("Current password is required"),
            newPassword: newPassword(
                "New password is required",
                "New password must be at least 8 characters long",
            ),
            confirmPassword,
        },
        jsonObject,
    )
    .refine((body) => body.newPassword === body.confirmPassword, mismatch);

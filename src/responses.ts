import type { FieldErrors } from "./errors.js";

export interface ApiResponse<Data> {
    success: boolean;
    message: string;
    errors: FieldErrors | null;
    data: Data;
}

export function success(message: string): ApiResponse<null>;
export function success<Data>(message: string, data: Data): ApiResponse<Data>;
export function success(message: string, data: unknown = null): ApiResponse<unknown> {
    return { success: true, message, errors: null, data };
}

export function failure(message: string, errors: FieldErrors | null = null): ApiResponse<null> {
    return { success: false, message, errors, data: null };
}

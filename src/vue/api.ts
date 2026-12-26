import type {
    CalendarExport,
    ImportSummary,
    RefreshSummary,
} from "../calendars/calendars.service.js";
import type { CronStatus } from "../cron.js";
import type { Calendar as StoredCalendar } from "../db/schema.js";
import type { ApiResponse } from "../responses.js";
import type { AppData, CalendarForm, Feed, Theme } from "./types.js";

type QueryParameters = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    body?: string;
    headers?: Record<string, string>;
    params?: QueryParameters;
    signal?: AbortSignal;
    timeoutMs?: number;
    credentials?: RequestCredentials;
}

export type ApiResult<Data> = { status: number } & (
    (ApiResponse<Data> & { success: true }) | (ApiResponse<null> & { success: false })
);

function buildURL(input: string, params?: QueryParameters): string {
    const url = new URL(input, window.location.origin);
    if (params) {
        Object.entries(params).forEach(([key, value]) => {
            if (value === undefined || value === null) return;
            url.searchParams.set(key, String(value));
        });
    }
    return url.toString();
}

async function request<Data = null>(
    url: string,
    options: RequestOptions = {},
): Promise<ApiResult<Data>> {
    const {
        method = "GET",
        body: requestBody,
        headers = {},
        params,
        signal,
        timeoutMs = 15000,
        credentials = "include",
    } = options;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const shouldSendJSON = requestBody != null && /^(POST|PUT|PATCH)$/i.test(method);

    const urlWithParams = buildURL(url, params);

    const response = await fetch(urlWithParams, {
        method,
        credentials,
        headers: {
            ...(shouldSendJSON ? { "Content-Type": "application/json" } : {}),
            ...headers,
        },
        body: shouldSendJSON ? requestBody : undefined,
        signal: controller.signal,
    }).catch((err: unknown) => {
        clearTimeout(timer);
        throw err;
    });

    clearTimeout(timer);

    const contentType = response.headers.get("content-type") || "";
    const isJSON = contentType.includes("application/json");

    let parsed: unknown = null;
    if (response.status !== 204) {
        try {
            parsed = isJSON ? await response.json() : await response.text();
        } catch {
            parsed = null;
        }
    }
    const body: Partial<ApiResponse<unknown>> | null =
        isJSON && parsed && typeof parsed === "object" ? parsed : null;

    if (response.ok) {
        if (body && "success" in body) {
            return { ...body, status: response.status } as ApiResult<Data>;
        }
        return {
            success: true,
            message: "",
            errors: null,
            data: parsed as Data,
            status: response.status,
        };
    }

    return {
        success: false,
        message: body?.message || response.statusText || "Request failed",
        errors: body?.errors || null,
        data: null,
        status: response.status,
    };
}

export const api = {
    auth: {
        async me(options: { version?: string | null } = {}) {
            return request<AppData>("/api/auth/me", {
                params: {
                    version: options.version,
                },
            });
        },

        async login(password: string, capToken?: string) {
            return request("/api/auth", {
                method: "POST",
                body: JSON.stringify({ password, capToken }),
            });
        },

        async logout() {
            return request("/api/auth/logout", {
                method: "POST",
            });
        },

        async setupPassword(password: string, confirmPassword: string) {
            return request("/api/auth/password", {
                method: "POST",
                body: JSON.stringify({ password, confirmPassword }),
            });
        },

        async changePassword(
            currentPassword: string,
            newPassword: string,
            confirmPassword: string,
        ) {
            return request("/api/auth/password", {
                method: "PUT",
                body: JSON.stringify({
                    currentPassword,
                    newPassword,
                    confirmPassword,
                }),
            });
        },
    },

    calendar: {
        async create(calendar: CalendarForm) {
            return request<StoredCalendar>("/api/calendars", {
                method: "POST",
                body: JSON.stringify({
                    name: calendar.name,
                    url: calendar.url,
                    color: calendar.color,
                    visible_to_public: calendar.visible_to_public,
                    show_details_to_public: calendar.show_details_to_public,
                }),
            });
        },

        async update(calendarId: number, calendar: CalendarForm) {
            return request<StoredCalendar>(`/api/calendars/${calendarId}`, {
                method: "PUT",
                body: JSON.stringify({
                    name: calendar.name,
                    url: calendar.url,
                    color: calendar.color,
                    visible_to_public: calendar.visible_to_public,
                    show_details_to_public: calendar.show_details_to_public,
                }),
            });
        },

        async delete(calendarId: number) {
            return request(`/api/calendars/${calendarId}`, {
                method: "DELETE",
            });
        },

        async import(calendars: unknown[]) {
            return request<ImportSummary>("/api/calendars/import", {
                method: "POST",
                body: JSON.stringify({ calendars }),
            });
        },

        async export() {
            return request<CalendarExport>("/api/calendars/export");
        },

        async refresh() {
            return request<RefreshSummary>("/api/calendars/refresh", {
                method: "POST",
                timeoutMs: 120000,
            });
        },
    },

    settings: {
        async getCronSettings() {
            return request<CronStatus>("/api/settings/cron");
        },

        async updateCronSettings(enabled: boolean, schedule: string) {
            return request<CronStatus>("/api/settings/cron", {
                method: "PUT",
                body: JSON.stringify({ enabled, schedule }),
            });
        },

        async updateTheme(theme: Theme) {
            return request<{ theme: Theme }>("/api/settings/theme", {
                method: "PUT",
                body: JSON.stringify({ theme }),
            });
        },

        async regenerateFeedToken() {
            return request<Feed>("/api/settings/feed-token/regenerate", {
                method: "POST",
            });
        },

        async updateFeedCalendars(calendarIds: number[]) {
            return request<{ calendars: number[] }>("/api/settings/feed-token/calendars", {
                method: "PUT",
                body: JSON.stringify({ calendars: calendarIds }),
            });
        },
    },
};

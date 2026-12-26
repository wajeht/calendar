import { afterAll, beforeAll, mock, type Mock } from "bun:test";

import { createApp, type AppType } from "../app.js";
import { createConfiguration } from "../config.js";
import { createContext, type AppContext } from "../context.js";
import { calendars } from "../db/schema.js";

export const testPassword = "test-password";

const emptyCalendar = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Empty Calendar//EN
END:VCALENDAR`;

export interface TestResponse {
    status: number;
    headers: Headers;
    cookies: string[];
    text: string;
    // oxlint-disable-next-line typescript/no-explicit-any -- Tests check the shape themselves.
    body: any;
}

export interface TestServer {
    context: AppContext;
    app: AppType;
    get(path: string, headers?: Record<string, string>): Promise<TestResponse>;
    post(path: string, body?: unknown): Promise<TestResponse>;
    put(path: string, body?: unknown): Promise<TestResponse>;
    delete(path: string): Promise<TestResponse>;
    /** Returns the session token. */
    login(password?: string): Promise<string>;
    logout(): Promise<void>;
    cleanDatabase(): void;
}

type Fetch = (url: string, options?: RequestInit) => Promise<Response>;

/** Replaces `fetch` for the calendars that the server downloads. */
export function mockFetch(implementation: Fetch): Mock<Fetch> {
    const fetchMock = mock(implementation);
    globalThis.fetch = Object.assign(fetchMock, { preconnect: () => {} }) as typeof fetch;
    return fetchMock;
}

/** Lets the background work of the server finish. */
export async function flushBackgroundWork(): Promise<void> {
    for (let turn = 0; turn < 5; turn++) await Bun.sleep(0);
}

async function readResponse(response: Response): Promise<TestResponse> {
    const text = await response.text();
    const isJson = response.headers.get("content-type")?.includes("application/json");
    return {
        status: response.status,
        headers: response.headers,
        cookies: response.headers.getSetCookie(),
        text,
        body: isJson ? JSON.parse(text) : null,
    };
}

/** Sends requests to the app without a network, and keeps cookies like a browser does. */
export async function createTestServer(): Promise<TestServer> {
    const context = createContext(createConfiguration({ APP_ENV: "test" }));
    const app = createApp(context);
    const cookies = new Bun.CookieMap();

    // New calendars download their events in the background, and tests must not use the network.
    mockFetch(async () => new Response(emptyCalendar));
    await context.settings.set("app_password", await context.passwords.hash(testPassword));

    async function send(
        method: string,
        path: string,
        body?: unknown,
        headers: Record<string, string> = {},
    ): Promise<TestResponse> {
        const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
        const response = await app.request(path, {
            method,
            headers: {
                ...(cookie && { cookie }),
                ...(body !== undefined && { "content-type": "application/json" }),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        for (const header of response.headers.getSetCookie()) {
            const { name, value, maxAge } = Bun.Cookie.parse(header);
            if (maxAge === 0) cookies.delete(name);
            else cookies.set(name, value);
        }
        return readResponse(response);
    }

    return {
        context,
        app,
        get: (path, headers) => send("GET", path, undefined, headers),
        post: (path, body) => send("POST", path, body),
        put: (path, body) => send("PUT", path, body),
        delete: (path) => send("DELETE", path),
        async login(password = testPassword) {
            const { status } = await send("POST", "/api/auth", { password });
            if (status !== 200) throw new Error(`Login failed: ${status}`);
            return cookies.get("session_token") ?? "";
        },
        async logout() {
            await send("POST", "/api/auth/logout");
        },
        cleanDatabase() {
            context.database.orm.delete(calendars).run();
        },
    };
}

/** Creates one server for all tests of the current `describe` block. */
export function setupTestServer({ authenticated = false } = {}): TestServer {
    const server = {} as TestServer;

    beforeAll(async () => {
        Object.assign(server, await createTestServer());
        if (authenticated) await server.login();
    });
    afterAll(() => server.context.database.close());

    return server;
}

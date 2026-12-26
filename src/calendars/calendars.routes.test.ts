import { describe, it, beforeAll, expect } from "bun:test";

import { flushBackgroundWork, mockFetch, setupTestServer } from "../test/test-server.js";

describe("Calendar", () => {
    const server = setupTestServer({ authenticated: true });

    describe("GET /api/calendars", () => {
        it("should get calendars list regardless of auth status", async () => {
            let response = await server.get("/api/calendars");
            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(response.body.errors).toBe(null);
            expect(Array.isArray(response.body.data)).toBe(true);

            await server.logout();
            response = await server.get("/api/calendars");
            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(response.body.errors).toBe(null);
            expect(Array.isArray(response.body.data)).toBe(true);

            await server.login();
        });
    });

    describe("POST /api/calendars", () => {
        it("should create a new calendar", async () => {
            const calendarData = {
                name: "Test Calendar",
                url: "https://calendar.google.com/calendar/ical/test@gmail.com/public/basic.ics",
                color: "#ff0000",
            };

            const response = await server.post("/api/calendars", calendarData);

            expect(response.status).toBe(201);
            expect(response.body.success).toBe(true);
            expect(response.body.errors).toBe(null);
            expect(response.body.data.name).toBe("Test Calendar");
            expect(response.body.data.url).toBe(calendarData.url);
            expect(response.body.data.color).toBe("#ff0000");
            expect(typeof response.body.data.id).toBe("number");
            expect(response.body.data.id).toBeGreaterThan(0);
        });

        it("should reject calendar with missing name", async () => {
            const calendarData = {
                url: "https://calendar.google.com/calendar/ical/test2@gmail.com/public/basic.ics",
            };

            const response = await server.post("/api/calendars", calendarData);

            expect(response.status).toBe(400);
            expect(response.body.message).toBeTruthy();
        });

        it("should reject calendar with invalid URL", async () => {
            const calendarData = {
                name: "Invalid URL Calendar",
                url: "not-a-valid-url",
            };

            const response = await server.post("/api/calendars", calendarData);

            expect(response.status).toBe(400);
            expect(response.body.message).toBeTruthy();
        });

        it("should report every invalid field", async () => {
            const response = await server.post("/api/calendars", {
                name: "  ",
                url: "ftp://example.com/calendar.ics",
                color: "red",
                visible_to_public: "yes",
            });

            expect(response.status).toBe(400);
            expect(response.body.errors).toEqual({
                name: "Calendar name is required",
                url: "Invalid calendar URL format. Supported protocols: http://, https://, webcal://",
                color: "Color must be a valid hex color (e.g., #447dfc)",
                visible_to_public: "visible_to_public must be a boolean value or 0/1",
            });
        });

        it("should remove HTML from the name and ignore unknown fields", async () => {
            const response = await server.post("/api/calendars", {
                name: " <b>Holidays</b> ",
                url: "https://example.com/holidays.ics",
                color: "",
                ical_data: "BEGIN:VCALENDAR",
            });

            expect(response.status).toBe(201);
            expect(response.body.data).toMatchObject({ name: "Holidays", ical_data: null });
            expect(response.body.data.color).toMatch(/^#[0-9a-f]{6}$/);

            const { id } = response.body.data;
            const empty = await server.put(`/api/calendars/${id}`, { events: [] });
            expect(empty.body.errors).toEqual({
                general: "At least one field must be provided for update",
            });
        });

        it("should reject duplicate calendar URL", async () => {
            const calendarData = {
                name: "Duplicate Calendar",
                url: "https://calendar.google.com/calendar/ical/test@gmail.com/public/basic.ics",
            };

            const response = await server.post("/api/calendars", calendarData);

            expect(response.status).toBe(400);
            expect(response.body.message).toBeTruthy();
            expect(response.body.message.includes("already exists")).toBeTruthy();
        });

        it("should require authentication", async () => {
            await server.logout();

            const calendarData = {
                name: "Unauthorized Calendar",
                url: "https://calendar.google.com/calendar/ical/unauthorized@gmail.com/public/basic.ics",
            };

            const response = await server.post("/api/calendars", calendarData);

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("GET /api/calendars/:id", () => {
        let calendarId: number;

        beforeAll(async () => {
            const calendar = await server.context.calendarsRepository.create({
                name: "Get Test Calendar",
                url: "https://calendar.google.com/calendar/ical/get-test@gmail.com/public/basic.ics",
            });
            calendarId = calendar.id;
        });

        it("should get calendar by ID", async () => {
            const response = await server.get(`/api/calendars/${calendarId}`);
            const data = response.body;

            expect(response.status).toBe(200);
            expect(data.success).toBe(true);
            expect(data.data.id).toBe(calendarId);
            expect(data.data.name).toBe("Get Test Calendar");
        });

        it("should return 404 for non-existent calendar", async () => {
            const response = await server.get("/api/calendars/99999");

            expect(response.status).toBe(404);
        });

        it("should require authentication", async () => {
            await server.logout();

            const response = await server.get(`/api/calendars/${calendarId}`);

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("PUT /api/calendars/:id", () => {
        let calendarId: number;

        beforeAll(async () => {
            const calendar = await server.context.calendarsRepository.create({
                name: "Update Test Calendar",
                url: "https://calendar.google.com/calendar/ical/update-test@gmail.com/public/basic.ics",
            });
            calendarId = calendar.id;
        });

        it("should update calendar name", async () => {
            const updateData = {
                name: "Updated Calendar Name",
            };

            const response = await server.put(`/api/calendars/${calendarId}`, updateData);
            const data = response.body;

            expect(response.status).toBe(200);
            expect(data.data.name).toBe("Updated Calendar Name");
            expect(data.data.id).toBe(calendarId);
        });

        it("should update calendar visibility", async () => {
            const updateData = {
                visible_to_public: false,
            };

            const response = await server.put(`/api/calendars/${calendarId}`, updateData);
            const data = response.body;

            expect(response.status).toBe(200);
            expect(!!data.data.visible_to_public).toBe(false);
        });

        it("should return 404 for non-existent calendar", async () => {
            const updateData = {
                name: "Non-existent Calendar",
            };

            const response = await server.put("/api/calendars/99999", updateData);

            expect(response.status).toBe(404);
        });

        it("should require authentication", async () => {
            await server.logout();

            const updateData = {
                name: "Unauthorized Update",
            };

            const response = await server.put(`/api/calendars/${calendarId}`, updateData);

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("DELETE /api/calendars/:id", () => {
        let calendarId: number;

        beforeAll(async () => {
            const calendar = await server.context.calendarsRepository.create({
                name: "Delete Test Calendar",
                url: "https://calendar.google.com/calendar/ical/delete-test@gmail.com/public/basic.ics",
            });
            calendarId = calendar.id;
        });

        it("should delete calendar by ID", async () => {
            const response = await server.delete(`/api/calendars/${calendarId}`);
            const data = response.body;

            expect(response.status).toBe(200);
            expect(data.success).toBe(true);
            expect(data.message).toBe("Calendar deleted successfully");

            const getResponse = await server.get(`/api/calendars/${calendarId}`);
            expect(getResponse.status).toBe(404);
        });

        it("should return 404 for non-existent calendar", async () => {
            const response = await server.delete("/api/calendars/99999");

            expect(response.status).toBe(404);
        });

        it("should require authentication", async () => {
            await server.logout();

            const response = await server.delete("/api/calendars/1");

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("POST /api/calendars/refresh", () => {
        it("should initiate calendar refresh", async () => {
            const response = await server.post("/api/calendars/refresh");
            const data = response.body;

            expect(response.status).toBe(200);
            expect(data.data.successful).toBeDefined();
            expect(data.data.total).toBeDefined();
        });

        it("should require authentication", async () => {
            await server.logout();

            const response = await server.post("/api/calendars/refresh");

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("GET /api/calendars/export", () => {
        it("should export calendars successfully", async () => {
            const response = await server.get("/api/calendars/export");

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(response.body.message).toBe("Calendars exported successfully");
            expect(response.body.errors).toBe(null);
            expect(Array.isArray(response.body.data.calendars)).toBe(true);
            expect(response.body.data.calendars.length).toBeGreaterThanOrEqual(0);
            expect(response.body.data.exportedAt).toMatch(
                /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            );
            expect(response.body.data.version).toBe("1.0");
        });

        it("should require authentication", async () => {
            await server.logout();

            const response = await server.get("/api/calendars/export");

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("POST /api/calendars/import", () => {
        it("should import calendars successfully", async () => {
            const importData = {
                calendars: [
                    {
                        name: "Imported Calendar",
                        url: "https://calendar.google.com/calendar/ical/imported@gmail.com/public/basic.ics",
                        color: "#00ff00",
                    },
                ],
            };

            const response = await server.post("/api/calendars/import", importData);

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(response.body.message).toBe("Calendars imported successfully");
            expect(response.body.errors).toBe(null);
            expect(response.body.data.imported).toBe(1);
            expect(response.body.data.skipped).toBe(0);
            expect(Array.isArray(response.body.data.errors)).toBe(true);
            expect(response.body.data.errors.length).toBe(0);
        });

        it("should accept empty calendars array", async () => {
            const importData = {
                calendars: [],
            };

            const response = await server.post("/api/calendars/import", importData);

            expect(response.status).toBe(200);
            expect(response.body.success).toBe(true);
            expect(response.body.message).toBe("Calendars imported successfully");
            expect(response.body.errors).toBe(null);
            expect(response.body.data.imported).toBe(0);
            expect(response.body.data.skipped).toBe(0);
            expect(Array.isArray(response.body.data.errors)).toBe(true);
            expect(response.body.data.errors.length).toBe(0);
        });

        it("should reject missing calendars field", async () => {
            const importData = {};

            const response = await server.post("/api/calendars/import", importData);

            expect(response.status).toBe(400);
            expect(response.body.success).toBe(false);
            expect(response.body.message).toContain("Calendars must be an array");
        });

        it("should require authentication", async () => {
            await server.logout();

            const importData = {
                calendars: [
                    {
                        name: "Unauthorized Import",
                        url: "https://calendar.google.com/calendar/ical/unauthorized@gmail.com/public/basic.ics",
                    },
                ],
            };

            const response = await server.post("/api/calendars/import", importData);

            expect(response.status).toBe(401);

            await server.login();
        });
    });

    describe("Background Sync", () => {
        it("should download the events of a new calendar", async () => {
            const backgroundICalData = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:background-route@example.com
DTSTART:20250120T100000Z
DTEND:20250120T110000Z
SUMMARY:Background Route Event
END:VEVENT
END:VCALENDAR`;

            mockFetch(async () => new Response(backgroundICalData));

            const response = await server.post("/api/calendars", {
                name: "Background Sync Calendar",
                url: "https://example.com/background-route.ics",
                color: "#447dfc",
            });

            expect(response.status).toBe(201);

            await flushBackgroundWork();

            const calendar = await server.context.calendarsRepository.getByUrl(
                "https://example.com/background-route.ics",
            );
            expect(calendar?.ical_data).toContain("Background Route Event");
            expect(JSON.parse(calendar?.events_processed ?? "null")).toEqual([
                expect.objectContaining({
                    title: "Background Route Event",
                }),
            ]);
        });
    });
});

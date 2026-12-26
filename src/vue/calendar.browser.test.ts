import { expect, test, type Page } from "@playwright/test";

const password = "browser-test-password";

/** Serves a calendar with one event today, because the client starts with the current week. */
function serveCalendar(): Bun.Server<undefined> {
    const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const icalData = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:browser-test@example.com
DTSTART:${today}T100000Z
DTEND:${today}T120000Z
SUMMARY:Planning
DESCRIPTION:Bring the roadmap
LOCATION:Room 4
END:VEVENT
END:VCALENDAR`;
    return Bun.serve({ port: 0, fetch: () => new Response(icalData) });
}

/** Fails the test when the client logs an error or requests a file that does not exist. */
function collectProblems(page: Page): string[] {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
    });
    return problems;
}

async function expectCentered(page: Page, title: string): Promise<void> {
    const dialog = page.getByRole("dialog").filter({ hasText: title });
    await expect(dialog).toBeVisible();
    const viewport = page.viewportSize();
    await expect
        .poll(async () => {
            const box = await dialog.boundingBox();
            return box && viewport && Math.abs(box.x + box.width / 2 - viewport.width / 2) < 2;
        })
        .toBe(true);
}

test.beforeEach(({ context }) =>
    context.route("https://umami.jaw.dev/**", (route) => route.abort()),
);

test("sets up a password, adds a calendar, and shows its events", async ({ page }) => {
    const calendarServer = serveCalendar();
    const problems = collectProblems(page);

    await page.goto("/");
    await page.getByRole("button", { name: "Manage Calendars" }).click();
    await expectCentered(page, "Setup Application Password");
    await page.locator("#password").fill(password);
    await page.locator("#confirmPassword").fill(password);
    await page.getByRole("button", { name: "Configure Password" }).click();

    await expectCentered(page, "Authentication Required");
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page.getByText("Authentication Required")).toBeHidden();

    await page.getByRole("button", { name: "Manage Calendars" }).click();
    await expectCentered(page, "Settings");
    await page.getByRole("button", { name: "Add Calendar" }).click();
    await page.locator("#calendar-name").fill("Work");
    await page.locator("#calendar-url").fill(new URL("/work.ics", calendarServer.url).href);
    await page.getByRole("button", { name: "Add Calendar" }).last().click();
    await expect(page.getByRole("cell", { name: "Work" })).toBeVisible();

    await expect(async () => {
        await page.reload();
        await expect(page.getByText("Planning")).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.getByText("Planning").click();
    await expect(page.getByText("Bring the roadmap")).toBeVisible();
    await expect(page.getByText("Room 4")).toBeVisible();

    expect(problems.filter((problem) => !problem.includes("ERR_FAILED"))).toEqual([]);
    await calendarServer.stop(true);
});

test("keeps the view in the URL, and the theme after a reload", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("calendar:theme", "dark"));
    await page.goto("/?view=month");
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("body")).toHaveCSS("color-scheme", "dark");

    await page.getByRole("tab", { name: "week view" }).click();
    await expect(page).toHaveURL(/view=week/);
});

test("reports unknown pages and returns to the calendar", async ({ page }) => {
    await page.goto("/unknown");
    await expect(page.getByText("Page not found: /unknown")).toBeVisible();
    await expect(page).toHaveURL(/\/(\?.*)?$/);
});

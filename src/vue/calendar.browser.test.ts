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

/** Continues with the password and the calendar from the previous test. */
test("asks visitors to sign in before it shows a private event", async ({ page }) => {
    await page.goto("/");
    await page.request.post("/api/auth", { data: { password } });
    const context = await (await page.request.get("/api/auth/me")).json();
    const { id } = context.data.calendars[0];
    await page.request.put(`/api/calendars/${id}`, { data: { show_details_to_public: false } });
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());

    await page.reload();
    await expect(page.getByText("Planning")).toBeHidden();
    await page.getByText("Private").click();
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Login" }).click();

    const details = page.getByRole("dialog").filter({ hasText: "Event Details" });
    await expect(details.getByText("Bring the roadmap")).toBeVisible();
    await expect(details.getByText("Work")).toBeVisible();
});

/** Only production asks for a captcha, so this turns it on in the response and replaces the widget. */
test("signs in with a captcha", async ({ page }) => {
    const problems = collectProblems(page);
    await page.route("**/api/auth/me*", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        body.data.cap = { enabled: true, apiEndpoint: "https://cap.example.com/key/" };
        await route.fulfill({ response, json: body });
    });
    await page.route("https://cdn.jsdelivr.net/npm/@cap.js/widget@*", (route) =>
        route.fulfill({
            contentType: "text/javascript",
            body: `customElements.define("cap-widget", class extends HTMLElement {
                connectedCallback() {
                    this.textContent = "Verify you are human";
                    this.onclick = () => this.dispatchEvent(
                        new CustomEvent("solve", { detail: { token: "captcha-token" } }));
                }
                reset() { this.dispatchEvent(new CustomEvent("reset")); }
            });`,
        }),
    );

    await page.goto("/");
    await page.getByRole("button", { name: "Manage Calendars" }).click();
    await page.getByRole("button", { name: "Login" }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Authentication Required" });
    const login = dialog.getByRole("button", { name: "Login" });
    const widget = dialog.locator("cap-widget");
    await expect(widget).toHaveAttribute("data-cap-api-endpoint", "https://cap.example.com/key/");

    await dialog.locator("#password").fill("wrong password");
    await expect(login).toBeDisabled();
    await widget.click();
    await login.click();
    await expect(page.getByText("Invalid password").first()).toBeVisible();

    // A token works once, so another attempt needs a new one.
    await dialog.locator("#password").fill(password);
    await expect(login).toBeDisabled();
    await widget.click();
    const request = page.waitForRequest((sent) => sent.method() === "POST");
    await login.click();
    expect((await request).postDataJSON()).toEqual({ password, capToken: "captcha-token" });
    await expect(page.getByText("Authentication successful")).toBeVisible();

    expect(problems.filter((problem) => !/ERR_FAILED|status of 400/.test(problem))).toEqual([]);
});

/** Continues with the password and the calendar from the previous tests. */
test("changes, exports, imports, and deletes calendars in the settings", async ({ page }) => {
    const problems = collectProblems(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Manage Calendars" }).click();
    await page.getByRole("button", { name: "Login" }).click();
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Login" }).last().click();
    await expect(page.getByText("Authentication successful")).toBeVisible();

    await page.getByRole("button", { name: "Manage Calendars" }).click();
    const settings = page.getByRole("dialog").filter({ hasText: "Settings" }).first();
    await settings.getByRole("button", { name: "Edit" }).click();
    await page.locator("#edit-calendar-name").fill("Office");
    await page.getByRole("button", { name: "Update Calendar" }).click();
    await expect(page.getByRole("cell", { name: "Office" })).toBeVisible();

    await settings.getByRole("button", { name: "Preferences" }).click();
    await page.locator("#theme-select").selectOption("dark");
    await expect(page.locator("html")).toHaveClass(/dark/);

    const download = page.waitForEvent("download");
    await settings.getByRole("button", { name: "Export Settings" }).click();
    const exportedFile = await (await download).path();
    expect(await Bun.file(exportedFile).json()).toMatchObject({ calendars: [{ name: "Office" }] });

    await settings.getByRole("button", { name: "Generate Feed URL" }).click();
    await page
        .getByRole("dialog")
        .filter({ hasText: "Select Feed Calendars" })
        .getByText("Office")
        .click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(settings.getByText("1 calendar", { exact: true })).toBeVisible();
    const feedUrl = await settings.locator("code").innerText();
    expect(new URL(feedUrl).pathname).toMatch(/^\/api\/feed\/\w+\.ics$/);

    await settings.getByRole("button", { name: "Calendars", exact: true }).click();
    await settings.getByRole("button", { name: "Delete" }).click();
    await page
        .getByRole("dialog")
        .filter({ hasText: "Delete Confirmation" })
        .getByRole("button", { name: "Delete" })
        .click();
    await expect(page.getByText("No calendars configured")).toBeVisible();

    await settings.getByRole("button", { name: "Preferences" }).click();
    await page.locator("input[type=file]").setInputFiles({
        name: "calendars.json",
        mimeType: "application/json",
        buffer: Buffer.from(await Bun.file(exportedFile).text()),
    });
    await expect(page.getByText("Settings imported successfully")).toBeVisible();
    await settings.getByRole("button", { name: "Calendars", exact: true }).click();
    await expect(page.getByRole("cell", { name: "Office" })).toBeVisible();

    expect(problems.filter((problem) => !problem.includes("ERR_FAILED"))).toEqual([]);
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

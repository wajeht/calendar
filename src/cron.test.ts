import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import { createCronService } from "./cron.js";
import { createDatabase } from "./db/db.js";
import { createLogger } from "./logger.js";
import { createSettingsRepository } from "./settings/settings.repository.js";

const summary = { total: 0, successful: 0, failed: 0, results: [] };

function createTestCron(refreshAll = async () => summary) {
    const database = createDatabase(":memory:");
    const settings = createSettingsRepository(database.orm);
    const cron = createCronService({ calendars: { refreshAll }, settings, logger: createLogger() });
    return { cron, settings };
}

/** Collects the scheduled jobs, so that a test does not have to wait for a full minute. */
function captureJobs() {
    const jobs: { schedule: unknown; options: unknown; run: () => unknown; stopped: boolean }[] =
        [];
    spyOn(Bun, "cron").mockImplementation(((
        schedule: string,
        run: () => unknown,
        options: unknown,
    ) => {
        const job = { schedule, options, run, stopped: false };
        jobs.push(job);
        return { stop: () => (job.stopped = true) };
    }) as never);
    return jobs;
}

afterEach(() => mock.restore());

describe("cron", () => {
    it("refreshes every hour in UTC by default", async () => {
        const jobs = captureJobs();
        const { cron, settings } = createTestCron();
        await cron.start();

        expect(jobs).toMatchObject([{ schedule: "0 */1 * * *", options: { tz: "UTC" } }]);
        expect(await settings.get("cron_settings")).toEqual({
            enabled: true,
            schedule: "0 */1 * * *",
            lastRun: null,
        });
    });

    it("does not schedule a disabled job, also after a restart", async () => {
        const jobs = captureJobs();
        const { cron, settings } = createTestCron();
        await settings.set("cron_settings", { enabled: false, schedule: "0 0 * * *" });
        await cron.start();

        expect(jobs).toHaveLength(0);
        expect(cron.getStatus()).toMatchObject({ enabled: false, jobCount: 0 });
    });

    it("replaces the job when the settings change", async () => {
        const jobs = captureJobs();
        const { cron } = createTestCron();
        await cron.start();
        await cron.updateSettings({ enabled: true, schedule: "30 2 * * *" });

        expect(jobs.map(({ schedule, stopped }) => [schedule, stopped])).toEqual([
            ["0 */1 * * *", true],
            ["30 2 * * *", false],
        ]);

        await cron.updateSettings({ enabled: false });
        expect(jobs.at(-1)?.stopped).toBe(true);
        expect(cron.getStatus()).toMatchObject({ enabled: false, schedule: "30 2 * * *" });
    });

    it("rejects a schedule that is not valid and keeps the previous one", async () => {
        const { cron } = createTestCron();
        for (const schedule of ["99 * * * *", "0 0 31 2 *", "not a cron"]) {
            await expect(cron.updateSettings({ enabled: true, schedule })).rejects.toThrow(
                `Invalid cron schedule: ${schedule}`,
            );
        }
        expect(cron.getStatus().schedule).toBe("0 */1 * * *");
    });

    it("records the last run and does not start a second refresh at the same time", async () => {
        const jobs = captureJobs();
        const running = Promise.withResolvers<void>();
        const refreshAll = mock(async () => {
            await running.promise;
            return summary;
        });
        const { cron, settings } = createTestCron(refreshAll);
        await cron.start();

        const first = jobs[0]?.run();
        await jobs[0]?.run();
        expect(cron.getStatus().isRunning).toBe(true);
        running.resolve();
        await first;

        expect(refreshAll).toHaveBeenCalledTimes(1);
        expect(cron.getStatus().isRunning).toBe(false);
        expect(await settings.get("cron_settings")).toMatchObject({
            lastRun: expect.any(String),
        });
    });

    it("continues after a failed refresh", async () => {
        const jobs = captureJobs();
        const { cron } = createTestCron(() => Promise.reject(new Error("failed")));
        await cron.start();
        await jobs[0]?.run();
        expect(cron.getStatus().isRunning).toBe(false);
    });
});

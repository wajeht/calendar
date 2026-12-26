import { z } from "zod";

import type { CalendarsService } from "./calendars/calendars.service.js";
import { errorMessage, ValidationError } from "./errors.js";
import type { Logger } from "./logger.js";
import type { SettingsRepository } from "./settings/settings.repository.js";

const defaultSchedule = "0 */1 * * *";
const settingsKey = "cron_settings";

const storedSettingsSchema = z.object({
    enabled: z.boolean().catch(true),
    schedule: z.string().min(1).catch(defaultSchedule),
    lastRun: z.string().nullable().catch(null),
});

type CronSettings = z.infer<typeof storedSettingsSchema>;

export interface CronStatus extends CronSettings {
    isRunning: boolean;
    jobCount: number;
}

export interface CronService {
    /** Loads the stored settings and schedules the refresh. */
    start(): Promise<void>;
    stop(): void;
    getStatus(): CronStatus;
    updateSettings(changes: { enabled: boolean; schedule?: string }): Promise<CronStatus>;
    /** Records a refresh that a user started. */
    updateLastRun(): Promise<void>;
}

interface CronServiceDependencies {
    calendars: Pick<CalendarsService, "refreshAll">;
    settings: SettingsRepository;
    logger: Logger;
}

/** Schedules use UTC, and not the timezone of the server. */
const cronOptions = { tz: "UTC" } as const;

function validateSchedule(schedule: string): void {
    let nextRun: Date | null = null;
    try {
        nextRun = Bun.cron.parse(schedule, undefined, cronOptions);
    } catch {
        // The next statement reports this.
    }
    if (!nextRun) throw new ValidationError({ schedule: `Invalid cron schedule: ${schedule}` });
}

export function createCronService({
    calendars,
    settings,
    logger,
}: CronServiceDependencies): CronService {
    let current: CronSettings = { enabled: false, schedule: defaultSchedule, lastRun: null };
    let job: Bun.CronJob | null = null;
    let started = false;
    let isRunning = false;

    async function loadSettings(): Promise<void> {
        const stored = await settings.get(settingsKey);
        current = storedSettingsSchema.catch({ ...current, enabled: true }).parse(stored);
        if (!stored) await saveSettings();
    }

    async function saveSettings(): Promise<void> {
        await settings.set(settingsKey, current);
    }

    function reschedule(): void {
        job?.stop();
        job =
            started && current.enabled
                ? Bun.cron(current.schedule, refreshCalendars, cronOptions)
                : null;
    }

    async function refreshCalendars(): Promise<void> {
        if (isRunning) {
            logger.warn("calendar refetch already in progress", { schedule: current.schedule });
            return;
        }

        isRunning = true;
        const start = Date.now();
        const fields = { trigger: "cron", schedule: current.schedule };
        current.lastRun = new Date().toISOString();
        try {
            const { total, successful, failed } = await calendars.refreshAll();
            await saveSettings();
            logger.info("scheduled refetch complete", {
                ...fields,
                duration_ms: Date.now() - start,
                total,
                successful,
                failed,
            });
        } catch (error) {
            logger.error("scheduled refetch failed", {
                ...fields,
                duration_ms: Date.now() - start,
                error: errorMessage(error),
            });
        } finally {
            isRunning = false;
        }
    }

    const getStatus = (): CronStatus => ({ ...current, isRunning, jobCount: job ? 1 : 0 });

    return {
        async start() {
            await loadSettings();
            validateSchedule(current.schedule);
            started = true;
            reschedule();
            logger.info("cron service started", {
                enabled: current.enabled,
                schedule: current.schedule,
            });
        },

        stop() {
            started = false;
            reschedule();
            logger.info("cron service stopped");
        },

        getStatus,

        async updateSettings({ enabled, schedule }) {
            if (schedule) validateSchedule(schedule);
            current = { ...current, enabled, schedule: schedule || current.schedule };
            reschedule();
            await saveSettings();
            return getStatus();
        },

        async updateLastRun() {
            current.lastRun = new Date().toISOString();
            await saveSettings();
        },
    };
}

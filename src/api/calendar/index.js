import express from "express";
import { importCalendarsSchema } from "../../calendars/calendars.schema.js";

export function createCalendarRouter(dependencies = {}) {
    const { models, services, middleware, sessions, utils, logger, errors, validators } =
        dependencies;

    if (!errors) throw new Error("Errors required for calendar router");
    const { ConfigurationError } = errors;

    if (!utils) throw new ConfigurationError("Utils required for calendar router");
    if (!logger) throw new ConfigurationError("Logger required for calendar router");
    if (!models) throw new ConfigurationError("Models required for calendar router");
    if (!services) throw new ConfigurationError("Services required for calendar router");
    if (!middleware) throw new ConfigurationError("Middleware required for calendar router");

    const { ValidationError, NotFoundError } = errors;

    const router = express.Router();

    const requireAuth = middleware.auth.requireAuth();

    router.get("/", async (req, res) => {
        const isAuthenticated = sessions.isValid(
            req.cookies.session_token,
            req.cookies.session_activity,
        );

        const calendars = await models.calendar.getAllForAccess(isAuthenticated);

        res.json({
            success: true,
            message: "Calendars retrieved successfully",
            errors: null,
            data: calendars,
        });
    });

    router.get("/export", requireAuth, async (_req, res) => {
        const exportData = await services.calendar.exportCalendars();

        res.json({
            success: true,
            message: "Calendars exported successfully",
            errors: null,
            data: exportData,
        });
    });

    router.post("/import", requireAuth, async (req, res) => {
        validators.validateBody(req.body);

        const parsed = importCalendarsSchema.safeParse(req.body);
        if (!parsed.success) {
            throw new ValidationError({ calendars: parsed.error.issues[0].message });
        }

        const results = await services.calendar.importCalendars(parsed.data.calendars);

        res.json({
            success: true,
            message: "Calendars imported successfully",
            errors: null,
            data: results,
        });
    });

    router.get("/:id", requireAuth, async (req, res) => {
        const id = validators.validateId(req.params.id);

        const calendar = await models.calendar.getById(id);

        if (!calendar) {
            throw new NotFoundError("Calendar");
        }

        res.json({
            success: true,
            message: "Calendar retrieved successfully",
            errors: null,
            data: calendar,
        });
    });

    router.post("/", requireAuth, async (req, res) => {
        validators.validateCalendarCreateBatch(req.body);

        const { name, url, color } = req.body;

        const sanitizedName = utils.sanitizeString(name);

        if (utils.isEmpty(sanitizedName)) {
            throw new ValidationError({
                name: "Calendar name cannot be empty after sanitization",
            });
        }

        const existingCalendar = await models.calendar.getByUrl(url);

        if (existingCalendar) {
            throw new ValidationError({
                url: "Calendar with this URL already exists",
            });
        }

        const calendarData = {
            ...req.body,
            name: sanitizedName,
            color: color || utils.generateRandomColor(),
        };

        const calendar = await services.calendar.create(calendarData);

        logger.info("calendar created", { name: calendar.name, id: calendar.id });

        res.status(201).json({
            success: true,
            message: "Calendar created successfully",
            errors: null,
            data: calendar,
        });
    });

    router.put("/:id", requireAuth, async (req, res) => {
        const id = validators.validateId(req.params.id);

        const calendar = await models.calendar.getById(id);

        if (!calendar) {
            throw new NotFoundError("Calendar");
        }

        validators.validateCalendarUpdate(req.body);

        const updateData = Object.fromEntries(
            ["name", "url", "color", "visible_to_public", "show_details_to_public"]
                .filter((field) => req.body[field] !== undefined)
                .map((field) => [field, req.body[field]]),
        );
        if (Object.keys(updateData).length === 0) {
            throw new ValidationError({
                general: "At least one field must be provided for update",
            });
        }

        if (updateData.name !== undefined) {
            updateData.name = utils.sanitizeString(updateData.name);
            if (utils.isEmpty(updateData.name)) {
                throw new ValidationError({
                    name: "Name cannot be empty after sanitization",
                });
            }
        }

        const updatedCalendar = await services.calendar.update(id, updateData);

        if (!updatedCalendar) {
            throw new NotFoundError("Calendar");
        }

        logger.info("calendar updated", { name: updatedCalendar.name, id: updatedCalendar.id });

        res.json({
            success: true,
            message: "Calendar updated successfully",
            errors: null,
            data: updatedCalendar,
        });
    });

    router.delete("/:id", requireAuth, async (req, res) => {
        const id = validators.validateId(req.params.id);

        const calendar = await models.calendar.delete(id);

        if (!calendar) {
            throw new NotFoundError("Calendar");
        }

        logger.info("calendar deleted", { name: calendar.name, id: calendar.id });

        res.json({
            success: true,
            message: "Calendar deleted successfully",
            errors: null,
            data: null,
        });
    });

    router.post("/refresh", requireAuth, async (_req, res) => {
        logger.set({ trigger: "manual" });

        const result = await services.calendar.refreshAll();

        await services.cron.updateLastRun();

        res.json({
            success: true,
            message: "Calendars refreshed successfully",
            errors: null,
            data: result,
        });
    });

    return router;
}

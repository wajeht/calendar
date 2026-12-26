import { describe, expect, it } from "bun:test";

import { createConfiguration } from "./config.js";

describe("configuration", () => {
    it("treats empty variables as unset", () => {
        const configuration = createConfiguration({
            APP_ENV: "",
            APP_PORT: "",
            CAP_SITE_KEY: "",
            COOKIE_DOMAIN: "",
        });

        expect(configuration.app.env).toBe("development");
        expect(configuration.app.port).toBe(80);
        expect(configuration.cap.siteKey).toBe("");
        expect(configuration.auth.cookieDomain).toBeUndefined();
    });

    it("falls back to NODE_ENV", () => {
        const environment = { NODE_ENV: "production", SESSION_SECRET: "secret" };

        expect(createConfiguration(environment).app.env).toBe("production");
        expect(createConfiguration({ ...environment, APP_ENV: "development" }).app.env).toBe(
            "development",
        );
    });

    it("requires a session secret in production", () => {
        expect(() => createConfiguration({ APP_ENV: "production" })).toThrow(
            "SESSION_SECRET must be set in production",
        );
    });

    it("reads body limits with units", () => {
        expect(createConfiguration({}).app.jsonLimit).toBe(1024 * 1024);
        expect(createConfiguration({ JSON_LIMIT: "500kb" }).app.jsonLimit).toBe(500 * 1024);
        expect(createConfiguration({ JSON_LIMIT: "2048" }).app.jsonLimit).toBe(2048);
    });

    it("keeps the database in the existing directory unless DATA_DIR is set", () => {
        expect(createConfiguration({}).database.filename).toEndWith("/src/db/sqlite/db.sqlite");
        expect(createConfiguration({ DATA_DIR: "/data" }).database.filename).toBe(
            "/data/db.sqlite",
        );
        expect(createConfiguration({ APP_ENV: "test" }).database.filename).toBe(":memory:");
    });
});

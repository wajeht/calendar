import { Database as SqliteDatabase } from "bun:sqlite";
import { afterAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createCalendarsRepository } from "../calendars/calendars.repository.js";
import { createSettingsRepository } from "../settings/settings.repository.js";
import { createDatabase } from "./db.js";

/** What the Knex migrations created, as `sqlite_master` reports it. */
const knexSchema = `
CREATE TABLE \`knex_migrations\` (\`id\` integer not null primary key autoincrement, \`name\` varchar(255), \`batch\` integer, \`migration_time\` datetime);
CREATE TABLE \`knex_migrations_lock\` (\`index\` integer not null primary key autoincrement, \`is_locked\` integer);
CREATE TABLE \`calendars\` (\`id\` integer not null primary key autoincrement, \`name\` text not null default '', \`url\` text not null, \`color\` text not null default '#447dfc', \`visible_to_public\` boolean not null default '1', \`show_details_to_public\` boolean not null default '1', \`ical_data\` text, \`events_processed\` text, \`events_public\` text, \`events_private\` text, \`created_at\` datetime not null default CURRENT_TIMESTAMP, \`updated_at\` datetime not null default CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX \`calendars_url_unique\` on \`calendars\` (\`url\`);
CREATE INDEX \`calendars_url_index\` on \`calendars\` (\`url\`);
CREATE INDEX \`calendars_visible_to_public_index\` on \`calendars\` (\`visible_to_public\`);
CREATE INDEX \`calendars_created_at_index\` on \`calendars\` (\`created_at\`);
CREATE INDEX \`calendars_updated_at_index\` on \`calendars\` (\`updated_at\`);
CREATE TABLE \`settings\` (\`key\` varchar(255), \`value\` text, \`created_at\` datetime default CURRENT_TIMESTAMP, \`updated_at\` datetime default CURRENT_TIMESTAMP, primary key (\`key\`));
CREATE INDEX \`settings_created_at_index\` on \`settings\` (\`created_at\`);
CREATE INDEX \`settings_updated_at_index\` on \`settings\` (\`updated_at\`);
`;

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "calendar-db-"));

afterAll(() => fs.rmSync(directory, { recursive: true }));

function readSchema(sqlite: SqliteDatabase) {
    return sqlite
        .query("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%drizzle%' ORDER BY name")
        .all();
}

describe("database", () => {
    it("adopts a database that Knex created without changing its data", async () => {
        const filename = path.join(directory, "knex.sqlite");
        const legacy = new SqliteDatabase(filename);
        legacy.run(knexSchema);
        legacy.run("INSERT INTO knex_migrations (name, batch) VALUES ('create_tables.js', 1)");
        legacy.run(
            "INSERT INTO calendars (name, url, visible_to_public, updated_at) VALUES ('Work', 'https://example.com/work.ics', 0, 1766000000000)",
        );
        legacy.run("INSERT INTO settings (key, value) VALUES ('app_password', '$2b$12$hash')");
        const calendars = legacy.query("SELECT * FROM calendars").all();
        const settings = legacy.query("SELECT * FROM settings").all();
        const schema = readSchema(legacy);
        legacy.close();

        const database = createDatabase(filename);
        expect(readSchema(database.sqlite)).toEqual(schema);
        expect(database.sqlite.query("SELECT * FROM calendars").all()).toEqual(calendars);
        expect(database.sqlite.query("SELECT * FROM settings").all()).toEqual(settings);

        const repository = createCalendarsRepository(database.orm);
        const updated = await repository.update(1, { name: "Office", visible_to_public: true });
        expect(updated).toMatchObject({ id: 1, name: "Office", visible_to_public: 1 });
        await expect(createSettingsRepository(database.orm).get("app_password")).resolves.toBe(
            "$2b$12$hash",
        );
        database.close();
    });

    it("keeps its data when it opens again", async () => {
        const filename = path.join(directory, "nested", "new.sqlite");
        const created = createDatabase(filename);
        await createSettingsRepository(created.orm).set("theme", "dark");
        created.close();

        const reopened = createDatabase(filename);
        await expect(createSettingsRepository(reopened.orm).get("theme")).resolves.toBe("dark");
        reopened.close();
    });

    it("creates the same tables and columns as Knex did", () => {
        const legacy = new SqliteDatabase(":memory:");
        legacy.run(knexSchema);
        const database = createDatabase(":memory:");

        for (const table of ["calendars", "settings"]) {
            const columns = (sqlite: SqliteDatabase) =>
                sqlite
                    .query<{ name: string }, []>(`PRAGMA table_info(${table})`)
                    .all()
                    .map(({ name }) => name);
            const indexes = (sqlite: SqliteDatabase) =>
                sqlite
                    .query<{ name: string }, []>(`PRAGMA index_list(${table})`)
                    .all()
                    .map(({ name }) => name)
                    .toSorted();
            expect(columns(database.sqlite)).toEqual(columns(legacy));
            expect(indexes(database.sqlite)).toEqual(indexes(legacy));
        }
        database.close();
        legacy.close();
    });
});

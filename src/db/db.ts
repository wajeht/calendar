import { Database as SqliteDatabase } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";

import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";

export type DatabaseConnection = BunSQLiteDatabase;

export interface Database {
    sqlite: SqliteDatabase;
    orm: DatabaseConnection;
    close(): void;
}

const migrationsFolder = path.join(import.meta.dir, "migrations");

function openSqlite(filename: string): SqliteDatabase {
    const sqlite = new SqliteDatabase(filename);
    // Set first, because the other statements can wait for a lock during a rolling update.
    sqlite.run("PRAGMA busy_timeout = 5000");
    sqlite.run("PRAGMA foreign_keys = ON");
    if (filename !== ":memory:") sqlite.run("PRAGMA journal_mode = WAL");
    sqlite.run("PRAGMA synchronous = NORMAL");
    sqlite.run("PRAGMA cache_size = 10000");
    sqlite.run("PRAGMA temp_store = MEMORY");
    return sqlite;
}

/** Opens the database and applies pending migrations. */
export function createDatabase(filename: string): Database {
    if (filename !== ":memory:") fs.mkdirSync(path.dirname(filename), { recursive: true });

    const sqlite = openSqlite(filename);
    const orm = drizzle(sqlite);
    migrate(orm, { migrationsFolder });

    return { sqlite, orm, close: () => sqlite.close() };
}

import { eq, inArray } from "drizzle-orm";

import type { DatabaseConnection } from "../db/db.js";
import { settings } from "../db/schema.js";
import { DatabaseError, errorMessage } from "../errors.js";

export interface SettingsRepository {
    /** Returns the stored value, parsed when it is JSON, or `null` when the key is missing. */
    get(key: string): Promise<unknown>;
    getMany(keys: string[]): Promise<Record<string, unknown>>;
    getAll(): Promise<Record<string, unknown>>;
    /** Returns a string that changes when one of the settings changes. */
    getVersion(keys: string[]): Promise<string>;
    set(key: string, value: string | number | boolean | object | null): Promise<void>;
    delete(key: string): Promise<boolean>;
}

type StoredSetting = Pick<typeof settings.$inferSelect, "key" | "value">;

function parseValue(value: string | null): unknown {
    if (value === null) return null;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
}

function toRecord(rows: StoredSetting[]): Record<string, unknown> {
    return Object.fromEntries(rows.map((row) => [row.key, parseValue(row.value)]));
}

export function createSettingsRepository(database: DatabaseConnection): SettingsRepository {
    return {
        async get(key) {
            try {
                const setting = database.select().from(settings).where(eq(settings.key, key)).get();
                return setting ? parseValue(setting.value) : null;
            } catch (error) {
                throw new DatabaseError(`Failed to get setting ${key}: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
        },

        async getMany(keys) {
            try {
                return toRecord(
                    database.select().from(settings).where(inArray(settings.key, keys)).all(),
                );
            } catch (error) {
                throw new DatabaseError(
                    `Failed to get settings ${keys.join(", ")}: ${errorMessage(error)}`,
                    { cause: error },
                );
            }
        },

        async getAll() {
            try {
                return toRecord(database.select().from(settings).all());
            } catch (error) {
                throw new DatabaseError(`Failed to get all settings: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
        },

        async getVersion(keys) {
            try {
                const rows = database
                    .select({ key: settings.key, updatedAt: settings.updated_at })
                    .from(settings)
                    .where(inArray(settings.key, keys))
                    .all();
                const updatedByKey = new Map(rows.map((row) => [row.key, row.updatedAt]));
                return keys.map((key) => `${key}:${updatedByKey.get(key) || "missing"}`).join("|");
            } catch (error) {
                throw new DatabaseError(
                    `Failed to get settings version ${keys.join(", ")}: ${errorMessage(error)}`,
                    { cause: error },
                );
            }
        },

        async set(key, value) {
            try {
                const serialized =
                    typeof value === "object" ? JSON.stringify(value) : String(value);
                const now = Date.now();
                database
                    .insert(settings)
                    .values({ key, value: serialized, created_at: now, updated_at: now })
                    .onConflictDoUpdate({
                        target: settings.key,
                        set: { value: serialized, updated_at: now },
                    })
                    .run();
            } catch (error) {
                throw new DatabaseError(`Failed to set setting ${key}: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
        },

        async delete(key) {
            try {
                const deleted = database
                    .delete(settings)
                    .where(eq(settings.key, key))
                    .returning({ key: settings.key })
                    .get();
                return deleted !== undefined;
            } catch (error) {
                throw new DatabaseError(`Failed to delete setting ${key}: ${errorMessage(error)}`, {
                    cause: error,
                });
            }
        },
    };
}

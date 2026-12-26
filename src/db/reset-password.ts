import { createConfiguration } from "../config.js";
import { createSettingsRepository } from "../settings/settings.repository.js";
import { createDatabase } from "./db.js";

/** Removes the password, so that the next visitor can choose a new one. */
export async function resetPassword(): Promise<void> {
    const database = createDatabase(createConfiguration().database.filename);
    await createSettingsRepository(database.orm).delete("app_password");
    database.close();
    console.log("Password removed. Open the calendar to choose a new one.");
}

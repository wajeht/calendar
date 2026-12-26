import { createConfiguration } from "../config.js";
import { createSettingsRepository } from "../settings/settings.repository.js";
import { createDatabase } from "./db.js";

const database = createDatabase(createConfiguration().database.filename);
await createSettingsRepository(database.orm).delete("app_password");
database.close();

import { createConfiguration } from "../config.js";
import { createDatabase } from "./db.js";

createDatabase(createConfiguration().database.filename).close();

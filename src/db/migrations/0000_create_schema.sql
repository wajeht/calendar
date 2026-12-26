-- Existing installations already have these tables from the Knex migrations, so this only creates what is missing.
CREATE TABLE IF NOT EXISTS `calendars` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`url` text NOT NULL,
	`color` text DEFAULT '#447dfc' NOT NULL,
	`visible_to_public` boolean DEFAULT 1 NOT NULL,
	`show_details_to_public` boolean DEFAULT 1 NOT NULL,
	`ical_data` text,
	`events_processed` text,
	`events_public` text,
	`events_private` text,
	`created_at` datetime DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` datetime DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `calendars_url_unique` ON `calendars` (`url`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `calendars_url_index` ON `calendars` (`url`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `calendars_visible_to_public_index` ON `calendars` (`visible_to_public`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `calendars_created_at_index` ON `calendars` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `calendars_updated_at_index` ON `calendars` (`updated_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`created_at` datetime DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `settings_created_at_index` ON `settings` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `settings_updated_at_index` ON `settings` (`updated_at`);

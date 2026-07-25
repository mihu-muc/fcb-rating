CREATE TABLE `games` (
	`code` text PRIMARY KEY NOT NULL,
	`team` text NOT NULL,
	`opponent` text NOT NULL,
	`score` text NOT NULL,
	`played_at` text NOT NULL,
	`admin_key` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL,
	`game_code` text NOT NULL,
	`name` text NOT NULL,
	`number` integer NOT NULL,
	`position` text DEFAULT '' NOT NULL,
	`color` text NOT NULL,
	`pin` text NOT NULL,
	`access_token` text NOT NULL,
	`claimed_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_game_pin_idx` ON `players` (`game_code`,`pin`);--> statement-breakpoint
CREATE TABLE `game_ratings` (
	`game_code` text NOT NULL,
	`rater_id` text NOT NULL,
	`target_id` text NOT NULL,
	`score` real NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`game_code`, `rater_id`, `target_id`)
);
--> statement-breakpoint
DROP TABLE `ratings`;
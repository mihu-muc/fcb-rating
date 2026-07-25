CREATE TABLE `ratings` (
	`rater_id` text NOT NULL,
	`target_id` text NOT NULL,
	`score` real NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`rater_id`, `target_id`)
);

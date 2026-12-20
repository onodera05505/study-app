CREATE TABLE `pm_attempt_answers` (
	`attempt_id` text NOT NULL,
	`item_id` text NOT NULL,
	`answer_text` text DEFAULT '' NOT NULL,
	`answer_example` text,
	`answer_alts_json` text,
	`answer_note` text,
	`points_json` text,
	`self_score` integer,
	`points_checked_json` text,
	PRIMARY KEY(`attempt_id`, `item_id`),
	FOREIGN KEY (`attempt_id`) REFERENCES `pm_attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `pm_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `pm_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`case_id` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer DEFAULT (unixepoch()) NOT NULL,
	`saved_at` integer,
	`revealed_at` integer,
	`scored_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`case_id`) REFERENCES `pm_cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_pm_attempts_user` ON `pm_attempts` (`user_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_pm_attempts_open` ON `pm_attempts` (`user_id`,`case_id`) WHERE status <> 'scored';--> statement-breakpoint
CREATE TABLE `pm_case_figures` (
	`case_id` text NOT NULL,
	`id` text NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	`image` text,
	`table_md` text,
	`description` text NOT NULL,
	PRIMARY KEY(`case_id`, `id`),
	FOREIGN KEY (`case_id`) REFERENCES `pm_cases`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pm_case_reviews` (
	`case_id` text PRIMARY KEY NOT NULL,
	`intent` text NOT NULL,
	`review` text,
	`source` text NOT NULL,
	FOREIGN KEY (`case_id`) REFERENCES `pm_cases`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pm_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`exam` text NOT NULL,
	`exam_label` text NOT NULL,
	`number` integer NOT NULL,
	`field` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`citation` text NOT NULL,
	`modified` integer DEFAULT false NOT NULL,
	`retired` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_pm_cases_field` ON `pm_cases` (`field`,`exam`);--> statement-breakpoint
CREATE TABLE `pm_explanations` (
	`item_id` text PRIMARY KEY NOT NULL,
	`where_to_read_json` text NOT NULL,
	`reasoning` text NOT NULL,
	`points_json` text NOT NULL,
	`pitfalls_json` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `pm_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pm_guides` (
	`field` text PRIMARY KEY NOT NULL,
	`overview` text NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pm_item_topics` (
	`item_id` text NOT NULL,
	`topic_id` integer NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`item_id`, `topic_id`),
	FOREIGN KEY (`item_id`) REFERENCES `pm_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_pm_item_topics_topic` ON `pm_item_topics` (`topic_id`);--> statement-breakpoint
CREATE TABLE `pm_items` (
	`id` text PRIMARY KEY NOT NULL,
	`case_id` text NOT NULL,
	`parent_id` text,
	`level` integer NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	`prompt` text,
	`answer_form` text,
	`char_limit` integer,
	`choices_json` text,
	`answer_example` text,
	`answer_alts_json` text,
	`answer_note` text,
	`retired` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`case_id`) REFERENCES `pm_cases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `pm_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_pm_items_case` ON `pm_items` (`case_id`,`position`);
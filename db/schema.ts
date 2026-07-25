import { integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const games = sqliteTable("games", {
  code: text("code").primaryKey(),
  team: text("team").notNull(),
  opponent: text("opponent").notNull(),
  score: text("score").notNull(),
  playedAt: text("played_at").notNull(),
  adminKey: text("admin_key").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const players = sqliteTable("players", {
  id: text("id").primaryKey(),
  gameCode: text("game_code").notNull(),
  name: text("name").notNull(),
  number: integer("number").notNull(),
  position: text("position").notNull().default(""),
  color: text("color").notNull(),
  pin: text("pin").notNull(),
  accessToken: text("access_token").notNull(),
  claimedAt: integer("claimed_at"),
}, (table) => [uniqueIndex("players_game_pin_idx").on(table.gameCode, table.pin)]);

export const ratings = sqliteTable("game_ratings", {
  gameCode: text("game_code").notNull(),
  raterId: text("rater_id").notNull(),
  targetId: text("target_id").notNull(),
  score: real("score").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.gameCode, table.raterId, table.targetId] })]);

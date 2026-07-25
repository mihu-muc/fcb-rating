import { integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const ratings = sqliteTable("ratings", {
  raterId: text("rater_id").notNull(),
  targetId: text("target_id").notNull(),
  score: real("score").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.raterId, table.targetId] })]);

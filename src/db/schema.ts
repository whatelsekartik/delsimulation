import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Saved circuits. A project is the JSON document produced by the editor
 * (components + wires + parameters) plus a short shareable slug.
 */
export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 24 }).notNull().unique(),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  data: jsonb("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-device lab checkpoint results. No accounts are required to use the lab,
 * so progress is keyed by an anonymous device key the browser generates once.
 */
export const labProgress = pgTable(
  "lab_progress",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceKey: varchar("device_key", { length: 64 }).notNull(),
    labId: varchar("lab_id", { length: 64 }).notNull(),
    stepIndex: integer("step_index").notNull(),
    passed: boolean("passed").notNull().default(false),
    score: integer("score").notNull().default(0),
    total: integer("total").notNull().default(0),
    detail: jsonb("detail"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("lab_progress_device_lab_step").on(t.deviceKey, t.labId, t.stepIndex)],
);

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type LabProgressRow = typeof labProgress.$inferSelect;

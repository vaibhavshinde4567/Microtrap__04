import { relations } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const flowReadings = pgTable("flow_readings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  deviceId: text("device_id").default("esp32-01").notNull(),
  flow: doublePrecision("flow").notNull(),
  turbidity: doublePrecision("turbidity"),
  pressure: doublePrecision("pressure"),
  filterLoad: doublePrecision("filter_load"),
  collectionLevel: doublePrecision("collection_level"),
  brushActive: boolean("brush_active").default(false).notNull(),
  cleaningDone: boolean("cleaning_done"),
  state: text("state").default("NORMAL").notNull(),
  recordedAt: timestamp("recorded_at").defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  flowReadings: many(flowReadings),
}));

export const flowReadingsRelations = relations(flowReadings, ({ one }) => ({
  user: one(users, {
    fields: [flowReadings.userId],
    references: [users.id],
  }),
}));

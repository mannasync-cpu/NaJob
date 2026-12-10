import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.js";

export const talentProfiles = pgTable(
  "talent_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: varchar("display_name", { length: 140 }).notNull(),
    headline: varchar("headline", { length: 180 }).notNull(),
    bio: text("bio"),
    industry: varchar("industry", { length: 100 }).notNull(),
    location: varchar("location", { length: 80 }).notNull(),
    experienceLevel: varchar("experience_level", { length: 24 }).notNull(),
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    availability: varchar("availability", { length: 24 }).notNull().default("OPEN"),
    portfolioUrl: varchar("portfolio_url", { length: 255 }),
    isVisible: boolean("is_visible").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_talent_visible_industry_loc").on(table.isVisible, table.industry, table.location),
  ],
);

export const communityPosts = pgTable(
  "community_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    authorNameSnapshot: varchar("author_name_snapshot", { length: 140 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull(),
    category: varchar("category", { length: 40 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("PUBLISHED"),
    moderationReason: text("moderation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_community_posts_status").on(table.status, table.createdAt)],
);

export const communityComments = pgTable(
  "community_comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => communityPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    authorNameSnapshot: varchar("author_name_snapshot", { length: 140 }).notNull(),
    body: text("body").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("PUBLISHED"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("idx_community_comments_post").on(table.postId, table.createdAt)],
);

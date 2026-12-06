export * from './auth-schema'
export * from './profile-schema'
import {
  pgTable,
  text,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex
} from 'drizzle-orm/pg-core'
import { authUser } from './auth-schema'
export const projects = pgTable(
  'project',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull(),
    repository: text('repository'),
    tunnelUrl: text('tunnel_url'),
    hosting: text('hosting').notNull().default(''),
    notes: text('notes').notNull().default(''),
    resources: jsonb('resources')
      .$type<{ label: string; url: string }[]>()
      .notNull()
      .default([]),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (t) => [index('project_owner_idx').on(t.ownerId)]
)
export const domains = pgTable(
  'domain',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    hostname: text('hostname').notNull(),
    purpose: text('purpose').notNull()
  },
  (t) => [
    uniqueIndex('domain_project_hostname_idx').on(t.projectId, t.hostname)
  ]
)

import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const campaigns = sqliteTable('campaigns', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  guildId: text('guild_id').notNull(),
  activeChannelId: text('active_channel_id'),
  joinCode: text('join_code').notNull().unique(),
  name: text('name').notNull(),
  dmUserId: text('dm_user_id').notNull(),
  status: text('status', { enum: ['ACTIVE', 'PAUSED', 'ENDED'] }).notNull(),
  notes: text('notes').notNull().default(''),
  updatedAt: text('updated_at').notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex('campaigns_active_channel_idx').on(table.activeChannelId)
    .where(sql`status = 'ACTIVE' AND active_channel_id IS NOT NULL`),
]);

export const characters = sqliteTable('characters', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: integer('campaign_id').notNull().references(() => campaigns.id),
  guildId: text('guild_id').notNull(),
  userId: text('user_id').notNull(),
  name: text('name').notNull(),
  maxHp: integer('max_hp').notNull(),
  currentHp: integer('current_hp').notNull(),
  tempHp: integer('temp_hp').notNull().default(0),
  ac: integer('ac').notNull(),
  spellSlotsJson: text('spell_slots_json').notNull(),
}, (table) => [
  uniqueIndex('characters_campaign_user_name_idx').on(table.campaignId, table.userId, table.name),
]);

export const campaignMembers = sqliteTable('campaign_members', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: integer('campaign_id').notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull(),
  characterId: integer('character_id').references(() => characters.id, { onDelete: 'set null' }),
  joinedAt: text('joined_at').notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex('campaign_members_campaign_user_idx').on(table.campaignId, table.userId),
]);

export const combats = sqliteTable('combats', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: integer('campaign_id').notNull().references(() => campaigns.id),
  guildId: text('guild_id').notNull(),
  channelId: text('channel_id').notNull(),
  messageId: text('message_id'),
  round: integer('round').notNull().default(1),
  currentTurnIndex: integer('current_turn_index').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
});

export const botSettings = sqliteTable('bot_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const combatants = sqliteTable('combatants', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  combatId: integer('combat_id').notNull().references(() => combats.id, { onDelete: 'cascade' }),
  characterId: integer('character_id').references(() => characters.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  initiative: integer('initiative').notNull(),
  hp: integer('hp').notNull(),
  maxHp: integer('max_hp').notNull(),
  isPlayer: integer('is_player', { mode: 'boolean' }).notNull(),
  conditionsJson: text('conditions_json').notNull().default('[]'),
});

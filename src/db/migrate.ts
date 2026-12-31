import { randomInt } from 'node:crypto';
import { sqlite } from './index.js';

interface GuildRow {
  guild_id: string;
}

interface UserRow {
  user_id: string;
}

interface CharacterRow {
  id: number;
  user_id: string;
}

function tableHasColumn(table: string, column: string): boolean {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return columns.some((entry) => entry.name === column);
}

function createJoinCode(): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let suffix = '';
    for (let index = 0; index < 3; index += 1) suffix += alphabet[randomInt(alphabet.length)];
    const code = `DND-${suffix}`;
    const existing = sqlite.prepare('SELECT 1 FROM campaigns WHERE join_code = ?').get(code);
    if (!existing) return code;
  }
  throw new Error('Could not generate a unique campaign join code.');
}

export function migrateDatabase(): void {
  const migrate = sqlite.transaction(() => {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        active_channel_id TEXT,
        join_code TEXT NOT NULL UNIQUE CHECK (join_code GLOB 'DND-[A-Z0-9][A-Z0-9][A-Z0-9]'),
        name TEXT NOT NULL,
        dm_user_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PAUSED', 'ENDED')),
        notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS characters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER REFERENCES campaigns(id),
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        max_hp INTEGER NOT NULL CHECK (max_hp > 0),
        current_hp INTEGER NOT NULL CHECK (current_hp >= 0),
        temp_hp INTEGER NOT NULL DEFAULT 0 CHECK (temp_hp >= 0),
        ac INTEGER NOT NULL CHECK (ac >= 0),
        spell_slots_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS combats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER REFERENCES campaigns(id),
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT,
        round INTEGER NOT NULL DEFAULT 1,
        current_turn_index INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS combatants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        combat_id INTEGER NOT NULL REFERENCES combats(id) ON DELETE CASCADE,
        character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        initiative INTEGER NOT NULL,
        hp INTEGER NOT NULL,
        max_hp INTEGER NOT NULL,
        is_player INTEGER NOT NULL,
        conditions_json TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE IF NOT EXISTS campaign_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL,
        joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS bot_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    if (!tableHasColumn('characters', 'campaign_id')) {
      sqlite.exec('ALTER TABLE characters ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id)');
    }
    if (!tableHasColumn('combats', 'campaign_id')) {
      sqlite.exec('ALTER TABLE combats ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id)');
    }
    if (!tableHasColumn('combatants', 'character_id')) {
      sqlite.exec('ALTER TABLE combatants ADD COLUMN character_id INTEGER REFERENCES characters(id) ON DELETE SET NULL');
    }

    const legacyGuilds = sqlite.prepare(`
      SELECT guild_id FROM characters WHERE campaign_id IS NULL
      UNION
      SELECT guild_id FROM combats WHERE campaign_id IS NULL
    `).all() as GuildRow[];
    for (const { guild_id: guildId } of legacyGuilds) {
      const dm = sqlite.prepare('SELECT user_id FROM characters WHERE guild_id = ? ORDER BY id LIMIT 1').get(guildId) as UserRow | undefined;
      const campaignId = sqlite.prepare(`
        INSERT INTO campaigns (guild_id, join_code, name, dm_user_id, status, notes)
        VALUES (?, ?, ?, ?, 'PAUSED', 'Imported from the pre-campaign database.')
      `).run(guildId, createJoinCode(), 'Imported Campaign', dm?.user_id ?? 'legacy-import').lastInsertRowid;
      sqlite.prepare('UPDATE characters SET campaign_id = ? WHERE guild_id = ? AND campaign_id IS NULL').run(campaignId, guildId);
      sqlite.prepare('UPDATE combats SET campaign_id = ? WHERE guild_id = ? AND campaign_id IS NULL').run(campaignId, guildId);
      const members = sqlite.prepare(`
        SELECT id, user_id FROM characters
        WHERE guild_id = ? AND campaign_id = ?
        GROUP BY user_id ORDER BY id
      `).all(guildId, campaignId) as CharacterRow[];
      const addMember = sqlite.prepare(`
        INSERT OR IGNORE INTO campaign_members (campaign_id, user_id, character_id)
        VALUES (?, ?, ?)
      `);
      for (const member of members) addMember.run(campaignId, member.user_id, member.id);
    }

    sqlite.exec(`
      DROP INDEX IF EXISTS characters_guild_user_name_idx;
      CREATE UNIQUE INDEX IF NOT EXISTS characters_campaign_user_name_idx
        ON characters (campaign_id, user_id, name);
      CREATE UNIQUE INDEX IF NOT EXISTS campaign_members_campaign_user_idx
        ON campaign_members (campaign_id, user_id);
      CREATE UNIQUE INDEX IF NOT EXISTS campaigns_active_channel_idx
        ON campaigns (active_channel_id)
        WHERE status = 'ACTIVE' AND active_channel_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS combats_campaign_active_idx
        ON combats (campaign_id, is_active);
      CREATE INDEX IF NOT EXISTS combatants_combat_idx ON combatants (combat_id);
    `);
    sqlite.exec(`
      UPDATE combatants
      SET character_id = (
        SELECT characters.id
        FROM characters
        JOIN campaign_members
          ON campaign_members.character_id = characters.id
        JOIN combats ON combats.id = combatants.combat_id
        WHERE characters.campaign_id = combats.campaign_id
          AND characters.name = combatants.name
          AND campaign_members.campaign_id = combats.campaign_id
        ORDER BY characters.id
        LIMIT 1
      )
      WHERE character_id IS NULL AND is_player = 1;
    `);
  });
  migrate();
}

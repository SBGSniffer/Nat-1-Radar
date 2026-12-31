import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { characters } from '../db/schema.js';

export interface SpellSlot {
  max: number;
  used: number;
}
export type SpellSlots = Record<number, SpellSlot>;
export type Character = typeof characters.$inferSelect;

export function parseSpellSlots(value: string): SpellSlots {
  const parsed: unknown = JSON.parse(value);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Stored spell slots are invalid.');
  }
  const slots: SpellSlots = {};
  for (const [levelText, slotValue] of Object.entries(parsed as Record<string, unknown>)) {
    const level = Number(levelText);
    const slot = z.object({
      max: z.number().int().nonnegative(),
      used: z.number().int().nonnegative(),
    }).safeParse(slotValue);
    if (!Number.isInteger(level) || level < 1 || level > 9 || !slot.success || slot.data.used > slot.data.max) {
      throw new Error('Stored spell slots are invalid.');
    }
    slots[level] = slot.data;
  }
  return slots;
}

export function createCharacter(input: {
  campaignId: number;
  guildId: string;
  userId: string;
  name: string;
  maxHp: number;
  ac: number;
  spellSlots: SpellSlots;
  isAdmin: boolean;
}): Character {
  const created = db.transaction((tx) => {
    if (!input.isAdmin) {
      const characterCount = tx.select({ count: sql<number>`count(*)` }).from(characters).where(and(
        eq(characters.guildId, input.guildId),
        eq(characters.userId, input.userId),
      )).get()?.count ?? 0;
      if (characterCount >= 5) {
        throw new Error('You have reached the 5-character limit for this server. Run `/character delete` on an unused character first.');
      }
    }
    const [character] = tx.insert(characters).values({
      campaignId: input.campaignId,
      guildId: input.guildId,
      userId: input.userId,
      name: input.name,
      maxHp: input.maxHp,
      currentHp: input.maxHp,
      tempHp: 0,
      ac: input.ac,
      spellSlotsJson: JSON.stringify(input.spellSlots),
    }).returning().all();
    return character;
  });
  if (!created) throw new Error('Character could not be created.');
  return created;
}

export function listCharacters(campaignId: number, guildId: string, userId: string): Character[] {
  return db.select().from(characters).where(and(
    eq(characters.campaignId, campaignId),
    eq(characters.guildId, guildId),
    eq(characters.userId, userId),
  )).all();
}

export function getCharacter(campaignId: number, guildId: string, userId: string, name?: string): Character {
  const owned = listCharacters(campaignId, guildId, userId);
  const character = name
    ? owned.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())
    : owned[0];
  if (!character) throw new Error(name ? `Character "${name}" was not found.` : 'Create a character first.');
  return character;
}

export function updateCharacter(character: Character, changes: Partial<Pick<Character, 'currentHp' | 'tempHp' | 'spellSlotsJson'>>): Character {
  const [updated] = db.update(characters).set(changes).where(eq(characters.id, character.id)).returning().all();
  if (!updated) throw new Error('Character could not be updated.');
  return updated;
}

export function deleteCharacter(campaignId: number, guildId: string, userId: string, name: string): void {
  const character = getCharacter(campaignId, guildId, userId, name);
  const removed = db.delete(characters).where(eq(characters.id, character.id)).returning().all();
  if (removed.length === 0) throw new Error(`Character "${name}" was not found.`);
}

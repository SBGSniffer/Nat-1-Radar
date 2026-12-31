import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { campaignMembers, campaigns, characters, combatants, combats } from '../db/schema.js';
import { CONDITIONS, type Condition } from '../utils/constants.js';

export type Combat = typeof combats.$inferSelect;
export type Combatant = typeof combatants.$inferSelect;

export function getActiveCombat(campaignId: number, guildId: string, channelId: string): Combat {
  const [combat] = db.select().from(combats).where(and(
    eq(combats.campaignId, campaignId),
    eq(combats.guildId, guildId),
    eq(combats.channelId, channelId),
    eq(combats.isActive, true),
  )).all();
  if (!combat) throw new Error('There is no active combat in this channel.');
  return combat;
}

export function startCombat(campaignId: number, guildId: string, channelId: string): Combat {
  const active = db.select().from(combats).where(and(
    eq(combats.campaignId, campaignId),
    eq(combats.guildId, guildId),
    eq(combats.channelId, channelId),
    eq(combats.isActive, true),
  )).all();
  if (active.length > 0) throw new Error('An encounter is already active in this channel.');
  const [combat] = db.insert(combats).values({ campaignId, guildId, channelId }).returning().all();
  if (!combat) throw new Error('Combat could not be started.');
  return combat;
}

export function getCombatants(combatId: number): Combatant[] {
  return db.select().from(combatants).where(eq(combatants.combatId, combatId))
    .orderBy(desc(combatants.initiative), asc(combatants.id)).all();
}

export function getActiveCombatInChannel(guildId: string, channelId: string): Combat | undefined {
  const campaign = db.select().from(campaigns).where(and(
    eq(campaigns.guildId, guildId),
    eq(campaigns.activeChannelId, channelId),
    eq(campaigns.status, 'ACTIVE'),
  )).get();
  if (campaign) {
    const current = db.select().from(combats).where(and(
      eq(combats.campaignId, campaign.id),
      eq(combats.isActive, true),
    )).orderBy(desc(combats.id)).get();
    if (current) return current;
  }
  return db.select().from(combats).where(and(
    eq(combats.guildId, guildId),
    eq(combats.channelId, channelId),
    eq(combats.isActive, true),
  )).orderBy(desc(combats.id)).get();
}

export function getActiveCombatById(combatId: number): Combat | undefined {
  return db.select().from(combats).where(and(
    eq(combats.id, combatId),
    eq(combats.isActive, true),
  )).get();
}

export function addCombatant(combatId: number, input: {
  name: string; initiative: number; hp: number; isPlayer: boolean; userId: string; characterId?: number;
}): Combatant {
  if (input.hp < 1) throw new Error('HP must be at least 1.');
  const combat = db.select().from(combats).where(eq(combats.id, combatId)).get();
  if (!combat || !combat.isActive) throw new Error('This encounter is no longer active.');
  let characterId = input.characterId;
  if (characterId !== undefined) {
    const character = db.select().from(characters).where(and(
      eq(characters.id, characterId),
      eq(characters.campaignId, combat.campaignId),
    )).get();
    if (!character) throw new Error('That character does not belong to this campaign.');
  } else if (input.isPlayer) {
    const matches = db.select({ character: characters }).from(campaignMembers)
      .innerJoin(characters, eq(characters.id, campaignMembers.characterId))
      .where(and(
        eq(campaignMembers.campaignId, combat.campaignId),
        eq(characters.userId, input.userId),
        eq(characters.name, input.name),
      )).all();
    if (matches.length === 1) characterId = matches[0]?.character.id;
  }
  const previousOrder = getCombatants(combatId);
  const preserveActive = combat.round > 1 || combat.currentTurnIndex > 0;
  const activeId = preserveActive ? previousOrder[combat.currentTurnIndex]?.id : undefined;
  const [combatant] = db.insert(combatants).values({
    combatId,
    name: input.name,
    initiative: input.initiative,
    hp: input.hp,
    isPlayer: input.isPlayer,
    characterId: characterId ?? null,
    maxHp: input.hp,
    conditionsJson: '[]',
  }).returning().all();
  if (!combatant) throw new Error('Combatant could not be added.');
  if (activeId !== undefined) {
    const nextOrder = getCombatants(combatId);
    const nextIndex = nextOrder.findIndex((item) => item.id === activeId);
    if (nextIndex >= 0 && nextIndex !== combat.currentTurnIndex) {
      db.update(combats).set({ currentTurnIndex: nextIndex }).where(eq(combats.id, combatId)).run();
    }
  }
  return combatant;
}

export function changeTurn(combatId: number, direction: 1 | -1): Combat {
  const combat = db.select().from(combats).where(eq(combats.id, combatId)).get();
  if (!combat || !combat.isActive) throw new Error('This encounter is no longer active.');
  const roster = getCombatants(combatId);
  if (roster.length === 0) throw new Error('Add at least one combatant before advancing turns.');
  let index = (combat.currentTurnIndex + direction + roster.length) % roster.length;
  let round = combat.round;
  if (direction === 1 && index === 0) round += 1;
  if (direction === -1 && combat.currentTurnIndex === 0) round = Math.max(1, round - 1);
  const [updated] = db.update(combats).set({ currentTurnIndex: index, round })
    .where(eq(combats.id, combatId)).returning().all();
  if (!updated) throw new Error('Turn could not be updated.');
  return updated;
}

export function setTrackerMessage(combatId: number, messageId: string): void {
  db.update(combats).set({ messageId }).where(eq(combats.id, combatId)).run();
}

export function toggleCondition(combatId: number, name: string, condition: Condition): boolean {
  const targetName = name.toLowerCase();
  const target = getCombatants(combatId).find((item) => item.name.toLowerCase() === targetName);
  if (!target) throw new Error(`Combatant "${name}" was not found.`);
  const parsed: unknown = JSON.parse(target.conditionsJson);
  if (!Array.isArray(parsed) || !parsed.every((item): item is Condition => CONDITIONS.some((condition) => condition === item))) {
    throw new Error('Stored combat conditions are invalid.');
  }
  const hasCondition = parsed.includes(condition);
  const next = hasCondition ? parsed.filter((item) => item !== condition) : [...parsed, condition];
  db.update(combatants).set({ conditionsJson: JSON.stringify(next) })
    .where(eq(combatants.id, target.id)).run();
  return !hasCondition;
}

export function removeCombatant(combatId: number, name: string): void {
  const combat = db.select().from(combats).where(eq(combats.id, combatId)).get();
  if (!combat || !combat.isActive) throw new Error('This encounter is no longer active.');
  const previousOrder = getCombatants(combatId);
  const activeId = previousOrder[combat.currentTurnIndex]?.id;
  const target = getCombatants(combatId).find((item) => item.name.toLowerCase() === name.toLowerCase());
  if (!target) throw new Error(`Combatant "${name}" was not found.`);
  db.delete(combatants).where(eq(combatants.id, target.id)).run();
  const nextOrder = getCombatants(combatId);
  if (nextOrder.length === 0) {
    db.update(combats).set({ currentTurnIndex: 0 }).where(eq(combats.id, combatId)).run();
    return;
  }
  const activeIndex = activeId === undefined
    ? -1
    : nextOrder.findIndex((item) => item.id === activeId);
  const nextIndex = activeIndex >= 0 ? activeIndex : Math.min(combat.currentTurnIndex, nextOrder.length - 1);
  db.update(combats).set({ currentTurnIndex: nextIndex }).where(eq(combats.id, combatId)).run();
}

export function endCombat(combatId: number): void {
  const changed = db.update(combats).set({ isActive: false }).where(and(
    eq(combats.id, combatId),
    eq(combats.isActive, true),
  )).returning().all();
  if (changed.length === 0) throw new Error('This encounter is no longer active.');
}

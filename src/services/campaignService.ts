import { randomInt } from 'node:crypto';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { campaignMembers, campaigns, characters, combats, combatants } from '../db/schema.js';

export type Campaign = typeof campaigns.$inferSelect;
export type CampaignMember = typeof campaignMembers.$inferSelect;
export type CampaignCombat = typeof combats.$inferSelect;

const CAMPAIGN_CREATE_COOLDOWN_MS = 60_000;
const MAX_OPEN_CAMPAIGNS_PER_DM = 2;
const campaignCreateCooldowns = new Map<string, number>();

export interface CampaignMemberSummary {
  userId: string;
  characterId: number | null;
  characterName: string | null;
  currentHp: number | null;
  maxHp: number | null;
  spellSlotsJson: string | null;
}

function makeJoinCode(): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let suffix = '';
  for (let index = 0; index < 3; index += 1) suffix += alphabet[randomInt(alphabet.length)];
  return `DND-${suffix}`;
}

export function getActiveCampaign(guildId: string, channelId: string): Campaign {
  const [campaign] = db.select().from(campaigns).where(and(
    eq(campaigns.guildId, guildId),
    eq(campaigns.activeChannelId, channelId),
    eq(campaigns.status, 'ACTIVE'),
  )).all();
  if (!campaign) throw new Error('There is no active campaign in this channel.');
  return campaign;
}

export function findActiveCampaign(guildId: string, channelId: string): Campaign | undefined {
  return db.select().from(campaigns).where(and(
    eq(campaigns.guildId, guildId),
    eq(campaigns.activeChannelId, channelId),
    eq(campaigns.status, 'ACTIVE'),
  )).get();
}

export function getCampaignById(campaignId: number): Campaign {
  const campaign = db.select().from(campaigns).where(eq(campaigns.id, campaignId)).get();
  if (!campaign) throw new Error('Campaign was not found.');
  return campaign;
}

export function findCampaign(guildId: string, codeOrName: string): Campaign {
  const normalized = codeOrName.trim();
  const matches = db.select().from(campaigns).where(and(
    eq(campaigns.guildId, guildId),
    or(
      eq(campaigns.joinCode, normalized.toUpperCase()),
      sql`lower(${campaigns.name}) = lower(${normalized})`,
    ),
  )).all();
  if (matches.length === 0) throw new Error(`No campaign matched "${normalized}".`);
  if (matches.length > 1) throw new Error(`More than one campaign is named "${normalized}". Use its join code instead.`);
  const [campaign] = matches;
  if (!campaign) throw new Error('Campaign was not found.');
  return campaign;
}

export function createCampaign(input: {
  guildId: string;
  channelId: string;
  dmUserId: string;
  name: string;
  isAdmin: boolean;
}): Campaign {
  const occupied = findActiveCampaign(input.guildId, input.channelId);
  if (occupied) throw new Error(`Channel is locked by **${occupied.name}**, DM <@${occupied.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end first, or use a different free text channel.`);

  const now = Date.now();
  for (const [userId, expiresAt] of campaignCreateCooldowns) {
    if (expiresAt <= now) campaignCreateCooldowns.delete(userId);
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = makeJoinCode();
    try {
      const campaign = db.transaction((tx) => {
        if (!input.isAdmin) {
          const activeCount = tx.select({ count: sql<number>`count(*)` }).from(campaigns).where(and(
            eq(campaigns.guildId, input.guildId),
            eq(campaigns.dmUserId, input.dmUserId),
            inArray(campaigns.status, ['ACTIVE', 'PAUSED']),
          )).get()?.count ?? 0;
          if (activeCount >= MAX_OPEN_CAMPAIGNS_PER_DM) {
            throw new Error('You already have 2 active or paused campaigns in this server. Run `/campaign end` on an existing campaign first.');
          }
          const expiresAt = campaignCreateCooldowns.get(input.dmUserId);
          if (expiresAt && expiresAt > Date.now()) {
            const remainingSeconds = Math.ceil((expiresAt - Date.now()) / 1_000);
            throw new Error(`Campaign creation is on cooldown. Try again in ${remainingSeconds} second(s).`);
          }
        }
        const [created] = tx.insert(campaigns).values({
          guildId: input.guildId,
          activeChannelId: input.channelId,
          joinCode: code,
          name: input.name,
          dmUserId: input.dmUserId,
          status: 'ACTIVE',
        }).returning().all();
        if (!created) throw new Error('Campaign could not be created.');
        tx.insert(campaignMembers).values({
          campaignId: created.id,
          userId: input.dmUserId,
        }).run();
        return created;
      });
      if (!input.isAdmin) campaignCreateCooldowns.set(input.dmUserId, Date.now() + CAMPAIGN_CREATE_COOLDOWN_MS);
      return campaign;
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes('campaigns.active_channel')) {
        const active = findActiveCampaign(input.guildId, input.channelId);
        if (active) throw new Error(`Channel is locked by **${active.name}**, DM <@${active.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end first, or use a different free text channel.`);
      }
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed: campaigns.join_code')) continue;
      throw error;
    }
  }
  throw new Error('Could not generate a unique campaign join code. Please retry.');
}

export function joinCampaign(campaign: Campaign, userId: string, characterName?: string): CampaignMember {
  if (campaign.status === 'ENDED') throw new Error('This campaign has ended and is closed to new members.');
  const existing = db.select().from(campaignMembers).where(and(
    eq(campaignMembers.campaignId, campaign.id),
    eq(campaignMembers.userId, userId),
  )).get();
  if (existing && !characterName) return existing;

  let characterId: number | null = null;
  if (characterName) {
    const character = db.select().from(characters).where(and(
      eq(characters.campaignId, campaign.id),
      eq(characters.userId, userId),
      sql`lower(${characters.name}) = lower(${characterName})`,
    )).get();
    if (!character) throw new Error(`You do not own a character named "${characterName}" in this campaign.`);
    characterId = character.id;
  } else {
    const character = db.select().from(characters).where(and(
      eq(characters.campaignId, campaign.id),
      eq(characters.userId, userId),
    )).orderBy(asc(characters.id)).get();
    characterId = character?.id ?? null;
  }
  if (existing) {
    if (characterId !== null) {
      const [updated] = db.update(campaignMembers).set({ characterId })
        .where(eq(campaignMembers.id, existing.id)).returning().all();
      if (!updated) throw new Error('Campaign membership could not be updated.');
      return updated;
    }
    return existing;
  }
  const [member] = db.insert(campaignMembers).values({
    campaignId: campaign.id,
    userId,
    characterId,
  }).returning().all();
  if (!member) throw new Error('Campaign membership could not be created.');
  return member;
}

export function leaveCampaign(campaignId: number, userId: string): void {
  const removed = db.delete(campaignMembers).where(and(
    eq(campaignMembers.campaignId, campaignId),
    eq(campaignMembers.userId, userId),
  )).returning().all();
  if (removed.length === 0) throw new Error('You are not a member of this campaign.');
}

export function getMemberCampaigns(guildId: string, userId: string): Campaign[] {
  return db.select({ campaign: campaigns }).from(campaignMembers)
    .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
    .where(and(eq(campaigns.guildId, guildId), eq(campaignMembers.userId, userId)))
    .orderBy(desc(campaignMembers.joinedAt)).all()
    .map((row) => row.campaign);
}

export function getCampaignMembers(campaignId: number): CampaignMemberSummary[] {
  return db.select({
    userId: campaignMembers.userId,
    characterId: characters.id,
    characterName: characters.name,
    currentHp: characters.currentHp,
    maxHp: characters.maxHp,
    spellSlotsJson: characters.spellSlotsJson,
  }).from(campaignMembers)
    .leftJoin(characters, eq(characters.id, campaignMembers.characterId))
    .where(eq(campaignMembers.campaignId, campaignId)).all();
}

export function setMemberCharacter(campaignId: number, userId: string, characterId: number): void {
  const updated = db.update(campaignMembers).set({ characterId }).where(and(
    eq(campaignMembers.campaignId, campaignId),
    eq(campaignMembers.userId, userId),
  )).returning().all();
  if (updated.length === 0) throw new Error('Join this campaign before creating a character.');
}

export function pauseCampaign(campaign: Campaign, notes?: string): Campaign {
  const nextNotes = notes?.trim()
    ? `${campaign.notes ? `${campaign.notes}\n\n` : ''}[${new Date().toISOString()}] ${notes.trim()}`
    : campaign.notes;
  const [updated] = db.update(campaigns).set({
    status: 'PAUSED',
    activeChannelId: null,
    notes: nextNotes,
    updatedAt: new Date().toISOString(),
  }).where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'ACTIVE'))).returning().all();
  if (!updated) throw new Error('Campaign is no longer active.');
  return updated;
}

export function resumeCampaign(campaign: Campaign, channelId: string): Campaign {
  if (campaign.status === 'ENDED') throw new Error('An ended campaign cannot be resumed.');
  const occupied = findActiveCampaign(campaign.guildId, channelId);
  if (occupied && occupied.id !== campaign.id) {
    throw new Error(`Channel is locked by **${occupied.name}**, DM <@${occupied.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end first, or use a different free text channel.`);
  }
  if (campaign.status === 'ACTIVE' && campaign.activeChannelId !== channelId) {
    throw new Error(`**${campaign.name}** is already active in <#${campaign.activeChannelId}> under DM <@${campaign.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end there before resuming it in another channel.`);
  }
  if (campaign.status === 'ACTIVE') return campaign;
  let updated: Campaign | undefined;
  try {
    updated = db.transaction((tx) => {
      const [resumed] = tx.update(campaigns).set({
        status: 'ACTIVE',
        activeChannelId: channelId,
        updatedAt: new Date().toISOString(),
      }).where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'PAUSED'))).returning().all();
      if (!resumed) return undefined;
      tx.update(combats).set({ channelId, messageId: null }).where(and(
        eq(combats.campaignId, campaign.id),
        eq(combats.isActive, true),
      )).run();
      return resumed;
    });
  } catch (error: unknown) {
    const active = findActiveCampaign(campaign.guildId, channelId);
    if (active && active.id !== campaign.id) {
      throw new Error(`Channel is locked by **${active.name}**, DM <@${active.dmUserId}>. The current DM or an Admin must run /campaign pause or /campaign end first, or use a different free text channel.`);
    }
    throw error;
  }
  if (!updated) throw new Error('Campaign could not be resumed; check whether another session changed its status.');
  return updated;
}

export function getActiveCampaignCombat(campaignId: number): CampaignCombat | undefined {
  return db.select().from(combats).where(and(
    eq(combats.campaignId, campaignId),
    eq(combats.isActive, true),
  )).orderBy(desc(combats.id)).get();
}

export function endCampaign(campaign: Campaign): { campaign: Campaign; combatCount: number } {
  return db.transaction((tx) => {
    const [updated] = tx.update(campaigns).set({
      status: 'ENDED',
      activeChannelId: null,
      updatedAt: new Date().toISOString(),
    }).where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'ACTIVE'))).returning().all();
    if (!updated) throw new Error('Campaign is no longer active.');
    const ended = tx.update(combats).set({ isActive: false }).where(and(
      eq(combats.campaignId, campaign.id),
      eq(combats.isActive, true),
    )).returning().all();
    return { campaign: updated, combatCount: ended.length };
  });
}

export function getCampaignCombatState(campaignId: number): string {
  const combat = db.select().from(combats).where(and(
    eq(combats.campaignId, campaignId),
    eq(combats.isActive, true),
  )).get();
  if (!combat) return 'No active combat.';
  const roster = db.select().from(combatants).where(eq(combatants.combatId, combat.id))
    .orderBy(desc(combatants.initiative), asc(combatants.id)).all();
  const active = roster[combat.currentTurnIndex];
  return `Round ${combat.round}: ${roster.length} combatant(s)${active ? `; current turn: ${active.name}` : ''}.`;
}

export function listCampaigns(guildId: string): Array<{ campaign: Campaign; memberCount: number }> {
  const rows = db.select({
    campaign: campaigns,
    memberCount: sql<number>`count(${campaignMembers.id})`,
  }).from(campaigns)
    .leftJoin(campaignMembers, eq(campaignMembers.campaignId, campaigns.id))
    .where(eq(campaigns.guildId, guildId))
    .groupBy(campaigns.id)
    .orderBy(desc(campaigns.updatedAt)).all();
  return rows;
}

export function getCampaignMembersSummary(campaignId: number): string {
  const members = getCampaignMembers(campaignId);
  return members.map((member) => {
    if (member.characterName === null) return `<@${member.userId}> — no character linked`;
    return `<@${member.userId}> — **${member.characterName}**, HP ${member.currentHp}/${member.maxHp}`;
  }).join('\n') || 'No registered members.';
}

export function getActiveCombatCharacterOwner(campaignId: number): string | undefined {
  const combat = db.select().from(combats).where(and(
    eq(combats.campaignId, campaignId),
    eq(combats.isActive, true),
  )).get();
  if (!combat) return undefined;
  const roster = db.select().from(combatants).where(eq(combatants.combatId, combat.id))
    .orderBy(desc(combatants.initiative), asc(combatants.id)).all();
  const active = roster[combat.currentTurnIndex];
  if (!active?.isPlayer || active.characterId === null) return undefined;
  const owner = db.select({ userId: characters.userId }).from(characters)
    .innerJoin(campaignMembers, eq(campaignMembers.userId, characters.userId))
    .where(and(
    eq(campaignMembers.campaignId, campaignId),
    eq(characters.campaignId, campaignId),
    eq(characters.id, active.characterId),
  )).get();
  return owner?.userId;
}

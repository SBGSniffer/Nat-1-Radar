import { and, eq } from 'drizzle-orm';
import type { Campaign } from '../services/campaignService.js';
import { db } from '../db/index.js';
import { campaignMembers } from '../db/schema.js';
import type { GuildMemberLike } from './permissions.js';
import { hasAdminAccess } from './permissions.js';

export function isCampaignDmOrAdmin(campaign: Campaign, userId: string, member: GuildMemberLike | null): boolean {
  return campaign.dmUserId === userId || hasAdminAccess(member);
}

export function requireCampaignAccess(
  campaign: Campaign,
  userId: string,
  member: GuildMemberLike | null,
): void {
  if (isCampaignDmOrAdmin(campaign, userId, member)) return;
  const membership = db.select().from(campaignMembers).where(and(
    eq(campaignMembers.campaignId, campaign.id),
    eq(campaignMembers.userId, userId),
  )).get();
  if (!membership) throw new Error('Join this campaign before using its characters or combat tracker.');
}

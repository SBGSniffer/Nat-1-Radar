import {
  PermissionsBitField,
  type APIInteractionGuildMember,
  type GuildMember,
} from 'discord.js';
import { env } from '../config/env.js';

export type GuildMemberLike = GuildMember | APIInteractionGuildMember;

export function hasAdminAccess(member: GuildMemberLike | null): boolean {
  if (!member) return false;
  const hasAdminRole = Array.isArray(member.roles)
    ? member.roles.includes(env.ADMIN_ROLE_ID)
    : member.roles.cache.has(env.ADMIN_ROLE_ID);
  const permissions = typeof member.permissions === 'string'
    ? new PermissionsBitField(BigInt(member.permissions))
    : member.permissions;
  return hasAdminRole
    || permissions.has(PermissionsBitField.Flags.Administrator)
    || permissions.has(PermissionsBitField.Flags.ManageGuild);
}

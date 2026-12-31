import 'dotenv/config';
import { z } from 'zod';

const environmentSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().min(1),
  ADMIN_ROLE_ID: z.preprocess(
    (value: unknown) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().regex(/^\d{17,20}$/).default('946128379399245854'),
  ),
  ERROR_LOG_CHANNEL_ID: z.preprocess(
    (value: unknown) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().regex(/^\d{17,20}$/).optional(),
  ),
  DEV_GUILD_ID: z.preprocess(
    (value: unknown) => typeof value === 'string' && value.trim() === '' ? undefined : value,
    z.string().trim().min(1).optional(),
  ),
  DATABASE_URL: z.preprocess((value: unknown) => value === '' || value === undefined ? './data/dnd_campaign.db' : value, z.string().min(1)),
});

export const env = environmentSchema.parse(process.env);

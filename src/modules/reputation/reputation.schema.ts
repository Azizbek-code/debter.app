import { z } from 'zod';

export const consentSchema = z.object({
  consent: z.boolean(),
});

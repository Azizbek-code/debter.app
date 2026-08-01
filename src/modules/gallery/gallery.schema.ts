import { z } from 'zod';

export const uploadUrlSchema = z.object({
  fileName: z.string().min(1, 'Fayl nomi bo\'sh bo\'lmasligi kerak'),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp'], {
    errorMap: () => ({ message: 'Faqat JPEG, PNG va WebP formatlar ruxsat etilgan' }),
  }),
  customerId: z.string().uuid().optional(),
});

export const confirmSchema = z.object({
  imageKey: z.string().min(1, 'imageKey bo\'sh bo\'lmasligi kerak'),
  imageUrl: z.string().url('imageUrl noto\'g\'ri format'),
  customerId: z.string().uuid().optional(),
});

import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client } from '../../config/r2';
import { env } from '../../config/env';
import { query } from '../../config/database';
import crypto from 'crypto';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

export class GalleryService {
  async generateUploadUrl(userId: string, fileName: string, contentType: string, customerId?: string) {
    if (!ALLOWED_TYPES.includes(contentType)) {
      throw Object.assign(new Error('Faqat JPEG, PNG va WebP formatlar ruxsat etilgan'), { statusCode: 400 });
    }

    const bucket = env.R2_BUCKET_NAME;
    if (!bucket) {
      throw Object.assign(new Error('R2 bucket sozlanmagan'), { statusCode: 500 });
    }

    const ext = fileName.split('.').pop() || 'jpg';
    const imageKey = `gallery/${userId}/${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;

    const client = getR2Client();
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: imageKey,
      ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn: 600 });
    const imageUrl = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucket}/${imageKey}`;

    return { uploadUrl, imageKey, imageUrl };
  }

  async confirmUpload(userId: string, imageKey: string, imageUrl: string, customerId?: string) {
    const result = await query(
      `INSERT INTO ledger_images (id, user_id, customer_id, image_url, image_key, created_at)
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, NOW())
       RETURNING id, user_id as "userId", customer_id as "customerId", image_url as "imageUrl", image_key as "imageKey", created_at as "createdAt"`,
      [userId, customerId || null, imageUrl, imageKey]
    );

    return result.rows[0];
  }

  async list(userId: string, customerId?: string, page = 1, limit = 20) {
    const offset = (page - 1) * limit;

    let whereClause = 'WHERE user_id = $1';
    const params: any[] = [userId];

    if (customerId) {
      whereClause += ' AND customer_id = $2';
      params.push(customerId);
    }

    const countResult = await query(
      `SELECT COUNT(*) FROM ledger_images ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    const dataParams = [...params, limit, offset];
    const dataResult = await query(
      `SELECT id, user_id as "userId", customer_id as "customerId", image_url as "imageUrl", image_key as "imageKey", created_at as "createdAt"
       FROM ledger_images ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      dataParams
    );

    return { images: dataResult.rows, total, page, limit };
  }

  async delete(userId: string, id: string) {
    const result = await query(
      `SELECT id, image_key as "imageKey" FROM ledger_images WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Rasm topilmadi'), { statusCode: 404 });
    }

    const { imageKey } = result.rows[0];

    const bucket = env.R2_BUCKET_NAME;
    if (bucket) {
      try {
        const client = getR2Client();
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: imageKey }));
      } catch {
        // R2 dan o'chirishda xato bo'lsa ham DB dan o'chiramiz
      }
    }

    await query('DELETE FROM ledger_images WHERE id = $1 AND user_id = $2', [id, userId]);
  }
}

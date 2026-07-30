import * as admin from 'firebase-admin';
import { query } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';

// Initialize Firebase Admin conditionally
let firebaseApp: admin.app.App | null = null;

if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
  try {
    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert({
        projectId: env.FIREBASE_PROJECT_ID,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    });
    logger.info('Firebase Admin initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize Firebase Admin:', error);
  }
} else {
  logger.warn('Firebase credentials not configured. Push notifications will not be available.');
}

export class NotificationsService {
  async sendPushNotification(
    userId: string,
    title: string,
    body: string,
    data?: Record<string, string>
  ): Promise<{ success: number; failure: number }> {
    if (!firebaseApp) {
      logger.warn('Firebase not initialized. Cannot send push notification.');
      return { success: 0, failure: 0 };
    }

    const result = await query(
      'SELECT fcm_token FROM device_tokens WHERE user_id = $1 AND is_active = true',
      [userId]
    );

    if (result.rows.length === 0) {
      logger.info(`No active device tokens found for user ${userId}`);
      return { success: 0, failure: 0 };
    }

    const tokens = result.rows.map((row: { fcm_token: string }) => row.fcm_token);

    const message: admin.messaging.MulticastMessage = {
      tokens,
      notification: { title, body },
      data: data || undefined,
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);

      // Handle invalid tokens
      if (response.failureCount > 0) {
        const failedTokens: string[] = [];
        response.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const errorCode = resp.error?.code;
            if (
              errorCode === 'messaging/invalid-registration-token' ||
              errorCode === 'messaging/registration-token-not-registered'
            ) {
              failedTokens.push(tokens[idx]);
            }
          }
        });

        // Deactivate invalid tokens
        if (failedTokens.length > 0) {
          await query(
            'UPDATE device_tokens SET is_active = false, updated_at = NOW() WHERE fcm_token = ANY($1)',
            [failedTokens]
          );
          logger.info(`Deactivated ${failedTokens.length} invalid FCM tokens for user ${userId}`);
        }
      }

      logger.info(
        `Push notification sent to user ${userId}: ${response.successCount} success, ${response.failureCount} failure`
      );

      return { success: response.successCount, failure: response.failureCount };
    } catch (error) {
      logger.error(`Failed to send push notification to user ${userId}:`, error);
      throw error;
    }
  }

  async sendBulkNotifications(
    userIds: string[],
    title: string,
    body: string
  ): Promise<{ totalSuccess: number; totalFailure: number }> {
    let totalSuccess = 0;
    let totalFailure = 0;

    for (const userId of userIds) {
      try {
        const result = await this.sendPushNotification(userId, title, body);
        totalSuccess += result.success;
        totalFailure += result.failure;
      } catch (error) {
        logger.error(`Failed to send bulk notification to user ${userId}:`, error);
        totalFailure++;
      }
    }

    return { totalSuccess, totalFailure };
  }

  async registerDevice(
    userId: string,
    fcmToken: string,
    platform: 'android' | 'ios' | 'web'
  ): Promise<{ id: string }> {
    const result = await query(
      `INSERT INTO device_tokens (user_id, fcm_token, platform, is_active)
       VALUES ($1, $2, $3, true)
       ON CONFLICT (user_id, fcm_token)
       DO UPDATE SET is_active = true, platform = $3, updated_at = NOW()
       RETURNING id`,
      [userId, fcmToken, platform]
    );

    logger.info(`Device registered for user ${userId} on platform ${platform}`);
    return { id: result.rows[0].id };
  }

  async removeDevice(userId: string, fcmToken: string): Promise<void> {
    await query(
      'UPDATE device_tokens SET is_active = false, updated_at = NOW() WHERE user_id = $1 AND fcm_token = $2',
      [userId, fcmToken]
    );

    logger.info(`Device token deactivated for user ${userId}`);
  }
}

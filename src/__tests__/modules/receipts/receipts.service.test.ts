jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../modules/telegram-bot/bot.service', () => ({
  sendTelegramPhoto: jest.fn(),
}));

import { ReceiptsService } from '../../../modules/receipts/receipts.service';
import { query } from '../../../config/database';
import { sendTelegramPhoto } from '../../../modules/telegram-bot/bot.service';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockSendPhoto = sendTelegramPhoto as jest.MockedFunction<typeof sendTelegramPhoto>;

describe('ReceiptsService', () => {
  let service: ReceiptsService;

  beforeEach(() => {
    service = new ReceiptsService();
    jest.clearAllMocks();
    mockSendPhoto.mockResolvedValue({ message_id: 1 });
  });

  describe('sendReceipt', () => {
    it('throws 404 when the customer is not found', async () => {
      mockQuery.mockResolvedValue({ rows: [] } as any);

      await expect(
        service.sendReceipt('owner-1', 'missing', 'eslatma', Buffer.from('png'))
      ).rejects.toMatchObject({ statusCode: 404 });

      expect(mockSendPhoto).not.toHaveBeenCalled();
    });

    it('throws 400 when the customer is not linked to the Telegram bot', async () => {
      mockQuery.mockResolvedValue({
        rows: [{ id: 'c1', name: 'Ikrom' }],
      } as any);

      await expect(
        service.sendReceipt('owner-1', 'c1', 'eslatma', Buffer.from('png'))
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(mockSendPhoto).not.toHaveBeenCalled();
    });

    it('sends the photo to the linked chat and records a sent reminder', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('FROM customers')) {
          return {
            rows: [
              {
                id: 'c1',
                name: 'Ikrom',
                owner_name: 'Ali',
                business_name: 'CHORSU DO\'KONI',
                customer_telegram_id: 'tg-1',
                customer_chat_id: 'chat-1',
              },
            ],
          } as any;
        }
        return { rows: [] } as any;
      }) as any);

      const result = await service.sendReceipt('owner-1', 'c1', 'Assalomu alaykum', Buffer.from('png'));

      expect(result).toEqual({ sent: true, channel: 'telegram', customer_name: 'Ikrom' });
      expect(mockSendPhoto).toHaveBeenCalledWith(
        'chat-1',
        Buffer.from('png'),
        expect.stringContaining('CHORSU DO\'KONI')
      );

      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO reminders'));
      expect(insertCall).toBeDefined();
      expect(String(insertCall![0])).toContain('sent');
    });
  });
});

jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../modules/ai/groq.client', () => ({
  transcribeAudio: jest.fn(),
  chatCompletion: jest.fn(),
  chatCompletionStream: jest.fn(),
  analyzeImage: jest.fn(),
}));

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  unlink: jest.fn((_path, cb) => cb && cb()),
  readFileSync: jest.fn(() => Buffer.from('test')),
}));

import { AIService } from '../../../modules/ai/ai.service';
import { query } from '../../../config/database';
import { transcribeAudio, chatCompletion } from '../../../modules/ai/groq.client';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockTranscribeAudio = transcribeAudio as jest.MockedFunction<typeof transcribeAudio>;
const mockChatCompletion = chatCompletion as jest.MockedFunction<typeof chatCompletion>;

describe('AIService', () => {
  let service: AIService;

  beforeEach(() => {
    service = new AIService();
    jest.clearAllMocks();
  });

  describe('processVoiceCommand', () => {
    it('extracts customer and amount from voice command', async () => {
      mockTranscribeAudio.mockResolvedValue('Alisher 50000 qarz');
      mockChatCompletion.mockResolvedValue(
        JSON.stringify({
          customer_name: 'Alisher',
          amount: 50000,
          type: 'debt',
          confidence: 0.9,
        })
      );

      // Mock logUsage
      mockQuery.mockResolvedValueOnce({ rows: [], command: '', rowCount: 0, oid: 0, fields: [] } as any);

      // Mock customer search for fuzzy matching
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'c1', name: 'Alisher Karimov' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.processVoiceCommand('owner-1', '/tmp/audio.mp3');

      expect(result.transcription).toBe('Alisher 50000 qarz');
      expect(result.extracted.customer_name).toBe('Alisher');
      expect(result.extracted.amount).toBe(50000);
      expect(result.extracted.type).toBe('debt');
      expect(mockTranscribeAudio).toHaveBeenCalledWith('/tmp/audio.mp3');
    });
  });

  describe('identifyCustomer', () => {
    it('returns fuzzy matches for customer name', async () => {
      mockQuery.mockResolvedValue({
        rows: [
          { id: 'c1', name: 'Alisher Karimov', phone: '+998901234567' },
          { id: 'c2', name: 'Ali Valiyev', phone: '+998907654321' },
          { id: 'c3', name: 'Bobur Toshmatov', phone: null },
        ],
        command: '',
        rowCount: 3,
        oid: 0,
        fields: [],
      } as any);

      const results = await service.identifyCustomer('owner-1', 'Alisher');

      expect(mockQuery).toHaveBeenCalledWith(
        'SELECT id, name, phone FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
        ['owner-1']
      );
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(5);
    });
  });

  describe('extractVoiceText', () => {
    it('matches an existing customer without re-transcribing', async () => {
      mockChatCompletion.mockResolvedValue(
        JSON.stringify({ customer_name: 'Azizbek', amount: 50000, type: 'debt', confidence: 0.8 })
      );
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'c1', name: 'Azizbek usta', phone: '+998901234567' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.extractVoiceText('owner-1', 'Azizbekdan 50 ming qarz');

      expect(mockTranscribeAudio).not.toHaveBeenCalled();
      expect(result.transcription).toBe('Azizbekdan 50 ming qarz');
      expect(result.extracted.customer_name).toBe('Azizbek');
      expect(result.extracted.amount).toBe(50000);
      expect(result.extracted.type).toBe('debt');
      expect(result.extracted.resolution).toBe('exact');
      expect(result.extracted.matched_customer?.name).toBe('Azizbek usta');
    });

    it('returns not_found when no existing customer matches', async () => {
      mockChatCompletion.mockResolvedValue(
        JSON.stringify({ customer_name: 'Rustam', amount: 30000, type: 'payment', confidence: 0.9 })
      );
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'c1', name: 'Azizbek usta', phone: null }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.extractVoiceText('owner-1', 'Rustam 30 ming berdi');

      expect(result.extracted.resolution).toBe('not_found');
      expect(result.extracted.matched_customer).toBeNull();
      expect(result.extracted.customer_name).toBe('Rustam');
    });
  });

  describe('confirmVoiceEntry', () => {
    it('saves a transaction to an existing customer', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'tx1', amount: 50000, type: 'debt' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.confirmVoiceEntry('owner-1', {
        customer_id: 'c1',
        amount: 50000,
        type: 'debt',
        transcription: 'Azizbekdan 50 ming qarz',
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO transactions'),
        ['owner-1', 'c1', 50000, 'debt', 'Ovozli buyruq: "Azizbekdan 50 ming qarz"']
      );
      expect(result.action_taken).toBe(true);
      expect(result.transaction.id).toBe('tx1');
    });

    it('creates a new customer when only a name is provided', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ id: 'c-new' }],
          command: '',
          rowCount: 1,
          oid: 0,
          fields: [],
        } as any)
        .mockResolvedValueOnce({
          rows: [{ id: 'tx2', amount: 15000, type: 'payment' }],
          command: '',
          rowCount: 1,
          oid: 0,
          fields: [],
        } as any);

      const result = await service.confirmVoiceEntry('owner-1', {
        new_customer_name: 'Test Yangi',
        amount: 15000,
        type: 'payment',
      });

      expect(mockQuery).toHaveBeenNthCalledWith(
        1,
        'INSERT INTO customers (owner_id, name) VALUES ($1, $2) RETURNING id',
        ['owner-1', 'Test Yangi']
      );
      expect(result.action_taken).toBe(true);
      expect(result.transaction.id).toBe('tx2');
    });

    it('throws 400 when no customer is provided', async () => {
      await expect(
        service.confirmVoiceEntry('owner-1', { amount: 1000, type: 'debt' })
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('generateReminderText', () => {
    it('respects formal tone', async () => {
      mockChatCompletion.mockResolvedValue('Hurmatli Alisher, sizda 50000 UZS qarz mavjud.');

      const result = await service.generateReminderText({
        customer_name: 'Alisher',
        amount: 50000,
        tone: 'formal',
        language: 'uz',
      });

      expect(result).toBe('Hurmatli Alisher, sizda 50000 UZS qarz mavjud.');
      expect(mockChatCompletion).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: expect.stringContaining('rasmiy, hurmatli ohangda'),
          }),
        ]),
        { temperature: 0.8 }
      );
    });

    it('respects friendly tone', async () => {
      mockChatCompletion.mockResolvedValue('Salom Alisher! 50000 qarzingiz bor edi.');

      const result = await service.generateReminderText({
        customer_name: 'Alisher',
        amount: 50000,
        tone: 'friendly',
        language: 'uz',
      });

      expect(result).toBe('Salom Alisher! 50000 qarzingiz bor edi.');
      expect(mockChatCompletion).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            content: expect.stringContaining("do'stona, samimiy ohangda"),
          }),
        ]),
        { temperature: 0.8 }
      );
    });

    it('respects urgent tone', async () => {
      mockChatCompletion.mockResolvedValue('Alisher, 50000 UZS qarzingizni zudlik bilan to\'lang!');

      const result = await service.generateReminderText({
        customer_name: 'Alisher',
        amount: 50000,
        tone: 'urgent',
        language: 'uz',
      });

      expect(result).toContain('Alisher');
      expect(mockChatCompletion).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            content: expect.stringContaining("qat'iy, jiddiy ohangda"),
          }),
        ]),
        { temperature: 0.8 }
      );
    });
  });
});

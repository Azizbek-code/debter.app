jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

jest.mock('../../../modules/ai/groq.client', () => ({
  chatCompletion: jest.fn(),
  chatCompletionStream: jest.fn(),
}));

jest.mock('../../../modules/ai/gemini.client', () => ({
  extractVoiceTransaction: jest.fn(),
  analyzeImage: jest.fn(),
}));

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  unlink: jest.fn((_path, cb) => cb && cb()),
  readFileSync: jest.fn(() => Buffer.from('test')),
}));

import { AIService, isConfirmation, detectClearIntent, detectReportIntent, formatFinancialSummary, stripPendingActionTags } from '../../../modules/ai/ai.service';
import { query } from '../../../config/database';
import { chatCompletion, chatCompletionStream } from '../../../modules/ai/groq.client';
import { extractVoiceTransaction } from '../../../modules/ai/gemini.client';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockChatCompletion = chatCompletion as jest.MockedFunction<typeof chatCompletion>;
const mockChatCompletionStream = chatCompletionStream as jest.MockedFunction<typeof chatCompletionStream>;
const mockExtractVoiceTransaction = extractVoiceTransaction as jest.MockedFunction<typeof extractVoiceTransaction>;

describe('AIService', () => {
  let service: AIService;

  beforeEach(() => {
    service = new AIService();
    jest.clearAllMocks();
  });

  describe('processVoiceCommand', () => {
    it('extracts customer and amount from voice command', async () => {
      mockExtractVoiceTransaction.mockResolvedValue({
        mijoz: 'Alisher',
        summa: 50000,
        turi: 'qarz',
        matn: 'Alisher 50000 qarz',
      });

      // Mock currency lookup (profile default UZS)
      mockQuery.mockResolvedValueOnce({
        rows: [{ currency: 'UZS' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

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
      expect(mockExtractVoiceTransaction).toHaveBeenCalledWith('/tmp/audio.mp3', 'UZS');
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

      expect(mockExtractVoiceTransaction).not.toHaveBeenCalled();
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
          rows: [{ id: 'tx2', amount: 15000, type: 'debt' }],
          command: '',
          rowCount: 1,
          oid: 0,
          fields: [],
        } as any);

      const result = await service.confirmVoiceEntry('owner-1', {
        new_customer_name: 'Test Yangi',
        amount: 15000,
        type: 'debt',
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

    it('rejects a voice payment that exceeds the outstanding balance', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('as balance')) {
          return Promise.resolve({ rows: [{ balance: '50000' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      await expect(
        service.confirmVoiceEntry('owner-1', {
          customer_id: 'c1',
          amount: 80000,
          type: 'payment',
          transcription: 'Azizbek 80 ming berdi',
        })
      ).rejects.toMatchObject({ statusCode: 400 });

      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO transactions'));
      expect(insertCall).toBeUndefined();
    });

    it('allows a voice payment within the outstanding balance', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('as balance')) {
          return Promise.resolve({ rows: [{ balance: '50000' }] } as any);
        }
        if (sql.includes('INSERT INTO transactions')) {
          return Promise.resolve({ rows: [{ id: 'tx1', amount: 50000, type: 'payment' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      const result = await service.confirmVoiceEntry('owner-1', {
        customer_id: 'c1',
        amount: 50000,
        type: 'payment',
        transcription: 'Azizbek 50 ming berdi',
      });

      expect(result.action_taken).toBe(true);
      expect(result.transaction.id).toBe('tx1');
    });
  });

  describe('confirmBatchEntries', () => {
    it('rejects a payment entry that exceeds the outstanding balance', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('as balance')) {
          return Promise.resolve({ rows: [{ balance: '30000' }] } as any);
        }
        return Promise.resolve({ rows: [{ id: 'tx1' }] } as any);
      }) as any);

      await expect(
        service.confirmBatchEntries('owner-1', [
          { customer_id: 'c1', customer_name: 'Aziz', amount: 100000, type: 'payment' },
        ])
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('allows a payment entry when a debt was added earlier in the same batch', async () => {
      mockQuery.mockImplementation((async (sql: string) => {
        if (sql.includes('as balance')) {
          return Promise.resolve({ rows: [{ balance: '0' }] } as any);
        }
        if (sql.includes('INSERT INTO transactions')) {
          return Promise.resolve({ rows: [{ id: 'tx1' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      const result = await service.confirmBatchEntries('owner-1', [
        { customer_id: 'c1', customer_name: 'Aziz', amount: 100000, type: 'debt' },
        { customer_id: 'c1', customer_name: 'Aziz', amount: 40000, type: 'payment' },
      ]);

      expect(result.length).toBe(2);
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

  describe('isConfirmation', () => {
    it('accepts affirmative short replies', () => {
      ['ha', 'xa', 'mayli', 'ok', 'okey', 'tasdiqlayman', 'albatta', 'ha yop', 'yop', '👍', '✅'].forEach((msg) => {
        expect(isConfirmation(msg)).toBe(true);
      });
    });

    it('rejects non-confirmations and topic switches', () => {
      ['hammasi joyidami', 'bugun qancha qarz bor', "qo'shiq ayt", 'haqida', 'yopilgan qarz qancha'].forEach((msg) => {
        expect(isConfirmation(msg)).toBe(false);
      });
    });
  });

  describe('detectClearIntent', () => {
    it('detects delete debt requests', () => {
      expect(detectClearIntent('Ikrom akaning qarzini o\'chir')).toBe('delete_debt');
      expect(detectClearIntent('qarzlarni tozala')).toBe('delete_debt');
    });

    it('detects close debt requests', () => {
      expect(detectClearIntent('Ikromning qarzini yop')).toBe('close_debt');
      expect(detectClearIntent('qarzni yopib qo\'y')).toBe('close_debt');
    });

    it('returns null for unrelated messages', () => {
      expect(detectClearIntent('Bugun havo qanday?')).toBeNull();
      expect(detectClearIntent('yopilgan qarzlar ro\'yxati')).toBeNull();
    });
  });

  describe('stripPendingActionTags', () => {
    it('removes the hidden tag but keeps the visible text', () => {
      const raw = 'Ikrom aka qarzini yopmoqchimisiz?\n<pending_action type="close_debt" debtor="Ikrom aka" amount="500000" debt_id="d1"/>';
      expect(stripPendingActionTags(raw)).toBe('Ikrom aka qarzini yopmoqchimisiz?');
    });
  });

  describe('detectReportIntent', () => {
    it('detects report/stats requests', () => {
      expect(detectReportIntent('Qarz holati qanday?')).toBe(true);
      expect(detectReportIntent('bugun qancha qarz bor')).toBe(true);
      expect(detectReportIntent('Umumiy hisobotimni ko\'rsat')).toBe(true);
      expect(detectReportIntent('Jami qarz nechchta?')).toBe(true);
    });

    it('rejects regular chat messages', () => {
      expect(detectReportIntent('Salom, nima gap?')).toBe(false);
      expect(detectReportIntent('Bugun ob-havo qanday?')).toBe(false);
      expect(detectReportIntent('Ikrom akaning qarzini yop')).toBe(false);
    });
  });

  describe('formatFinancialSummary', () => {
    it('renders all summary fields', () => {
      const text = formatFinancialSummary({
        total_debt: 28241080,
        total_paid: 1350050,
        outstanding: 26891030,
        customer_count: 20,
      });

      expect(text).toContain('📊 Qarz holati');
      expect(text).toContain('💰 Jami qarz:');
      expect(text).toContain('✅ To\'langan:');
      expect(text).toContain('📍 Qoldiq:');
      expect(text).toContain('👥 Mijozlar: 20');
    });
  });

  describe('chat confirmation flow', () => {
    it('executes a pending close_debt when the user confirms', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) {
          return Promise.resolve({ rows: [{ action_type: 'close_debt', customer_id: 'c1', debtor_name: 'Ikrom aka', amount: '500000', debt_id: 'd1' }] } as any);
        }
        if (sql.includes('DELETE FROM pending_ai_actions')) return Promise.resolve({ rows: [] } as any);
        if (sql.includes('SUM(CASE WHEN type = ')) {
          return Promise.resolve({ rows: [{ balance: '500000' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      const stream = await service.chat('owner-1', 'ha');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('Ikrom aka');
      expect(reply).toContain('yopildi');
      expect(mockChatCompletionStream).not.toHaveBeenCalled();
      const paymentCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO transactions'));
      expect(paymentCall).toBeTruthy();
      expect(paymentCall![1]).toEqual(['owner-1', 'c1', 500000, 'AI buyrug\'i bilan qarz yopildi']);
    });

    it('executes a pending delete_debt when the user confirms', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) {
          return Promise.resolve({ rows: [{ action_type: 'delete_debt', customer_id: 'c1', debtor_name: 'Ikrom aka', amount: '500000', debt_id: 'd1' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      const stream = await service.chat('owner-1', 'tasdiqlayman');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('o\'chirildi');
      expect(mockChatCompletionStream).not.toHaveBeenCalled();
      const deleteCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('DELETE FROM transactions'));
      expect(deleteCall).toBeTruthy();
      expect(deleteCall![1]).toEqual(['owner-1', 'c1']);
    });

    it('asks for confirmation and stores a pending action for a clear request', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) return Promise.resolve({ rows: [] } as any);
        if (sql.includes('FROM customers')) return Promise.resolve({ rows: [{ id: 'c1', name: 'Ikrom aka', phone: null }] } as any);
        if (sql.includes('SUM(CASE WHEN type = ')) return Promise.resolve({ rows: [{ balance: '500000' }] } as any);
        if (sql.includes('SELECT id FROM transactions')) return Promise.resolve({ rows: [{ id: 'd1' }] } as any);
        return Promise.resolve({ rows: [] } as any);
      }) as any);
      mockChatCompletion.mockResolvedValue(JSON.stringify({ customer_name: 'Ikrom aka' }));

      const stream = await service.chat('owner-1', 'Ikrom akaning qarzini yop');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('so\'mlik qarzini');
      expect(reply).toContain('<pending_action');
      expect(mockChatCompletionStream).not.toHaveBeenCalled();
      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO pending_ai_actions'));
      expect(insertCall).toBeTruthy();
      expect(insertCall![1]).toEqual(['owner-1', 'close_debt', 'c1', 'Ikrom aka', 500000, 'd1']);
    });

    it('cancels the pending action and answers normally on a topic switch', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) {
          return Promise.resolve({ rows: [{ action_type: 'close_debt', customer_id: 'c1', debtor_name: 'Ikrom aka', amount: '500000', debt_id: 'd1' }] } as any);
        }
        return Promise.resolve({ rows: [] } as any);
      }) as any);
      mockChatCompletionStream.mockResolvedValue(
        ((async function* () {
          yield { choices: [{ delta: { content: 'Umumiy javob' } }] };
        })()) as any
      );

      const stream = await service.chat('owner-1', 'Bugun ob-havo qanday?');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('Umumiy javob');
      expect(mockChatCompletionStream).toHaveBeenCalled();
      const deleteCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('DELETE FROM pending_ai_actions'));
      expect(deleteCall).toBeTruthy();
    });

    it('does not intercept regular chat messages', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) return Promise.resolve({ rows: [] } as any);
        return Promise.resolve({ rows: [] } as any);
      }) as any);
      mockChatCompletionStream.mockResolvedValue(
        ((async function* () {
          yield { choices: [{ delta: { content: 'Salom!' } }] };
        })()) as any
      );

      const stream = await service.chat('owner-1', 'Salom, nima gap?');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('Salom!');
      expect(mockChatCompletionStream).toHaveBeenCalled();
      const insertCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO pending_ai_actions'));
      expect(insertCall).toBeUndefined();
    });

    it('answers report requests deterministically without calling the LLM', async () => {
      mockQuery.mockImplementation(((sql: string) => {
        if (sql.includes('FROM pending_ai_actions WHERE owner_id')) return Promise.resolve({ rows: [] } as any);
        if (sql.includes("SUM(CASE WHEN type = 'debt'")) {
          return Promise.resolve({ rows: [{ total_debt: '28241080', total_paid: '1350050' }] } as any);
        }
        if (sql.includes('FROM customers')) return Promise.resolve({ rows: [{ count: '20' }] } as any);
        return Promise.resolve({ rows: [] } as any);
      }) as any);

      const stream = await service.chat('owner-1', 'Qarz holati qanday?');
      let reply = '';
      for await (const chunk of stream) {
        reply += chunk.choices[0]?.delta?.content ?? '';
      }

      expect(reply).toContain('📊 Qarz holati');
      expect(reply).toContain('💰 Jami qarz:');
      expect(reply).toContain('👥 Mijozlar: 20');
      expect(mockChatCompletionStream).not.toHaveBeenCalled();
    });
  });

  describe('audit logging', () => {
    it('logs a voice insert to ai_action_logs', async () => {
      mockQuery.mockImplementation((() => Promise.resolve({ rows: [{ id: 'tx1', amount: 50000, type: 'debt' }] } as any)) as any);

      await service.confirmVoiceEntry('owner-1', {
        customer_id: 'c1',
        amount: 50000,
        type: 'debt',
        transcription: 'Azizbekdan 50 ming qarz',
      });

      const auditCall = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO ai_action_logs'));
      expect(auditCall).toBeTruthy();
      expect(auditCall![1]).toEqual([
        'owner-1',
        'voice_insert',
        'voice',
        'Azizbekdan 50 ming qarz',
        JSON.stringify({ customer_id: 'c1', amount: 50000, type: 'debt' }),
        true,
      ]);
    });
  });
});

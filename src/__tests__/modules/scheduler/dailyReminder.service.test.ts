jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));
jest.mock('../../../config/env', () => ({
  env: { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_WEBAPP_URL: 'https://test.app/', ADMIN_TELEGRAM_ID: '' },
}));
jest.mock('../../../modules/telegram-bot/bot.service', () => ({
  sendTelegramMessage: jest.fn(),
}));
jest.mock('../../../modules/notifications/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    sendPushNotification: jest.fn().mockResolvedValue({ success: 0, failure: 0 }),
  })),
}));
jest.mock('../../../modules/ai/groq.client', () => ({
  chatCompletion: jest.fn(),
}));
jest.mock('../../../modules/subscription/subscription.service', () => ({
  grantBonusTransactions: jest.fn(),
}));

import {
  buildMorningMessage,
  buildMorningKeyboard,
  buildEveningMessage,
  buildWeeklyMessage,
  buildChurnMessage,
  escapeHtml,
  isWeekend,
  DigestData,
} from '../../../modules/scheduler/dailyReminder.service';
import { formatMoney } from '../../../utils/money';

const emptyDigest: DigestData = {
  currency: 'UZS',
  dueToday: [],
  overdue: [],
  totalDebt: 0,
  totalPaid: 0,
  debtorsCount: 0,
  activeCustomers: 0,
  transactionCount: 3,
};

describe('formatMoney', () => {
  it('formats amounts with spaces and so\'m suffix', () => {
    expect(formatMoney(2450000)).toBe('2 450 000 so\'m');
  });

  it('rounds fractional amounts', () => {
    expect(formatMoney(1000.6)).toBe('1 001 so\'m');
  });
});

describe('escapeHtml', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml('Rustam & Co <b>')).toBe('Rustam &amp; Co &lt;b&gt;');
  });
});

describe('isWeekend', () => {
  it('detects Saturday and Sunday', () => {
    expect(isWeekend('Sat')).toBe(true);
    expect(isWeekend('Sun')).toBe(true);
  });

  it('treats weekdays as not weekend', () => {
    expect(isWeekend('Mon')).toBe(false);
    expect(isWeekend('Fri')).toBe(false);
  });
});

describe('buildMorningMessage', () => {
  it('uses the new-user scenario for accounts without transactions', () => {
    const { text, scenario } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: null,
      digest: { ...emptyDigest, transactionCount: 0 },
    });
    expect(scenario).toBe('new_user');
    expect(text).toContain('xush kelibsiz');
  });

  it('uses the due scenario when debts mature today', () => {
    const { text, scenario } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: null,
      digest: {
        ...emptyDigest,
        totalDebt: 3000000,
        debtorsCount: 2,
        dueToday: [{ id: 'd1', name: 'Rustam', amount: 1200000 }],
      },
    });
    expect(scenario).toBe('due');
    expect(text).toContain('Rustam');
    expect(text).toContain('1 200 000 so\'m');
    expect(text).toContain('muddati keldi');
  });

  it('uses the overdue scenario when debts are past due', () => {
    const { text, scenario } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: null,
      digest: {
        ...emptyDigest,
        totalDebt: 5000000,
        overdue: [{ id: 'd2', name: 'Jamshid', amount: 500000, due_date: '10.08' }],
      },
    });
    expect(scenario).toBe('overdue');
    expect(text).toContain('muddati o\'tgan');
    expect(text).toContain('Jamshid');
  });

  it('uses the none scenario when there is debt but nothing due today', () => {
    const { text, scenario } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: null,
      digest: { ...emptyDigest, totalDebt: 4000000, debtorsCount: 3 },
    });
    expect(scenario).toBe('none');
    expect(text).toContain('4 000 000 so\'m');
  });

  it('appends the AI insight when provided', () => {
    const { text } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: 'Eng katta qarzdoringizga birinchi navbatda murojaat qiling.',
      digest: { ...emptyDigest, totalDebt: 1000000, dueToday: [{ id: 'd1', name: 'Rustam', amount: 100000 }] },
    });
    expect(text).toContain('AI maslahat');
    expect(text).toContain('Eng katta qarzdoringizga');
  });

  it('does not add insight to the new-user message', () => {
    const { text } = buildMorningMessage({
      name: 'Aziz',
      weekdayEmoji: '🌅',
      insight: 'maslahat',
      digest: { ...emptyDigest, transactionCount: 0 },
    });
    expect(text).not.toContain('AI maslahat');
  });
});

describe('buildMorningKeyboard', () => {
  it('new user gets only the main menu', () => {
    const kb = buildMorningKeyboard('new_user', emptyDigest);
    expect(kb).toEqual([[{ text: '🏠 Asosiy menyu', callback_data: 'daily_menu' }]]);
  });

  it('due scenario offers link send + menu', () => {
    const kb = buildMorningKeyboard('due', {
      ...emptyDigest,
      dueToday: [{ id: 'd1', name: 'Rustam', amount: 1000 }],
    });
    expect(kb[0][0].callback_data).toBe('daily_link:d1');
    expect(kb[kb.length - 1][0].callback_data).toBe('daily_menu');
  });

  it('overdue scenario offers remind + link + menu', () => {
    const kb = buildMorningKeyboard('overdue', {
      ...emptyDigest,
      overdue: [{ id: 'd2', name: 'Jamshid', amount: 1000, due_date: '10.08' }],
    });
    expect(kb[0]).toHaveLength(2);
    expect(kb[0][0].callback_data).toBe('daily_remind:d2');
    expect(kb[0][1].callback_data).toBe('daily_link:d2');
  });

  it('none scenario offers add debt + menu', () => {
    const kb = buildMorningKeyboard('none', emptyDigest);
    expect(kb[0][0].callback_data).toBe('daily_add');
    expect(kb[1][0].callback_data).toBe('daily_menu');
  });
});

describe('buildEveningMessage', () => {
  it('reminds about overdue debts when the morning was unresolved', () => {
    const text = buildEveningMessage({
      name: 'Aziz',
      morningScenario: 'overdue',
      digest: { ...emptyDigest, overdue: [{ id: 'd2', name: 'Jamshid', amount: 500000, due_date: '10.08' }] },
    });
    expect(text).toContain('Jamshid');
    expect(text).toContain('muddati o\'tgan');
  });

  it('reminds about due debts otherwise', () => {
    const text = buildEveningMessage({
      name: 'Aziz',
      morningScenario: 'due',
      digest: { ...emptyDigest, dueToday: [{ id: 'd1', name: 'Rustam', amount: 100000 }] },
    });
    expect(text).toContain('Rustam');
  });
});

describe('buildWeeklyMessage', () => {
  it('summarises the week', () => {
    const text = buildWeeklyMessage({
      name: 'Aziz',
      currency: 'UZS',
      paidThisWeek: 1200000,
      paidCount: 3,
      collectedThisWeek: 2000000,
      remainingDebt: 5000000,
      debtorsCount: 4,
    });
    expect(text).toContain('1 200 000 so\'m');
    expect(text).toContain('3 ta to\'lov');
    expect(text).toContain('5 000 000 so\'m');
  });
});

describe('buildChurnMessage', () => {
  it('mentions the free transactions gift', () => {
    const text = buildChurnMessage('Aziz');
    expect(text).toContain('sizni sog\'indik');
    expect(text).toContain('5 ta bepul tranzaksiya');
  });
});

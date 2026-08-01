jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));
jest.mock('../../../config/env', () => ({
  env: { TELEGRAM_BOT_TOKEN: 'test-token', NODE_ENV: 'test' },
}));
jest.mock('../../../modules/telegram-bot/bot.service', () => ({
  sendTelegramMessage: jest.fn(),
}));

import { runUpdateNotifier } from '../../../modules/telegram-bot/updateNotifier';
import { query } from '../../../config/database';
import { sendTelegramMessage } from '../../../modules/telegram-bot/bot.service';
import pkg from '../../../../package.json';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockSend = sendTelegramMessage as jest.MockedFunction<typeof sendTelegramMessage>;

function qr(rows: any[]) {
  return { rows, command: '', rowCount: rows.length, oid: 0, fields: [] } as any;
}

describe('runUpdateNotifier', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends the update broadcast to every bot user once for the current version', async () => {
    mockQuery
      .mockResolvedValueOnce(qr([])) // CREATE TABLE app_config
      .mockResolvedValueOnce(qr([])) // no version notified yet
      .mockResolvedValueOnce(
        qr([
          { telegram_id: '111', full_name: 'Ali' },
          { telegram_id: '222', full_name: 'Vali' },
        ])
      ) // bot users
      .mockResolvedValueOnce(qr([])); // record version

    await runUpdateNotifier();

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledWith('111', expect.stringContaining('Assalomu alaykum'));
    expect(mockSend).toHaveBeenCalledWith('222', expect.stringContaining('Debter bot yangilandi'));
    expect(mockQuery).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO app_config'),
      ['last_update_notified_version', pkg.version]
    );
  });

  it('skips when the current version was already notified', async () => {
    mockQuery
      .mockResolvedValueOnce(qr([])) // CREATE TABLE app_config
      .mockResolvedValueOnce(qr([{ value: pkg.version }])); // already notified

    await runUpdateNotifier();

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a bot token', async () => {
    jest.resetModules();
    jest.doMock('../../../config/env', () => ({
      env: { TELEGRAM_BOT_TOKEN: undefined, NODE_ENV: 'production' },
    }));
    const fresh = await import('../../../modules/telegram-bot/updateNotifier');
    await fresh.runUpdateNotifier();

    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });
});

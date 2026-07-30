jest.mock('../../../config/database', () => ({
  query: jest.fn(),
}));

import { EncryptionService } from '../../../modules/encryption/encryption.service';
import { query } from '../../../config/database';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('EncryptionService', () => {
  let service: EncryptionService;

  beforeEach(() => {
    service = new EncryptionService();
    jest.clearAllMocks();
  });

  describe('storePublicKey', () => {
    it('creates new version when no version specified', async () => {
      const publicKeyJWK = { kty: 'RSA', n: 'test-n', e: 'AQAB' };
      const encryptedPrivateKey = 'encrypted-blob-data';

      // Mock: get next version
      mockQuery.mockResolvedValueOnce({
        rows: [{ next_version: '1' }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      // Mock: insert key
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'key-1', key_version: 1 }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.storePublicKey('user-1', publicKeyJWK, encryptedPrivateKey);

      expect(result).toEqual({ id: 'key-1', key_version: 1 });
      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(mockQuery).toHaveBeenNthCalledWith(
        1,
        'SELECT COALESCE(MAX(key_version), 0) + 1 as next_version FROM user_encryption_keys WHERE user_id = $1',
        ['user-1']
      );
    });

    it('uses provided version number', async () => {
      const publicKeyJWK = { kty: 'RSA', n: 'test-n', e: 'AQAB' };
      const encryptedPrivateKey = 'encrypted-blob-data';

      // Mock: insert key (no version query needed)
      mockQuery.mockResolvedValueOnce({
        rows: [{ id: 'key-2', key_version: 3 }],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.storePublicKey('user-1', publicKeyJWK, encryptedPrivateKey, 3);

      expect(result).toEqual({ id: 'key-2', key_version: 3 });
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('getPublicKey', () => {
    it('returns latest public key', async () => {
      const expectedKey = {
        public_key_jwk: { kty: 'RSA', n: 'test-n', e: 'AQAB' },
        key_version: 2,
        created_at: '2024-01-01T00:00:00Z',
      };

      mockQuery.mockResolvedValue({
        rows: [expectedKey],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.getPublicKey('user-1');

      expect(result).toEqual(expectedKey);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY key_version DESC'),
        ['user-1']
      );
    });

    it('returns null when no key exists', async () => {
      mockQuery.mockResolvedValue({
        rows: [],
        command: '',
        rowCount: 0,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.getPublicKey('user-1');

      expect(result).toBeNull();
    });
  });

  describe('recoverKeys', () => {
    it('returns encrypted private key and public key', async () => {
      const expectedResult = {
        encrypted_private_key: 'encrypted-blob',
        public_key_jwk: { kty: 'RSA', n: 'test-n', e: 'AQAB' },
        key_version: 1,
      };

      mockQuery.mockResolvedValue({
        rows: [expectedResult],
        command: '',
        rowCount: 1,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.recoverKeys('user-1');

      expect(result).toEqual(expectedResult);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('encrypted_private_key'),
        ['user-1']
      );
    });

    it('returns null when no keys exist', async () => {
      mockQuery.mockResolvedValue({
        rows: [],
        command: '',
        rowCount: 0,
        oid: 0,
        fields: [],
      } as any);

      const result = await service.recoverKeys('user-1');

      expect(result).toBeNull();
    });
  });
});

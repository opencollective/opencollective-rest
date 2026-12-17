import * as graphqlLib from '../../../src/server/lib/graphql';
import { fetchJsonWithCacheBurst, fetchResponseWithCacheBurst, generateJWT } from '../../utils';

const mockTransactionsResult = {
  transactions: {
    limit: 100,
    offset: 0,
    totalCount: 0,
    nodes: [],
  },
};

const validateTransaction = (transaction: Record<string, unknown>) => {
  expect(transaction).toHaveProperty('id');
  expect(transaction).toHaveProperty('type');
  expect(transaction).toHaveProperty('kind');
  expect(transaction).toHaveProperty('amount');
  expect(transaction).toHaveProperty('createdAt');
  expect(transaction.amount).toHaveProperty('value');
  expect(transaction.amount).toHaveProperty('currency');
};

describe('account-transactions', () => {
  describe('Cache-Control', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequestWithRetry>;

    beforeEach(() => {
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequestWithRetry').mockResolvedValue(mockTransactionsResult);
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('is public if not authenticated', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.json');
      expect(response.headers['cache-control']).toEqual('public, max-age=60');
      expect(response.headers['vary']).toContain('Cookie');
    });

    test('is private if authenticated with Authorization header', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.json', {
        headers: { Authorization: `Bearer ${generateJWT()}` },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });

    test('is private if authenticated with authorization cookie', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.json', {
        headers: { cookie: `authorization="Bearer ${generateJWT()}"` },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });
  });

  describe('balance accounting category columns', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequestWithRetry>;

    const mockResultWithNode = {
      transactions: {
        limit: 100,
        offset: 0,
        totalCount: 1,
        nodes: [
          {
            id: 'uuid-1',
            legacyId: 1,
            publicId: 'txn_1',
            group: 'group-1-abcdef',
            type: 'DEBIT',
            kind: 'EXPENSE',
            description: 'Test transaction',
            createdAt: '2026-01-01T00:00:00Z',
            amount: { value: -10, currency: 'USD' },
            balanceAccountingCategory: { id: 'cat-1', publicId: 'acct_1', code: '1051', name: 'Mercury Checking' },
          },
        ],
      },
    };

    beforeEach(() => {
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequestWithRetry').mockResolvedValue(mockResultWithNode);
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('are opt-in and map code/name from the transaction', async () => {
      const response = await fetchResponseWithCacheBurst(
        '/v2/railsgirlsatl/transactions.csv?fields=legacyId,balanceAccountingCategoryCode,balanceAccountingCategoryName',
      );
      const [, variables] = graphqlSpy.mock.calls[0];
      expect(variables?.hasBalanceAccountingCategoryField).toBe(true);
      expect(response.payload).toContain('"balanceAccountingCategoryCode","balanceAccountingCategoryName"');
      expect(response.payload).toContain('"1051","Mercury Checking"');
    });

    test('are not fetched when not requested', async () => {
      await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.csv?fields=legacyId');
      const [, variables] = graphqlSpy.mock.calls[0];
      expect(variables?.hasBalanceAccountingCategoryField).toBe(false);
    });
  });

  describe('reverse fields', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequestWithRetry>;

    const mockResultWithNode = {
      transactions: {
        limit: 100,
        offset: 0,
        totalCount: 1,
        nodes: [
          {
            id: 'uuid-1',
            legacyId: 1,
            publicId: 'txn_1',
            group: 'group-1-abcdef',
            type: 'DEBIT',
            kind: 'EXPENSE',
            description: 'Test transaction',
            createdAt: '2026-01-01T00:00:00Z',
            amount: { value: -10, currency: 'USD' },
            isRefund: true,
            isRefunded: true,
            refundKind: 'REFUND',
            refundTransaction: { id: 'refund-uuid', legacyId: 99, publicId: 'txn_99', refundKind: 'REFUND' },
          },
        ],
      },
    };

    beforeEach(() => {
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequestWithRetry').mockResolvedValue(mockResultWithNode);
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('use human-readable headers when useFieldNames is enabled', async () => {
      const response = await fetchResponseWithCacheBurst(
        '/v2/railsgirlsatl/transactions.csv?useFieldNames=1&fields=isReverse,isReversed,reverseId,reversePublicId,reverseLegacyId,reverseKind',
      );

      const header = response.payload.split('\n')[0];
      expect(header).toEqual(
        '"Is Reverse","Is Reversed","Reverse ID","Reverse Transaction Public ID","Reverse Transaction ID","Reverse Kind"',
      );
    });
  });

  describe('formula-leading text in csv', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequestWithRetry>;

    const mockResultWithNode = {
      transactions: {
        limit: 100,
        offset: 0,
        totalCount: 1,
        nodes: [
          {
            id: 'uuid-1',
            legacyId: 1,
            publicId: 'txn_1',
            group: 'group-1-abcdef',
            type: 'DEBIT',
            kind: 'EXPENSE',
            description: '=1+1',
            createdAt: '2026-01-01T00:00:00Z',
            amount: { value: -3, currency: 'USD' },
            amountInHostCurrency: { value: -3, currency: 'USD' },
            account: { slug: 'collective', name: '+1+1', type: 'COLLECTIVE' },
            oppositeAccount: { slug: 'jane', name: '@SUM(1,1)', legalName: '-1+1', type: 'INDIVIDUAL' },
            order: { memo: '\r=1+1', customData: { note: '=1+1' } },
            expense: { tags: ['=1+1', 'other'] },
            merchantId: '\t=1+1',
          },
        ],
      },
    };

    const fields = 'description,displayAmount,amount,accountName,oppositeAccountName,expenseTags,merchantId,orderMemo';

    beforeEach(() => {
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequestWithRetry').mockResolvedValue(mockResultWithNode);
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test.each(['csv', 'txt'])('are prefixed with a quote in .%s, amounts are not', async (format) => {
      const response = await fetchResponseWithCacheBurst(`/v2/railsgirlsatl/transactions.${format}?fields=${fields}`);
      expect(response.payload.split('\n').filter(Boolean)).toEqual([
        '"description","displayAmount","amount","accountName","oppositeAccountName","expenseTags","merchantId","orderMemo"',
        `"'=1+1","-$3.00 USD",-3,"'+1+1","'-1+1 (@SUM(1,1))","'=1+1, other","'\t=1+1","'\r=1+1"`,
      ]);
    });

    test('keep the human-readable headers', async () => {
      const response = await fetchResponseWithCacheBurst(
        `/v2/railsgirlsatl/transactions.csv?useFieldNames=1&fields=${fields}`,
      );
      expect(response.payload.split('\n')[0]).toEqual(
        '"Description","Original Currency Amount","Gross Amount","Account Name","Opposite Account Name","Expense Tags","Merchant ID","Contribution Memo"',
      );
    });

    test('only export the known fields, not a path into an object', async () => {
      const response = await fetchResponseWithCacheBurst(
        '/v2/railsgirlsatl/transactions.csv?fields=legacyId,=1%2B1,orderCustomData.note,orderCustomData',
      );
      expect(response.payload.split('\n').filter(Boolean)).toEqual([
        '"legacyId","orderCustomData"',
        '1,"{""note"":""=1+1""}"',
      ]);
    });

    test('are prefixed with a quote on the later pages of a full export', async () => {
      const page = (offset: number) => ({
        transactions: { ...mockResultWithNode.transactions, limit: 1, offset, totalCount: 2 },
      });
      graphqlSpy
        .mockReset()
        .mockResolvedValueOnce(page(0))
        .mockResolvedValueOnce(page(1))
        .mockRejectedValue(new Error('No more pages'));
      const response = await fetchResponseWithCacheBurst(
        `/v2/railsgirlsatl/transactions.csv?fetchAll=true&limit=1&fields=${fields}`,
      );
      const row = `"'=1+1","-$3.00 USD",-3,"'+1+1","'-1+1 (@SUM(1,1))","'=1+1, other","'\t=1+1","'\r=1+1"`;
      expect(graphqlSpy).toHaveBeenCalledTimes(2);
      expect(response.payload.split('\n').filter(Boolean)).toEqual([
        '"description","displayAmount","amount","accountName","oppositeAccountName","expenseTags","merchantId","orderMemo"',
        row,
        row,
      ]);
    });
  });

  describe('accountTransactions', () => {
    test('return /v2/:slug/transactions.json', async () => {
      const transactions = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/transactions.json');
      expect(transactions).toHaveProperty('limit');
      expect(transactions).toHaveProperty('offset');
      expect(transactions).toHaveProperty('totalCount');
      expect(transactions).toHaveProperty('nodes');
      expect(Array.isArray(transactions.nodes)).toBe(true);
      if (transactions.nodes.length > 0) {
        validateTransaction(transactions.nodes[0]);
      }
    });

    test('return /v2/:slug/transactions.csv', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.csv');
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toContain('attachment');
    });

    test('return /v2/:slug/transactions.txt', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/transactions.txt');
      expect(response.headers['content-type']).toContain('text/plain');
      expect(response.headers['content-disposition']).toContain('attachment');
    });

    test('return /v2/:slug/transactions/credit.json', async () => {
      const transactions = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/transactions/credit.json');
      expect(transactions).toHaveProperty('nodes');
      expect(Array.isArray(transactions.nodes)).toBe(true);
    });

    test('return /v2/:slug/transactions/debit.json', async () => {
      const transactions = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/transactions/debit.json');
      expect(transactions).toHaveProperty('nodes');
      expect(Array.isArray(transactions.nodes)).toBe(true);
    });

    test('return /v2/:slug/transactions/credit/contribution.json', async () => {
      const transactions = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/transactions/credit/contribution.json');
      expect(transactions).toHaveProperty('nodes');
      expect(Array.isArray(transactions.nodes)).toBe(true);
    });

    test('return /v2/:slug/hostTransactions.json', async () => {
      const transactions = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/hostTransactions.json');
      expect(transactions).toHaveProperty('nodes');
      expect(Array.isArray(transactions.nodes)).toBe(true);
    });
  });
});

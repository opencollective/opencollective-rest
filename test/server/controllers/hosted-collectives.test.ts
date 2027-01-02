import * as graphqlLib from '../../../src/server/lib/graphql';
import { fetchJsonWithCacheBurst, fetchResponseWithCacheBurst } from '../../utils';

const validateHostedCollective = (collective: Record<string, unknown>) => {
  expect(collective).toHaveProperty('name');
  expect(collective).toHaveProperty('slug');
  expect(collective).toHaveProperty('type');
  expect(collective).toHaveProperty('currency');
  expect(collective).toHaveProperty('balance');
  expect(collective).toHaveProperty('status');
};

describe('hosted-collectives', () => {
  describe('Cache-Control', () => {
    test('is public if not authenticated', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/hosted-collectives.json');
      expect(response.headers['cache-control']).toEqual('public, max-age=60');
      expect(response.headers['vary']).toContain('Cookie');
    });

    test('is private if authenticated with Authorization header', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/hosted-collectives.json', {
        headers: { Authorization: 'Bearer 1234567890' },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });

    test('is private if authenticated with authorization cookie', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/hosted-collectives.json', {
        headers: { cookie: 'authorization="Bearer 1234567890"' },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });
  });

  describe('formula-leading text in csv', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequest>;

    const account = (name: string) => ({
      name,
      slug: 'collective',
      type: 'COLLECTIVE',
      legalName: '@SUM(1,1)',
      description: '+1+1',
      tags: ['-1+1', 'other'],
      currency: 'USD',
      hostFeePercent: -3,
      host: { id: 'host-1' },
      stats: { balance: { value: -3, currency: 'USD' } },
      allTimeSummary: { expenseTotal: { value: -3, currency: 'USD' } },
      admins: { totalCount: 1, nodes: [{ account: { name: '\t=1+1', email: 'jane@example.com' } }] },
    });

    const page = (offset: number, name: string) => ({
      host: { id: 'host-1', hostedAccounts: { limit: 1, offset, totalCount: 2, nodes: [account(name)] } },
    });

    beforeEach(() => {
      graphqlSpy = jest
        .spyOn(graphqlLib, 'graphqlRequest')
        .mockResolvedValueOnce({ host: { id: 'host-1', slug: 'host', currency: 'USD' } })
        .mockResolvedValueOnce(page(0, '=1+1'))
        .mockResolvedValueOnce(page(1, '\r=1+1'));
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('are prefixed with a quote on every page, amounts are not', async () => {
      const response = await fetchResponseWithCacheBurst(
        '/v2/host/hosted-collectives.csv?fetchAll=true&limit=1&fields=name,legalName,description,tags,adminEmails,hostFeePercent,balance,valueOfExpensesAllTime',
      );
      expect(response.payload.split('\n').filter(Boolean)).toEqual([
        '"name","legalName","description","tags","adminEmails","hostFeePercent","balance","valueOfExpensesAllTime"',
        `"'=1+1","'@SUM(1,1)","'+1+1","'-1+1, other","'\t=1+1 <jane@example.com>",-3,"-$3.00 USD","-$3.00 USD"`,
        `"'\r=1+1","'@SUM(1,1)","'+1+1","'-1+1, other","'\t=1+1 <jane@example.com>",-3,"-$3.00 USD","-$3.00 USD"`,
      ]);
    });
  });

  describe('hostedCollectives', () => {
    test('return /v2/:slug/hosted-collectives.json', async () => {
      const collectives = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/hosted-collectives.json');
      expect(collectives).toHaveProperty('limit');
      expect(collectives).toHaveProperty('offset');
      expect(collectives).toHaveProperty('totalCount');
      expect(collectives).toHaveProperty('nodes');
      expect(Array.isArray(collectives.nodes)).toBe(true);
      if (collectives.nodes.length > 0) {
        validateHostedCollective(collectives.nodes[0]);
      }
    });

    test('return /v2/:slug/hosted-collectives.csv', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/hosted-collectives.csv');
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toContain('attachment');
    });
  });
});

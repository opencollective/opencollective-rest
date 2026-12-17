import * as graphqlLib from '../../../src/server/lib/graphql';
import { fetchJsonWithCacheBurst, fetchResponseWithCacheBurst, generateJWT } from '../../utils';

const validateContributor = (contributor: Record<string, unknown>) => {
  expect(contributor).toHaveProperty('account');
  expect(contributor).toHaveProperty('totalDonations');
  expect(contributor.account).toHaveProperty('name');
  expect(contributor.account).toHaveProperty('slug');
  expect(contributor.account).toHaveProperty('type');
  expect(contributor.totalDonations).toHaveProperty('value');
  expect(contributor.totalDonations).toHaveProperty('currency');
};

describe('account-contributors', () => {
  describe('Cache-Control', () => {
    test('is public if not authenticated', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/contributors.json');
      expect(response.headers['cache-control']).toEqual('public, max-age=60');
      expect(response.headers['vary']).toContain('Cookie');
    });

    test('is private if authenticated with Authorization header', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/contributors.json', {
        headers: { Authorization: `Bearer ${generateJWT()}` },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });

    test('is private if authenticated with authorization cookie', async () => {
      const response = await fetchResponseWithCacheBurst('/v2/railsgirlsatl/contributors.json', {
        headers: { cookie: `authorization="Bearer ${generateJWT()}"` },
      });
      expect(response.headers['cache-control']).toEqual('private, no-store');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });
  });

  describe('formula-leading text in csv', () => {
    let graphqlSpy: jest.SpiedFunction<typeof graphqlLib.graphqlRequest>;

    const contributor = (name: string) => ({
      isActive: true,
      totalDonations: { value: -3, currency: 'USD' },
      account: {
        name,
        slug: 'jane',
        type: 'INDIVIDUAL',
        email: '@SUM(1,1)',
        website: 'https://example.com',
        location: { address: '-1+1', country: 'US' },
        activeRecurringContributions: {
          nodes: [
            { status: 'ACTIVE', frequency: 'MONTHLY', amount: { value: 5, currency: 'USD' }, tier: { name: '\t=1+1' } },
          ],
        },
        inactiveRecurringContributions: { nodes: [] },
        firstContributions: { nodes: [] },
        latestContributions: { nodes: [] },
      },
    });

    const page = (offset: number, name: string) => ({
      account: {
        id: 1,
        slug: 'railsgirlsatl',
        members: { limit: 1, offset, totalCount: 2, nodes: [contributor(name)] },
      },
    });

    beforeEach(() => {
      graphqlSpy = jest
        .spyOn(graphqlLib, 'graphqlRequest')
        .mockResolvedValueOnce(page(0, '=1+1'))
        .mockResolvedValueOnce(page(1, '+1+1'));
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('are prefixed with a quote on every page', async () => {
      const response = await fetchResponseWithCacheBurst(
        '/v2/railsgirlsatl/contributors.csv?fetchAll=true&limit=1&fields=contributorName,contributorEmail,address,recurringContributionTier,totalContributions,currency',
      );
      expect(response.payload.split('\n').filter(Boolean)).toEqual([
        '"contributorName","contributorEmail","address","recurringContributionTier","totalContributions","currency"',
        `"'=1+1","'@SUM(1,1)","'-1+1","'\t=1+1",-3,"USD"`,
        `"'+1+1","'@SUM(1,1)","'-1+1","'\t=1+1",-3,"USD"`,
      ]);
    });
  });

  describe('accountContributors', () => {
    test('return /v2/:slug/contributors.json', async () => {
      const result = await fetchJsonWithCacheBurst('/v2/railsgirlsatl/contributors.json');
      expect(result.totalCount).toBeGreaterThan(0);
      expect(Array.isArray(result.nodes)).toBe(true);
      if (result.nodes.length > 0) {
        validateContributor(result.nodes[0]);
      }
    });
  });
});

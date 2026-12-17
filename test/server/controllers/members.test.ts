import * as graphqlLib from '../../../src/server/lib/graphql';
import { fetchJsonWithCacheBurst, fetchResponseWithCacheBurst, generateJWT } from '../../utils';

const validateMember = (member: Record<string, unknown>) => {
  expect(member).toHaveProperty('MemberId');
  expect(member).toHaveProperty('name');
  expect(member).toHaveProperty('image');
  expect(member).toHaveProperty('twitter');
  expect(member).toHaveProperty('github');
  expect(member).toHaveProperty('website');
  expect(member).toHaveProperty('profile');
  expect(member).toHaveProperty('isActive');
  expect(member).toHaveProperty('lastTransactionAt');
  expect(member).toHaveProperty('lastTransactionAmount');
  expect(member).toHaveProperty('totalAmountDonated');
};

describe('members', () => {
  describe('Cache-Control', () => {
    test('is public if not authenticated', async () => {
      const response = await fetchResponseWithCacheBurst('/railsgirlsatl/members.json');
      expect(response.headers['cache-control']).toEqual('public, max-age=60');
    });

    test('is private if authenticated', async () => {
      const response = await fetchResponseWithCacheBurst('/railsgirlsatl/members.json', {
        headers: { Authorization: `Bearer ${generateJWT()}` },
      });
      expect(response.headers['cache-control']).toEqual('no-cache');
      expect(response.headers['pragma']).toEqual('no-cache');
      expect(response.headers['expires']).toEqual('0');
    });
  });

  describe('base', () => {
    test('return /:collectiveSlug/members.json', async () => {
      const members = await fetchJsonWithCacheBurst('/railsgirlsatl/members.json');
      expect(members.length).toBeGreaterThan(5);
      validateMember(members[0]);
    });

    test('return /:collectiveSlug/members/organizations.json', async () => {
      const organizations = await fetchJsonWithCacheBurst('/railsgirlsatl/members/organizations.json');
      expect(organizations.length).toBeGreaterThan(2);
      validateMember(organizations[0]);
      expect(organizations[0].type).toEqual('ORGANIZATION');
      expect(organizations[1].type).toEqual('ORGANIZATION');
    });

    test('return members when authenticated', async () => {
      const members = await fetchJsonWithCacheBurst('/railsgirlsatl/members.json', {
        headers: { Authorization: `Bearer ${generateJWT()}` },
      });
      expect(members.length).toBeGreaterThan(5);
      validateMember(members[0]);
    });

    test('return 404 for an unknown collective', async () => {
      const response = await fetchResponseWithCacheBurst('/this-collective-does-not-exist/members.json');
      expect(response.statusCode).toBe(404);
    });
  });

  describe('csv', () => {
    let graphqlSpy: jest.SpyInstance;

    beforeEach(() => {
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequest').mockResolvedValue({ account: { members: { nodes: [] } } });
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test('return the header row when there are no members', async () => {
      const response = await fetchResponseWithCacheBurst('/railsgirlsatl/members/organizations.csv');
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.payload).toEqual(
        '"MemberId","createdAt","type","role","tier","isActive","totalAmountDonated","currency","lastTransactionAt","lastTransactionAmount","profile","name","company","description","image","email","newsletterOptIn","twitter","github","website"',
      );
    });
  });

  describe('formula-leading text in csv', () => {
    let graphqlSpy: jest.SpyInstance;

    const header =
      '"MemberId","createdAt","type","role","tier","isActive","totalAmountDonated","currency","lastTransactionAt","lastTransactionAmount","profile","name","company","description","image","email","newsletterOptIn","twitter","github","website"';

    beforeEach(() => {
      const node = {
        legacyId: 1,
        createdAt: '2026-01-01T00:00:00Z',
        role: 'BACKER',
        isActive: true,
        totalDonations: { valueInCents: 500 },
        tier: { name: '@SUM(1,1)' },
        account: {
          type: 'INDIVIDUAL',
          slug: 'jane',
          name: '=1+1',
          description: '+1+1',
          imageUrl: null,
          website: 'https://example.com',
          twitterHandle: null,
          githubHandle: null,
          company: '-1+1',
          email: '\t=1+1',
          newsletterOptIn: false,
          transactions: {
            nodes: [{ createdAt: '2026-01-01T00:00:00Z', netAmount: { valueInCents: 300, currency: 'USD' } }],
          },
        },
      };
      // Answers both the tiers and the members queries
      graphqlSpy = jest.spyOn(graphqlLib, 'graphqlRequest').mockResolvedValue({
        account: {
          tiers: { totalCount: 1, nodes: [{ id: 'tier-1', legacyId: 1, slug: 'backers' }] },
          members: { nodes: [node, { ...node, account: { ...node.account, name: '\r=1+1' } }] },
        },
      });
    });

    afterEach(() => {
      graphqlSpy.mockRestore();
    });

    test.each([
      '/railsgirlsatl/members.csv',
      '/v1/railsgirlsatl/members/users.csv',
      '/railsgirlsatl/tiers/backers/all.csv',
      '/railsgirlsatl/events/superfilles/attendees.csv',
    ])('are prefixed with a quote in %s', async (path) => {
      const response = await fetchResponseWithCacheBurst(path);
      expect(response.statusCode).toBe(200);
      const [headerRow, ...rows] = response.payload.split('\n');
      expect(headerRow).toEqual(header);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toContain(`"'@SUM(1,1)"`);
      expect(rows[0]).toContain(`"'=1+1","'-1+1","'+1+1"`);
      expect(rows[0]).toContain(`"'\t=1+1"`);
      // The amounts are numbers
      expect(rows[0]).toContain(`"5","USD","2026-01-01 00:00","-3"`);
      // Line breaks are replaced, like the newlines
      expect(rows[1]).toContain(`"'  =1+1"`);
    });
  });

  describe('for event', () => {
    test('return /:collectiveSlug/events/:eventSlug/attendees.json', async () => {
      const attendees = await fetchJsonWithCacheBurst('/veganizerbxl/events/superfilles/attendees.json');
      validateMember(attendees[0]);
      expect(attendees[0].role).toEqual('ATTENDEE');
      expect(attendees[1].role).toEqual('ATTENDEE');
    });
  });
});

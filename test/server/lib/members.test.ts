import { inject } from 'light-my-request';

import app from '../../../src/server/app';
import { graphqlRequest } from '../../../src/server/lib/graphql';

jest.mock('../../../src/server/lib/graphql', () => ({
  graphqlRequest: jest.fn(),
}));

const graphqlRequestMock = graphqlRequest as jest.Mock;

const individual = {
  legacyId: 101,
  createdAt: '2026-01-02T03:04:05.000Z',
  role: 'BACKER',
  isActive: true,
  totalDonations: { valueInCents: 12345 },
  tier: { name: 'Backer' },
  account: {
    type: 'INDIVIDUAL',
    slug: 'jane',
    name: 'Jane',
    description: 'Hello',
    imageUrl: 'https://images.opencollective.com/jane/abc1234/avatar.png',
    website: 'https://jane.example',
    twitterHandle: 'jane',
    githubHandle: 'janegh',
    company: 'ACME',
    email: null,
    newsletterOptIn: null,
    transactions: {
      nodes: [{ createdAt: '2026-06-07T08:09:10.000Z', netAmount: { valueInCents: -2500, currency: 'EUR' } }],
    },
  },
};

const organization = {
  legacyId: 102,
  createdAt: '2026-02-03T00:00:00.000Z',
  role: 'BACKER',
  isActive: false,
  totalDonations: { valueInCents: 0 },
  tier: null,
  account: {
    type: 'ORGANIZATION',
    slug: 'acme',
    name: 'ACME Inc',
    description: null,
    imageUrl: 'https://images.opencollective.com/acme/logo.png',
    website: null,
    twitterHandle: null,
    githubHandle: null,
    transactions: { nodes: [] },
  },
};

const incognito = { ...individual, legacyId: 103, tier: null, account: null };

const membersOf = (...nodes: unknown[]) => ({ account: { members: { nodes } } });

describe('members endpoint on GraphQL v2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.WEBSITE_URL = 'https://opencollective.com';
  });

  test('returns the fields and formats of the former v1 response', async () => {
    graphqlRequestMock.mockResolvedValue(membersOf(individual, organization, incognito));
    const response = await inject(app, { url: '/coll/members.json' });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.payload)).toEqual([
      {
        MemberId: 101,
        createdAt: '2026-01-02 03:04',
        type: 'USER',
        role: 'BACKER',
        tier: 'Backer',
        isActive: true,
        totalAmountDonated: 123.45,
        currency: 'EUR',
        lastTransactionAt: '2026-06-07 08:09',
        lastTransactionAmount: 25,
        profile: 'https://opencollective.com/jane',
        name: 'Jane',
        company: 'ACME',
        description: 'Hello',
        image: 'https://images.opencollective.com/jane/abc1234/avatar.png',
        email: null,
        newsletterOptIn: null,
        twitter: 'https://twitter.com/jane',
        github: 'https://github.com/janegh',
        website: 'https://jane.example',
      },
      expect.objectContaining({
        MemberId: 102,
        type: 'ORGANIZATION',
        isActive: false,
        totalAmountDonated: 0,
        lastTransactionAt: null,
        lastTransactionAmount: 0,
        // v1 had no email/newsletterOptIn for organizations, and `tier`/`currency` were missing without tier/transaction
        company: null,
        image: null,
        twitter: null,
        github: null,
      }),
      expect.objectContaining({ MemberId: 103, type: 'USER', name: 'Incognito', profile: null, image: null }),
    ]);
    const organizationRow = JSON.parse(response.payload)[1];
    expect(organizationRow).not.toHaveProperty('email');
    expect(organizationRow).not.toHaveProperty('tier');
    expect(organizationRow).not.toHaveProperty('currency');
  });

  test('keeps the CSV columns', async () => {
    graphqlRequestMock.mockResolvedValue(membersOf(individual));
    const response = await inject(app, { url: '/coll/members.csv' });
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.payload.split('\n')[0]).toEqual(
      '"MemberId","createdAt","type","role","tier","isActive","totalAmountDonated","currency","lastTransactionAt","lastTransactionAmount","profile","name","company","description","image","email","newsletterOptIn","twitter","github","website"',
    );
    expect(response.payload.split('\n')[1]).toContain(
      '"101","2026-01-02 03:04","USER","BACKER","Backer","true","123.45","EUR"',
    );
  });

  test.each([
    ['/coll/members.json', { role: undefined, accountType: undefined, limit: 1000, offset: 0 }],
    ['/coll/members/users.json', { accountType: ['INDIVIDUAL'] }],
    ['/coll/members/organizations.json', { accountType: ['ORGANIZATION'] }],
    ['/coll/events/party/attendees.json', { slug: 'party', role: ['ATTENDEE'] }],
    ['/coll/events/party/organizers.json', { slug: 'party', role: ['ADMIN'] }],
    ['/coll/members.json?limit=5000&offset=20', { limit: 1000, offset: 20 }],
    ['/coll/members.json?limit=10', { limit: 10 }],
    ['/coll/members.json?TierId=7', { tier: { legacyId: 7 } }],
  ])('%s queries v2 with the matching filters', async (url, expected) => {
    graphqlRequestMock.mockResolvedValue(membersOf());
    const response = await inject(app, { url });
    expect(response.statusCode).toBe(200);
    expect(graphqlRequestMock).toHaveBeenCalledTimes(1);
    expect(graphqlRequestMock.mock.calls[0][1]).toMatchObject(expected);
    expect(graphqlRequestMock.mock.calls[0][2]).toMatchObject({ version: 'v2' });
  });

  test('resolves a tier slug to the tier id, and returns nothing for an unknown tier', async () => {
    graphqlRequestMock
      .mockResolvedValueOnce({ account: { tiers: { nodes: [{ id: 'tier_x', legacyId: 7, slug: 'gold' }] } } })
      .mockResolvedValueOnce(membersOf(individual));
    const response = await inject(app, { url: '/coll/tiers/gold/all.json' });
    expect(response.statusCode).toBe(200);
    expect(graphqlRequestMock.mock.calls[1][1]).toMatchObject({ tier: { id: 'tier_x' } });

    graphqlRequestMock.mockReset();
    graphqlRequestMock.mockResolvedValueOnce({ account: { tiers: { nodes: [] } } });
    const unknown = await inject(app, { url: '/coll/tiers/nope/all.json' });
    expect(JSON.parse(unknown.payload)).toEqual([]);
    expect(graphqlRequestMock).toHaveBeenCalledTimes(1);
  });

  test('reads the next page of tiers when the slug is not on the first one', async () => {
    const firstPage = Array.from({ length: 1000 }, (_, i) => ({ id: `tier_${i}`, legacyId: i, slug: `tier-${i}` }));
    graphqlRequestMock
      .mockResolvedValueOnce({ account: { tiers: { totalCount: 1001, nodes: firstPage } } })
      .mockResolvedValueOnce({
        account: { tiers: { totalCount: 1001, nodes: [{ id: 'tier_last', legacyId: 1000, slug: 'last' }] } },
      })
      .mockResolvedValueOnce(membersOf(individual));
    const response = await inject(app, { url: '/coll/tiers/last/all.json' });
    expect(response.statusCode).toBe(200);
    expect(graphqlRequestMock.mock.calls[0][1]).toMatchObject({ offset: 0, limit: 1000 });
    expect(graphqlRequestMock.mock.calls[1][1]).toMatchObject({ offset: 1000, limit: 1000 });
    expect(graphqlRequestMock.mock.calls[2][1]).toMatchObject({ tier: { id: 'tier_last' } });
  });

  test('forwards the credentials and answers 404 for an unknown account', async () => {
    graphqlRequestMock.mockResolvedValue({ account: null });
    const response = await inject(app, { url: '/unknown/members.json', headers: { 'api-key': 'secret' } });
    expect(response.statusCode).toBe(404);
    expect(graphqlRequestMock.mock.calls[0][2]).toMatchObject({ headers: { 'Api-Key': 'secret' } });
  });
});

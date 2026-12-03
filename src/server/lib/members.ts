import gql from 'graphql-tag';

import type { AccountMembersQuery, AccountTiersQuery } from '../../graphql/types/v2/graphql';

import { hasUploadedImage } from './accounts';
import { graphqlRequest } from './graphql';

// Same page size cap as the v1 `members` resolver, which silently lowered larger limits to 1,000
const MAX_LIMIT = 1000;

export interface MemberRow {
  // The numeric membership id, as v1 returned it
  id: number;
  createdAt: string;
  role: string;
  stats: { totalDonations: number };
  transactions: Array<{ createdAt: string; amount: number; currency: string | null }>;
  isActive: boolean;
  member: {
    type: string;
    slug: string | null;
    name: string | null;
    company?: string | null;
    description: string | null;
    image: string | null;
    website: string | null;
    twitterHandle: string | null;
    githubHandle: string | null;
    email?: string | null;
    newsletterOptIn?: boolean | null;
  };
  tier: { name: string | null } | null;
}

export interface MembersFilters {
  slug: string;
  role?: string;
  type?: 'USER' | 'ORGANIZATION';
  tierSlug?: string;
  tierId?: number;
  limit?: number;
  offset?: number;
  headers?: Record<string, string>;
}

type MemberV2 = NonNullable<NonNullable<NonNullable<AccountMembersQuery['account']>['members']['nodes']>[number]>;

const membersQuery = gql`
  query AccountMembers(
    $slug: String
    $limit: Int!
    $offset: Int!
    $role: [MemberRole]
    $accountType: [AccountType]
    $tier: TierReferenceInput
  ) {
    account(slug: $slug) {
      members(
        limit: $limit
        offset: $offset
        role: $role
        accountType: $accountType
        tier: $tier
        includeInherited: false
      ) {
        nodes {
          legacyId
          createdAt
          role
          isActive
          totalDonations {
            valueInCents
          }
          tier {
            name
          }
          account {
            type
            slug
            name
            description
            imageUrl
            website
            twitterHandle
            githubHandle
            ... on Individual {
              company
              email
              newsletterOptIn
            }
            # The last transaction between the member and the collective, seen from the member's side
            transactions(limit: 1, fromAccount: { slug: $slug }) {
              nodes {
                createdAt
                netAmount {
                  valueInCents
                  currency
                }
              }
            }
          }
        }
      }
    }
  }
`;

const TIERS_PAGE_SIZE = 1000;

const tiersQuery = gql`
  query AccountTiers($slug: String, $limit: Int, $offset: Int) {
    account(slug: $slug) {
      ... on AccountWithContributions {
        tiers(limit: $limit, offset: $offset, onlyValid: false) {
          totalCount
          nodes {
            id
            legacyId
            slug
          }
        }
      }
    }
  }
`;

// v2 account types, as named by v1
const toV1Type = (type: string) => (type === 'INDIVIDUAL' ? 'USER' : type);

// Maps the v2 response to the shape the v1 query used to return
export function mapMemberV2(member: MemberV2): MemberRow {
  const account = member.account;
  const lastTransaction = account?.transactions?.nodes?.[0];

  return {
    id: member.legacyId,
    createdAt: member.createdAt,
    role: member.role,
    stats: { totalDonations: member.totalDonations.valueInCents ?? 0 },
    // The v2 transaction is the member's side of the pair: its net amount is the gross amount v1 returned for the collective's side
    transactions: lastTransaction
      ? [
          {
            createdAt: lastTransaction.createdAt,
            amount: -(lastTransaction.netAmount.valueInCents ?? 0),
            currency: lastTransaction.netAmount.currency,
          },
        ]
      : [],
    isActive: member.isActive,
    // v2 hides incognito profiles: v1 returned them under a placeholder name
    member: account
      ? {
          type: toV1Type(account.type),
          slug: account.slug,
          name: account.name,
          description: account.description,
          // v1 returned the stored image, null when there is none (v2 `imageUrl` falls back to a default avatar)
          image: hasUploadedImage(account.imageUrl) ? account.imageUrl : null,
          website: account.website,
          twitterHandle: account.twitterHandle,
          githubHandle: account.githubHandle,
          // Only individuals have these fields (`... on User` in v1), `company` was on every account
          ...('email' in account
            ? { company: account.company, email: account.email, newsletterOptIn: account.newsletterOptIn }
            : { company: null }),
        }
      : {
          type: 'USER',
          slug: null,
          name: 'Incognito',
          company: null,
          description: null,
          image: null,
          website: null,
          twitterHandle: null,
          githubHandle: null,
          email: null,
          newsletterOptIn: null,
        },
    tier: member.tier ? { name: member.tier.name } : null,
  };
}

// v2 only filters on one tier reference: `tierSlug` is turned into the tier id, and both filters are applied like in v1
async function getTierReference(
  filters: MembersFilters,
): Promise<{ id?: string; legacyId?: number } | null | undefined> {
  if (!filters.tierSlug) {
    return filters.tierId ? { legacyId: filters.tierId } : undefined;
  }

  // Read the tiers page by page until the slug is found: v2 has no tier lookup by slug
  let tier: { id: string; legacyId: number; slug: string | null } | null | undefined;
  for (let offset = 0; !tier; offset += TIERS_PAGE_SIZE) {
    const result = await graphqlRequest<AccountTiersQuery>(
      tiersQuery,
      { slug: filters.slug, limit: TIERS_PAGE_SIZE, offset },
      { version: 'v2', headers: filters.headers },
    );
    if (!result.account) {
      throw new Error('Account Not Found');
    }
    const page = 'tiers' in result.account ? result.account.tiers : null;
    tier = page?.nodes?.find((t) => t?.slug === filters.tierSlug);
    if (!page || offset + TIERS_PAGE_SIZE >= (page.totalCount ?? 0)) {
      break;
    }
  }
  if (!tier || (filters.tierId && filters.tierId !== tier.legacyId)) {
    return null;
  }
  return { id: tier.id };
}

export async function fetchMembers(filters: MembersFilters): Promise<MemberRow[]> {
  const tier = await getTierReference(filters);
  // No such tier: v1 returned no members
  if (tier === null) {
    return [];
  }

  const variables = {
    slug: filters.slug,
    limit: Math.min(filters.limit ?? MAX_LIMIT, MAX_LIMIT),
    offset: filters.offset ?? 0,
    role: filters.role ? [filters.role] : undefined,
    accountType: filters.type ? [filters.type === 'USER' ? 'INDIVIDUAL' : filters.type] : undefined,
    tier,
  };

  let result: AccountMembersQuery;
  try {
    result = await graphqlRequest<AccountMembersQuery>(membersQuery, variables, {
      version: 'v2',
      headers: filters.headers,
    });
  } catch (err) {
    // v1 ignored the tiers that do not exist or belong to another collective
    if ((err as Error).message.match(/Tier Not Found|Tier does not belong/)) {
      return [];
    }
    throw err;
  }

  // Same error as the API's for unknown accounts, turned into a 404 by the controller
  if (!result.account) {
    throw new Error('Account Not Found');
  }
  const nodes = result.account.members?.nodes ?? [];
  return nodes.filter((node): node is MemberV2 => node !== null).map(mapMemberV2);
}

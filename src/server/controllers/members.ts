import type { NextFunction, Request, Response } from 'express';
import { get } from 'lodash';
import moment from 'moment';

import { fetchMembers, type MemberRow, type MembersFilters } from '../lib/members';
import { json2csv } from '../lib/utils';
import { logger } from '../logger';

type MembersParams = Record<string, string> & {
  collectiveSlug: string;
  eventSlug?: string;
  role?: string;
  tierSlug?: string;
  backerType?: string;
  format?: string;
};

type MembersQuery = Record<string, string> & {
  apiKey?: string;
  personalToken?: string;
  TierId?: string;
  limit?: string;
  offset?: string;
};

export async function list(
  req: Request<MembersParams, unknown, unknown, MembersQuery>,
  res: Response,
  next: NextFunction,
): Promise<Response | void> {
  const { collectiveSlug, eventSlug, role, tierSlug } = req.params;

  let backerType: MembersFilters['type'];
  switch (req.params.backerType) {
    case 'users':
      backerType = 'USER';
      break;
    case 'organizations':
      backerType = 'ORGANIZATION';
      break;
    default:
      backerType = undefined;
      break;
  }

  const headers: Record<string, string> = {};

  // Forward Api Key or Authorization header
  const apiKey = req.get('Api-Key') || req.query.apiKey;
  const personalToken = req.get('Personal-Token') || req.query.personalToken;
  const authorization = req.get('Authorization');
  if (authorization) {
    headers['Authorization'] = authorization;
  } else if (apiKey) {
    headers['Api-Key'] = apiKey;
  } else if (personalToken) {
    headers['Personal-Token'] = personalToken;
  }

  const filters: MembersFilters = { slug: eventSlug || collectiveSlug, limit: 1000, headers };
  if (role === 'attendees') {
    filters.role = 'ATTENDEE';
  }
  if (role === 'organizers') {
    filters.role = 'ADMIN';
  }
  if (tierSlug) {
    filters.tierSlug = tierSlug;
  }
  if (backerType) {
    filters.type = backerType;
  }
  if (req.query.TierId) {
    filters.tierId = Number(req.query.TierId);
  }
  if (req.query.limit) {
    filters.limit = Number(req.query.limit);
  }
  if (req.query.offset) {
    filters.offset = Number(req.query.offset);
  }

  let members: MemberRow[];
  try {
    members = await fetchMembers(filters);
  } catch (err) {
    // Everything thrown by the GraphQL client is an Error
    if ((err as Error).message.match(/No collective found|Account Not Found/)) {
      return res.status(404).send('Not found');
    }
    logger.debug('>>> members.list error', err);
    return next(err);
  }

  const mapping: Record<string, string | ((row: MemberRow) => unknown)> = {
    MemberId: 'id',
    createdAt: (r: MemberRow) => moment(new Date(r.createdAt)).format('YYYY-MM-DD HH:mm'),
    type: 'member.type',
    role: 'role',
    tier: 'tier.name',
    isActive: 'isActive',
    totalAmountDonated: (r: MemberRow) => (get(r, 'stats.totalDonations') || 0) / 100,
    currency: 'transactions[0].currency',
    lastTransactionAt: (r: MemberRow) => {
      const lastTransaction = r.transactions?.[0];
      return lastTransaction ? moment(new Date(lastTransaction.createdAt)).format('YYYY-MM-DD HH:mm') : null;
    },
    lastTransactionAmount: (r: MemberRow) => (get(r, 'transactions[0].amount') || 0) / 100,
    profile: (r: MemberRow) => (r.member.slug ? `${process.env.WEBSITE_URL}/${r.member.slug}` : null),
    name: 'member.name',
    company: 'member.company',
    description: 'member.description',
    image: 'member.image',
    email: 'member.email',
    newsletterOptIn: 'member.newsletterOptIn',
    twitter: (r: MemberRow) => {
      return r.member.twitterHandle ? `https://twitter.com/${r.member.twitterHandle}` : null;
    },
    github: (r: MemberRow) => {
      if (r.member.githubHandle) {
        return `https://github.com/${r.member.githubHandle}`;
      }
      return null;
    },
    website: 'member.website',
  };

  const fields = Object.keys(mapping);

  const applyMapping = (row: MemberRow) => {
    const res: Record<string, unknown> = {};
    fields.map((key) => {
      const val = mapping[key];
      if (typeof val === 'function') {
        return (res[key] = val(row));
      } else {
        return (res[key] = get(row, val));
      }
    });
    return res;
  };

  const data = members.map(applyMapping);

  switch (req.params.format) {
    case 'csv': {
      const csv = json2csv(data, fields);
      res.setHeader('content-type', 'text/csv');
      res.send(csv);
      break;
    }

    default:
      res.send(data);
      break;
  }
}

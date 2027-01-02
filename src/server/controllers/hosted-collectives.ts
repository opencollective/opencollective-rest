import assert from 'assert';

import type { RequestHandler } from 'express';
import gql from 'graphql-tag';
import { compact, get, pick, toNumber, trim } from 'lodash';
import moment from 'moment';

import type { HostedCollectivesQuery, HostForHostedCollectivesQuery } from '../../graphql/types/v2/graphql';
import { amountAsString, formatContact, shortDate } from '../lib/formatting';
import { graphqlRequest } from '../lib/graphql';
import { getPage, hasNextPage } from '../lib/pagination';
import type { MergeUnion } from '../lib/types';
import {
  applyMapping,
  parseToBooleanDefaultFalse,
  parseToBooleanDefaultTrue,
  rowsToCsv,
  setPrivateCacheHeadersIfAuthenticated,
  splitEnums,
} from '../lib/utils';
import { logger } from '../logger';

type HostedCollectivesHost = NonNullable<HostedCollectivesQuery['host']>;
// The nodes are a union of account types, the fields that only exist on some of them are optional
type HostedAccount = MergeUnion<NonNullable<NonNullable<HostedCollectivesHost['hostedAccounts']['nodes']>[number]>>;

const getHostedAccountsPage = ({ host }: HostedCollectivesQuery) => {
  // Matches the error handling in the catch block, which returns a 404
  if (!host) {
    throw new Error('Host not found');
  }
  return { host, page: getPage<HostedAccount>(host.hostedAccounts) };
};

type Fields =
  | 'name'
  | 'slug'
  | 'type'
  | 'legalName'
  | 'description'
  | 'website'
  | 'tags'
  | 'currency'
  | 'approvedAt'
  | 'balance'
  | 'hostFeePercent'
  | 'adminEmails'
  | 'adminCount'
  | 'firstContributionDate'
  | 'lastContributionDate'
  | 'firstExpenseDate'
  | 'lastExpenseDate'
  | 'status'
  | 'dateApplied'
  | 'unhostedAt'
  | 'unfrozenAt'
  | 'startsAt'
  | 'endsAt'
  | 'numberOfExpensesYear'
  | 'valueOfExpensesYear'
  | 'maxExpenseValueYear'
  | 'numberOfPayeesYear'
  | 'numberOfContributionsYear'
  | 'valueOfContributionsYear'
  | 'valueOfRefundedContributionsYear'
  | 'valueOfHostFeeYear'
  | 'spentTotalYear'
  | 'receivedTotalYear'
  | 'numberOfExpensesAllTime'
  | 'valueOfExpensesAllTime'
  | 'maxExpenseValueAllTime'
  | 'numberOfPayeesAllTime'
  | 'numberOfContributionsAllTime'
  | 'valueOfContributionsAllTime'
  | 'valueOfRefundedContributionsAllTime'
  | 'valueOfHostFeeAllTime'
  | 'spentTotalAllTime'
  | 'receivedTotalAllTime'
  | 'expenseMonthlyAverageCount'
  | 'expenseMonthlyAverageTotal'
  | 'contributionMonthlyAverageCount'
  | 'contributionMonthlyAverageTotal'
  | 'spentTotalMonthlyAverage'
  | 'receivedTotalMonthlyAverage'
  | 'spentTotalYearlyAverage'
  | 'receivedTotalYearlyAverage';

const hostQuery = gql`
  query HostForHostedCollectives($hostSlug: String!) {
    host(slug: $hostSlug) {
      id
      legacyId
      slug
      name
      currency
    }
  }
`;

export const hostedCollectivesQuery = gql`
  query HostedCollectives(
    $hostSlug: String!
    $hostCurrency: Currency!
    $limit: Int!
    $offset: Int!
    $sort: OrderByInput
    $hostFeesStructure: HostFeeStructure
    $searchTerm: String
    $type: [AccountType]
    $isApproved: Boolean
    $isFrozen: Boolean
    $isUnhosted: Boolean
    $balance: AmountRangeInput
    $consolidatedBalance: AmountRangeInput
    $currencies: [String]
    $includeYearSummary: Boolean!
    $lastYear: DateTime!
    $includeAllTimeSummary: Boolean!
    $startsAtFrom: DateTime
    $startsAtTo: DateTime
  ) {
    host(slug: $hostSlug) {
      id
      legacyId
      slug
      name
      currency
      hostedAccounts(
        limit: $limit
        offset: $offset
        searchTerm: $searchTerm
        hostFeesStructure: $hostFeesStructure
        accountType: $type
        orderBy: $sort
        isApproved: $isApproved
        isFrozen: $isFrozen
        isUnhosted: $isUnhosted
        balance: $balance
        consolidatedBalance: $consolidatedBalance
        currencies: $currencies
        startsAtFrom: $startsAtFrom
        startsAtTo: $startsAtTo
      ) {
        offset
        limit
        totalCount
        nodes {
          id
          legacyId
          name
          legalName
          slug
          website
          type
          currency
          imageUrl(height: 96)
          isFrozen
          isHost
          tags
          settings
          createdAt
          unhostedAt(host: { slug: $hostSlug })
          stats {
            id
            balance(currency: $hostCurrency) {
              value
              currency
            }
          }
          policies {
            id
            COLLECTIVE_ADMINS_CAN_SEE_PAYOUT_METHODS
          }
          ... on Event {
            startsAt
            endsAt
          }
          ... on AccountWithHost {
            host {
              id
              legacyId
              slug
            }
            hostFeesStructure
            hostFeePercent
            approvedAt
            unfrozenAt
            hostApplication {
              id
              createdAt
            }
            hostAgreements {
              totalCount
              nodes {
                id
                title
                attachment {
                  id
                  url
                  name
                  type
                }
              }
            }
            yearSummary: summary(dateFrom: $lastYear) @include(if: $includeYearSummary) {
              expenseTotal {
                value
                currency
              }
              expenseCount
              expenseMaxValue {
                value
                currency
              }
              expenseDistinctPayee
              contributionCount
              contributionTotal {
                value
                currency
              }
              contributionRefundedTotal {
                value
                currency
              }
              hostFeeTotal {
                value
                currency
              }
              spentTotal {
                value
                currency
              }
              receivedTotal {
                value
                currency
              }
            }
            allTimeSummary: summary @include(if: $includeAllTimeSummary) {
              expenseTotal {
                value
                currency
              }
              expenseCount
              expenseMaxValue {
                value
                currency
              }
              expenseDistinctPayee
              contributionCount
              contributionTotal {
                value
                currency
              }
              contributionRefundedTotal {
                value
                currency
              }
              hostFeeTotal {
                value
                currency
              }
              spentTotal {
                value
                currency
              }
              receivedTotal {
                value
                currency
              }
              expenseMonthlyAverageCount: expenseAverageCount(period: MONTH)
              expenseMonthlyAverageTotal: expenseAverageTotal(period: MONTH) {
                value
                currency
              }
              contributionMonthlyAverageCount: contributionAverageCount(period: MONTH)
              contributionMonthlyAverageTotal: contributionAverageTotal(period: MONTH) {
                value
                currency
              }
              spentTotalMonthlyAverage: spentTotalAverage(period: MONTH) {
                value
                currency
              }
              receivedTotalMonthlyAverage: receivedTotalAverage(period: MONTH) {
                value
                currency
              }
              spentTotalYearlyAverage: spentTotalAverage(period: YEAR) {
                value
                currency
              }
              receivedTotalYearlyAverage: receivedTotalAverage(period: YEAR) {
                value
                currency
              }
            }
          }
          admins: members(role: [ADMIN]) {
            totalCount
            nodes {
              id
              account {
                id
                name
                legalName
                ... on Individual {
                  email
                }
              }
            }
          }
          ... on AccountWithParent {
            parent {
              id
              slug
              name
            }
          }
          lastExpenseReceived: expenses(
            limit: 1
            direction: RECEIVED
            orderBy: { field: CREATED_AT, direction: DESC }
          ) {
            nodes {
              id
              createdAt
            }
          }
          firstExpenseReceived: expenses(
            limit: 1
            direction: RECEIVED
            orderBy: { field: CREATED_AT, direction: ASC }
          ) {
            nodes {
              id
              createdAt
            }
          }
          numberOfExpenses: expenses(direction: RECEIVED) {
            totalCount
          }
          firstContributionReceived: orders(
            limit: 1
            status: [PAID, ACTIVE]
            orderBy: { field: CREATED_AT, direction: ASC }
          ) {
            nodes {
              createdAt
            }
          }
          lastContributionReceived: orders(
            limit: 1
            status: [PAID, ACTIVE]
            orderBy: { field: CREATED_AT, direction: DESC }
          ) {
            nodes {
              createdAt
            }
          }
          numberOfContributions: orders(status: [PAID, ACTIVE]) {
            totalCount
          }
        }
      }
    }
  }
`;

const csvMapping: Record<Fields, string | ((account: HostedAccount, host: HostedCollectivesHost) => unknown)> = {
  name: 'name',
  slug: 'slug',
  type: 'type',
  legalName: 'legalName',
  description: 'description',
  website: 'website',
  currency: 'currency',
  tags: (account) => account.tags?.join(', '),
  approvedAt: (account) => shortDate(account.approvedAt),
  hostFeePercent: 'hostFeePercent',
  balance: (account) => (account.stats ? amountAsString(account.stats.balance) : ''),
  adminEmails: (account) =>
    compact(account.admins?.nodes?.map((member) => member?.account && formatContact(member.account))).join(', '),
  adminCount: (account) => account.admins?.totalCount,
  firstContributionDate: (account) => shortDate(account.firstContributionReceived?.nodes?.[0]?.createdAt),
  lastContributionDate: (account) => shortDate(account.lastContributionReceived?.nodes?.[0]?.createdAt),
  firstExpenseDate: (account) => shortDate(account.firstExpenseReceived?.nodes?.[0]?.createdAt),
  lastExpenseDate: (account) => shortDate(account.lastExpenseReceived?.nodes?.[0]?.createdAt),
  status: (account, host) => {
    if (account.host?.id !== host.id) {
      return 'UNHOSTED';
    } else if (account.isFrozen) {
      return 'FROZEN';
    } else {
      return 'ACTIVE';
    }
  },
  // Added fields
  dateApplied: (account) => shortDate(account.hostApplication?.createdAt),
  unhostedAt: (account) => shortDate(account.unhostedAt),
  unfrozenAt: (account) => shortDate(account.unfrozenAt),
  startsAt: (account) => shortDate(account.startsAt),
  endsAt: (account) => shortDate(account.endsAt),
  numberOfExpensesYear: (account) => account.yearSummary?.expenseCount,
  valueOfExpensesYear: (account) =>
    account.yearSummary?.expenseTotal && amountAsString(account.yearSummary.expenseTotal),
  maxExpenseValueYear: (account) =>
    account.yearSummary?.expenseMaxValue && amountAsString(account.yearSummary.expenseMaxValue),
  numberOfPayeesYear: (account) => account.yearSummary?.expenseDistinctPayee,
  numberOfContributionsYear: (account) => account.yearSummary?.contributionCount,
  valueOfContributionsYear: (account) =>
    account.yearSummary?.contributionTotal && amountAsString(account.yearSummary.contributionTotal),
  valueOfRefundedContributionsYear: (account) =>
    account.yearSummary?.contributionRefundedTotal && amountAsString(account.yearSummary.contributionRefundedTotal),
  valueOfHostFeeYear: (account) =>
    account.yearSummary?.hostFeeTotal && amountAsString(account.yearSummary.hostFeeTotal),
  spentTotalYear: (account) => account.yearSummary?.spentTotal && amountAsString(account.yearSummary.spentTotal),
  receivedTotalYear: (account) =>
    account.yearSummary?.receivedTotal && amountAsString(account.yearSummary.receivedTotal),
  numberOfExpensesAllTime: (account) => account.allTimeSummary?.expenseCount,
  valueOfExpensesAllTime: (account) =>
    account.allTimeSummary?.expenseTotal && amountAsString(account.allTimeSummary.expenseTotal),
  maxExpenseValueAllTime: (account) =>
    account.allTimeSummary?.expenseMaxValue && amountAsString(account.allTimeSummary.expenseMaxValue),
  numberOfPayeesAllTime: (account) => account.allTimeSummary?.expenseDistinctPayee,
  numberOfContributionsAllTime: (account) => account.allTimeSummary?.contributionCount,
  valueOfContributionsAllTime: (account) =>
    account.allTimeSummary?.contributionTotal && amountAsString(account.allTimeSummary.contributionTotal),
  valueOfRefundedContributionsAllTime: (account) =>
    account.allTimeSummary?.contributionRefundedTotal &&
    amountAsString(account.allTimeSummary.contributionRefundedTotal),
  valueOfHostFeeAllTime: (account) =>
    account.allTimeSummary?.hostFeeTotal && amountAsString(account.allTimeSummary.hostFeeTotal),
  spentTotalAllTime: (account) =>
    account.allTimeSummary?.spentTotal && amountAsString(account.allTimeSummary.spentTotal),
  receivedTotalAllTime: (account) =>
    account.allTimeSummary?.receivedTotal && amountAsString(account.allTimeSummary.receivedTotal),
  expenseMonthlyAverageCount: (account) => account.allTimeSummary?.expenseMonthlyAverageCount,
  expenseMonthlyAverageTotal: (account) =>
    account.allTimeSummary?.expenseMonthlyAverageTotal &&
    amountAsString(account.allTimeSummary.expenseMonthlyAverageTotal),
  contributionMonthlyAverageCount: (account) => account.allTimeSummary?.contributionMonthlyAverageCount,
  contributionMonthlyAverageTotal: (account) =>
    account.allTimeSummary?.contributionMonthlyAverageTotal &&
    amountAsString(account.allTimeSummary.contributionMonthlyAverageTotal),
  spentTotalMonthlyAverage: (account) =>
    account.allTimeSummary?.spentTotalMonthlyAverage && amountAsString(account.allTimeSummary.spentTotalMonthlyAverage),
  receivedTotalMonthlyAverage: (account) =>
    account.allTimeSummary?.receivedTotalMonthlyAverage &&
    amountAsString(account.allTimeSummary.receivedTotalMonthlyAverage),
  spentTotalYearlyAverage: (account) =>
    account.allTimeSummary?.spentTotalYearlyAverage && amountAsString(account.allTimeSummary.spentTotalYearlyAverage),
  receivedTotalYearlyAverage: (account) =>
    account.allTimeSummary?.receivedTotalYearlyAverage &&
    amountAsString(account.allTimeSummary.receivedTotalYearlyAverage),
};

// Generated by `amountAsString`, a negative amount starts with `-` (`-$3.00 USD`)
const amountStringFields: ReadonlySet<Fields> = new Set<Fields>([
  'balance',
  'valueOfExpensesYear',
  'maxExpenseValueYear',
  'valueOfContributionsYear',
  'valueOfRefundedContributionsYear',
  'valueOfHostFeeYear',
  'spentTotalYear',
  'receivedTotalYear',
  'valueOfExpensesAllTime',
  'maxExpenseValueAllTime',
  'valueOfContributionsAllTime',
  'valueOfRefundedContributionsAllTime',
  'valueOfHostFeeAllTime',
  'spentTotalAllTime',
  'receivedTotalAllTime',
  'expenseMonthlyAverageTotal',
  'contributionMonthlyAverageTotal',
  'spentTotalMonthlyAverage',
  'receivedTotalMonthlyAverage',
  'spentTotalYearlyAverage',
  'receivedTotalYearlyAverage',
]);

const hostedCollectives: RequestHandler<{ slug: string; format: 'csv' | 'json' }> = async (req, res) => {
  if (!['HEAD', 'GET'].includes(req.method)) {
    res.status(405).send({ error: { message: 'Method not allowed' } });
    return;
  }
  try {
    // Forward Api Key or Authorization header
    const headers: Record<string, string> = {};
    const apiKey = (req.get('Api-Key') || req.query.apiKey) as string | undefined;
    const personalToken = (req.get('Personal-Token') || req.query.personalToken) as string | undefined;
    // Support Cookies for direct-download capability
    const authorization = req.get('Authorization') || req.cookies?.authorization;

    if (authorization) {
      headers['Authorization'] = authorization;
    } else if (apiKey) {
      headers['Api-Key'] = apiKey;
    } else if (personalToken) {
      headers['Personal-Token'] = personalToken;
    }

    setPrivateCacheHeadersIfAuthenticated(req, res);

    const hostSlug = req.params.slug;
    assert(hostSlug, 'Please provide a slug');

    const hostResult = await graphqlRequest<HostForHostedCollectivesQuery>(
      hostQuery,
      { hostSlug },
      { version: 'v2', headers },
    );
    const host = hostResult.host;
    assert(host, 'Could not find Host');

    const fields = (get(req.query, 'fields', '') as string)
      .split(',')
      .map(trim)
      .filter((v) => !!v) as Fields[];

    const variables: Record<string, unknown> & { offset: number } = {
      hostSlug,
      hostCurrency: host.currency,
      limit: req.method === 'HEAD' ? 0 : req.query.limit ? toNumber(req.query.limit) : 100,
      offset: req.query.offset ? toNumber(req.query.offset) : 0,
      sort: req.query.sort && JSON.parse(req.query.sort as string),
      consolidatedBalance: req.query.consolidatedBalance && JSON.parse(req.query.consolidatedBalance as string),
      hostFeesStructure: req.query.hostFeesStructure,
      searchTerm: req.query.searchTerm,
      type: splitEnums(req.query.type as string),
      isApproved: req.query.isApproved ? parseToBooleanDefaultTrue(req.query.isApproved as string) : undefined,
      isFrozen: req.query.isFrozen ? parseToBooleanDefaultTrue(req.query.isFrozen as string) : undefined,
      isUnhosted: req.query.isUnhosted ? parseToBooleanDefaultTrue(req.query.isUnhosted as string) : undefined,
      currencies: splitEnums(req.query.currencies as string),
      lastYear: moment().subtract(1, 'year').toISOString(),
      includeYearSummary: fields.some((field) =>
        [
          'numberOfExpensesYear',
          'valueOfExpensesYear',
          'maxExpenseValueYear',
          'numberOfPayeesYear',
          'numberOfContributionsYear',
          'valueOfContributionsYear',
          'valueOfRefundedContributionsYear',
          'valueOfHostFeeYear',
          'spentTotalYear',
          'receivedTotalYear',
        ].includes(field),
      ),
      includeAllTimeSummary: fields.some((field) =>
        [
          'numberOfExpensesAllTime',
          'valueOfExpensesAllTime',
          'maxExpenseValueAllTime',
          'numberOfPayeesAllTime',
          'numberOfContributionsAllTime',
          'valueOfContributionsAllTime',
          'valueOfRefundedContributionsAllTime',
          'valueOfHostFeeAllTime',
          'spentTotalAllTime',
          'receivedTotalAllTime',
          'expenseMonthlyAverageCount',
          'expenseMonthlyAverageTotal',
          'contributionMonthlyAverageCount',
          'contributionMonthlyAverageTotal',
          'spentTotalYearlyAverage',
          'receivedTotalYearlyAverage',
        ].includes(field),
      ),
    };

    if (req.query.startsAtFrom) {
      variables['startsAtFrom'] = moment.utc(req.query.startsAtFrom as string).toISOString();
    }
    if (req.query.startsAtTo) {
      // Detect short form (e.g: 2021-08-30)
      const shortDate = (req.query.startsAtTo as string).match(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
      const startsAtTo = moment.utc(req.query.startsAtTo as string);
      // Extend to end of the day, 1 sec before midnight
      if (shortDate) {
        startsAtTo.set('hour', 23).set('minute', 59).set('second', 59);
      }
      variables['startsAtTo'] = startsAtTo.toISOString();
    }

    const fetchAll = variables.offset ? false : parseToBooleanDefaultFalse(req.query.fetchAll as string);
    logger.debug('hostedCollectives:query', { variables, headers });

    let result = await graphqlRequest<HostedCollectivesQuery>(hostedCollectivesQuery, variables, {
      version: 'v2',
      headers,
    });

    let { host: hostedHost, page } = getHostedAccountsPage(result);

    switch (req.params.format) {
      case 'csv': {
        if (req.params.format === 'csv') {
          res.append('Content-Type', `text/csv;charset=utf-8`);
        } else {
          res.append('Content-Type', `text/plain;charset=utf-8`);
        }
        const filename = `hosted-collectives-${hostSlug}-${moment.utc().format('YYYYMMDD')}.${req.params.format}`;
        res.append('Content-Disposition', `attachment; filename="${filename}"`);
        res.append('Access-Control-Expose-Headers', 'X-Exported-Rows');
        res.append('X-Exported-Rows', String(page.totalCount));
        if (req.method === 'HEAD') {
          res.status(200).end();
          return;
        }

        if (page.totalCount === 0) {
          res.write(rowsToCsv([], { fields }));
          res.write(`\n`);
          res.end();
          return;
        }

        const mapping = pick(csvMapping, fields);
        const mappedTransactions = page.nodes.map((t) => applyMapping(mapping, t, hostedHost));
        res.write(rowsToCsv(mappedTransactions, {}, amountStringFields));
        res.write(`\n`);

        if (page.totalCount > page.limit) {
          if (fetchAll && page.limit > 0) {
            do {
              variables.offset += page.limit;
              result = await graphqlRequest<HostedCollectivesQuery>(hostedCollectivesQuery, variables, {
                version: 'v2',
                headers,
              });
              ({ host: hostedHost, page } = getHostedAccountsPage(result));
              const mappedTransactions = page.nodes.map((t) => applyMapping(mapping, t, hostedHost));
              res.write(rowsToCsv(mappedTransactions, { header: false }, amountStringFields));
              res.write(`\n`);
            } while (hasNextPage(page));
          } else {
            res.write(`Warning: totalCount is ${page.totalCount} and limit was ${page.limit}`);
          }
        }

        res.end();
        break;
      }
      default:
        res.send(hostedHost.hostedAccounts);
        break;
    }
  } catch (err) {
    // Everything thrown by the GraphQL client is an Error
    const { message } = err as Error;
    if (message.match(/not found/i)) {
      res.status(404).send('Host not found');
    } else {
      logger.error(`Error while fetching hosted collectives: ${message}`);
      logger.debug(err);
      if (res.headersSent) {
        res.end(`\nError while fetching hosted collectives.`);
      } else {
        res.status(400).send(`Error while fetching hosted collectives.`);
      }
    }
  }
};

export default hostedCollectives;

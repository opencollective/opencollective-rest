import cors from 'cors';
import type { Express, RequestHandler } from 'express';

import controllers from './controllers';

/**
 * Deprecated endpoints, without a removal date: signalled with the `Deprecation` header (RFC 9745) and a `Link`
 * to the successor (RFC 8288).
 */
const deprecated =
  (since: number, successor: (params: Record<string, string>) => string): RequestHandler<Record<string, string>> =>
  (req, res, next) => {
    res.setHeader('Deprecation', `@${since}`);
    res.setHeader('Link', `<${successor(req.params)}>; rel="successor-version"`);
    next();
  };

// The v1 members endpoints: `/v2/:slug/contributors.(json|csv)` replaces them
const deprecatedMembersRoute = deprecated(
  Date.UTC(2026, 10, 23) / 1000, // 2026-11-23
  (params) => `/v2/${params.eventSlug || params.collectiveSlug}/contributors.${params.format.toLowerCase()}`,
);

// The v1 transactions endpoint, deprecated on 2026-11-30, is gone: `/v2/:slug/transactions.json` replaces it
const removedTransactionsRoute: RequestHandler<Record<string, string>> = (req, res) => {
  const successor = `/v2/${encodeURIComponent(req.params.collectiveSlug)}/transactions.json`;
  res.setHeader('Deprecation', `@${Date.UTC(2026, 10, 30) / 1000}`);
  res.setHeader('Link', `<${successor}>; rel="successor-version"`);
  res.status(410).send({ error: `This endpoint has been removed, use ${successor} instead.` });
};

export const loadRoutes = (app: Express) => {
  app.use(cors());

  app.get('/', (req, res) => {
    res.send('This is the Open Collective REST API.');
  });

  /**
   * Prevent indexation from search engines
   */
  app.get('/robots.txt', (req, res) => {
    res.setHeader('Content-Type', 'text/plain');
    res.send('User-agent: *\nDisallow: /');
  });

  // RegExp routes retain the constrained optional params supported by Express 4.
  // Named groups populate req.params; /i and /? preserve case and trailing-slash behavior.
  app.get(/^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\.(?<format>json)\/?$/i, controllers.collectives.info);
  app.get(
    /^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\/members\.(?<format>json|csv)\/?$/i,
    deprecatedMembersRoute,
    controllers.members.list,
  );
  app.get(
    /^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\/members\/(?<backerType>all|users|organizations)\.(?<format>json|csv)\/?$/i,
    deprecatedMembersRoute,
    controllers.members.list,
  );
  app.get(
    /^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\/tiers\/(?<tierSlug>[^/]+?)\/(?<backerType>all|users|organizations)\.(?<format>json|csv)\/?$/i,
    deprecatedMembersRoute,
    controllers.members.list,
  );

  app.get(
    /^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\/events\/(?<eventSlug>[^/]+?)\.(?<format>json)\/?$/i,
    controllers.events.info,
  );
  app.get(
    /^(?:\/(?<version>v1))?\/(?<collectiveSlug>[^/]+?)\/events\/(?<eventSlug>[^/]+?)\/(?<role>attendees|organizers|all)\.(?<format>json|csv)\/?$/i,
    deprecatedMembersRoute,
    controllers.members.list,
  );

  /* API v1 */

  // Removed: transactions of a collective given its slug.
  app.get('/v1/collectives/:collectiveSlug/transactions', removedTransactionsRoute);

  /* API v2 */

  app.get(
    /^\/v2\/(?<slug>[^/]+?)\/tier\/(?<tierSlug>[^/]+?)\/orders(?:\/(?<filter>incoming))?(?:\/(?<status>active|cancelled|error|paid|pending))?\/?$/i,
    controllers.accountOrders,
  );

  app.get(
    /^\/v2\/(?<slug>[^/]+?)\/orders(?:\/(?<filter>incoming|outgoing))?(?:\/(?<status>active|cancelled|error|paid|pending))?\/?$/i,
    controllers.accountOrders,
  );

  app.all(
    /^\/v2\/(?<slug>[^/]+?)\/(?<reportType>hostTransactions|transactions)(?:\/(?<type>credit|debit))?(?:\/(?<kind>contribution|expense|added_funds|host_fee|host_fee_share|host_fee_share_debt|platform_tip|platform_tip_debt))?\.(?<format>json|csv|txt)\/?$/i,
    controllers.accountTransactions,
  );

  app.get(/^\/v2\/(?<slug>[^/]+?)\/contributors\.(?<format>json|csv)\/?$/i, controllers.accountContributors);

  app.all(/^\/v2\/(?<slug>[^/]+?)\/hosted-collectives\.(?<format>json|csv)\/?$/i, controllers.hostedCollectives);
};

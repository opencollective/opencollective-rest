import { string as stringFormatter } from '@json2csv/formatters';
import { Parser, type ParserOptions } from '@json2csv/plainjs';
import type { Request, Response } from 'express';
import { get, mapValues, toUpper, trim } from 'lodash';

export const getBaseApiUrl = () => {
  return process.env.API_URL;
};

// The service authenticates with its `oc-secret` header (see graphql.ts), `apiKey` is the one of the user, if any
export const getGraphqlUrl = ({ apiKey, version }: { apiKey?: string; version?: string } = {}) => {
  const url = `${getBaseApiUrl()}/graphql/${version || 'v2'}`;
  return apiKey ? `${url}?apiKey=${apiKey}` : url;
};

/**
 * Gives the number of days between two dates
 */
export const days = (d1: string | number | Date, d2: string | number | Date = new Date()) => {
  const oneDay = 24 * 60 * 60 * 1000; // hours*minutes*seconds*milliseconds
  return Math.round(Math.abs((new Date(d1).getTime() - new Date(d2).getTime()) / oneDay));
};

// Spreadsheet apps evaluate a cell starting with one of these as a formula, some also read the fullwidth forms
const FORMULA_LEADING_CHARACTERS = /^[=+\-@\t\r\n＝＋－＠]/;

/**
 * Prefixes with `'` the text that a spreadsheet would evaluate as a formula (`=1+1`), so it's displayed as text.
 * Anything else is returned unchanged, including numbers: `-3` is not a formula.
 */
export const neutralizeCsvCell = <T>(value: T): T | string => {
  return typeof value === 'string' && FORMULA_LEADING_CHARACTERS.test(value) ? `'${value}` : value;
};

const quoteCsvString = stringFormatter();

/**
 * Serializes rows with `@json2csv/plainjs`, neutralizing formula-leading text (see `neutralizeCsvCell`) in every
 * cell and header label. The values of `trustedFields` are serialized as they are: use it for the columns that the
 * code generates and that can legitimately start with `-`, like the amounts of `amountAsString` (`-$3.00 USD`).
 */
export function rowsToCsv(
  rows: Array<Record<string, unknown>>,
  opts: ParserOptions = {},
  trustedFields: ReadonlySet<string> = new Set(),
) {
  const parser = new Parser({
    ...opts,
    // Header labels can come from the `fields` query parameter
    formatters: { ...opts.formatters, header: (label: string) => quoteCsvString(neutralizeCsvCell(label)) },
  });
  const neutralizedRows = rows.map((row) =>
    mapValues(row, (value, field) => (trustedFields.has(field) ? value : neutralizeCsvCell(value))),
  );
  return parser.parse(neutralizedRows);
}

export function json2csv(json: Array<Record<string, unknown>>, fields: string[] = Object.keys(json[0])) {
  const lines = [`"${fields.join('","')}"`];
  json.forEach((row) => {
    lines.push(
      `"${fields
        .map((field) => row[field])
        .map((td) => {
          if (typeof td === 'string') {
            return neutralizeCsvCell(td)
              .replace(/"/g, '""')
              .replace(/\r\n|[\r\n]/g, '  ');
          } else if (td !== undefined && td !== null) {
            return td;
          } else {
            return '';
          }
        })
        .join('","')}"`,
    );
  });
  return lines.join('\n');
}

export const parseToBooleanDefaultFalse = (value: null | undefined | string | boolean) => {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  const string = value.toString().trim().toLowerCase();
  return ['on', 'enabled', '1', 'true', 'yes', 1].includes(string);
};

export const parseToBooleanDefaultTrue = (value: null | undefined | string | boolean) => {
  if (value === null || value === undefined || value === '') {
    return true;
  }
  const string = value.toString().trim().toLowerCase();
  return !['off', 'disabled', '0', 'false', 'no', 0].includes(string);
};

export const splitIds = (str?: string) => str?.split(',').map(trim) || [];

export const splitEnums = (str?: string) => splitIds(str).map(toUpper);

export type FieldMapping<TRow, TMeta = undefined> = Record<string, string | ((row: TRow, meta: TMeta) => unknown)>;

export const applyMapping = <TRow, TMeta = undefined>(
  mapping: FieldMapping<TRow, TMeta>,
  row: TRow,
  meta?: TMeta,
): Record<string, unknown> => {
  const res: Record<string, unknown> = {};
  Object.keys(mapping).map((key) => {
    const val = mapping[key];
    if (typeof val === 'function') {
      return (res[key] = val(row, meta as TMeta));
    } else {
      return (res[key] = get(row, val));
    }
  });
  return res;
};

export const isAuthenticatedRequest = (req: Request) => {
  return Boolean(
    req.cookies?.authorization ||
    req.get('Authorization') ||
    req.get('Api-Key') ||
    req.get('Personal-Token') ||
    req.query.apiKey ||
    req.query.personalToken,
  );
};

/** Prevent CDN/browser caching of authenticated export responses (defence in depth). */
export const setPrivateCacheHeadersIfAuthenticated = (req: Request, res: Response) => {
  if (isAuthenticatedRequest(req)) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
};

/**
 * Whether an `Authorization` value (header or cookie, with or without the `Bearer ` prefix) holds a user session
 * token, as sent by the frontend and by the API export worker. OAuth tokens (scope `oauth`) and anything that is not
 * a JWT return false. The signature is not checked (the REST service doesn't have the secret): use this for
 * best-effort decisions only, never for access control.
 */
export const isUserSessionToken = (authorization?: string | null): boolean => {
  const token = authorization?.replace(/^Bearer\s+/i, '').trim();
  const payload = token?.split('.')[1];
  if (!payload) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    // Same default as the API: a token without scope is a session token
    return Boolean(decoded) && typeof decoded === 'object' && (decoded.scope || 'session') === 'session';
  } catch {
    return false;
  }
};

import type { Request, Response } from 'express';
import { get, toUpper, trim } from 'lodash';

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

export function json2csv(json: Array<Record<string, unknown>>, fields: string[] = Object.keys(json[0])) {
  const lines = [`"${fields.join('","')}"`];
  json.forEach((row) => {
    lines.push(
      `"${fields
        .map((field) => row[field])
        .map((td) => {
          if (typeof td === 'string') {
            return td.replace(/"/g, '""').replace(/\n/g, '  ');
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

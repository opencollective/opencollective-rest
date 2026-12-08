import crypto from 'crypto';
import querystring from 'querystring';

import { ServerError } from '@apollo/client/errors';
import type { RequestEventData } from '@sentry/node';
import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { cloneDeep, compact } from 'lodash';

import { logger } from '../logger';

const TRACES_SAMPLE_RATE = parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '') || 0;
const PROFILES_SAMPLE_RATE = parseFloat(process.env.SENTRY_PROFILES_SAMPLE_RATE ?? '') || 0;

export const checkIfSentryConfigured = () => Boolean(process.env.SENTRY_DSN);

export enum HandlerType {
  EXPRESS = 'EXPRESS',
  FALLBACK = 'FALLBACK',
}

export type CaptureErrorParams = {
  severity?: Sentry.SeverityLevel;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
  handler?: HandlerType | `${HandlerType}`;
};

const SENSITIVE_KEY_PATTERN =
  /authorization|api[-_]?key|personal[-_]?token|cookie|set-cookie|token|secret|password|(?:^|[-_])key$/i;

// Credentials passed as URL parameters, e.g. in a FetchError message (`request to <url> failed`) or a breadcrumb URL
const SENSITIVE_URL_PARAM_PATTERN = /([?&](?:api[-_]?key|personal[-_]?token|access[-_]?token|token)=)[^&\s#"'`]+/gi;

export const redactSecretsFromString = <T>(value: T): T => {
  return (typeof value === 'string' ? value.replace(SENSITIVE_URL_PARAM_PATTERN, '$1[Filtered]') : value) as T;
};

// The API is temporarily unavailable (deploy, restart, overload). It is monitored on its own, and the error status is
// forwarded to the client, so there is nothing to act on in this service.
const UPSTREAM_UNAVAILABLE_STATUSES = [502, 503, 504];

export const shouldReportExpressError = (error: unknown): boolean => {
  if (ServerError.is(error) && UPSTREAM_UNAVAILABLE_STATUSES.includes(error.statusCode)) {
    return false;
  }
  const { status, statusCode } = (error ?? {}) as { status?: unknown; statusCode?: unknown };
  const httpStatus = Number(status ?? statusCode ?? 500);
  return Number.isInteger(httpStatus) ? httpStatus >= 500 : true;
};

export const isValidDebugSentryKey = (provided: unknown): boolean => {
  const expected = process.env.DEBUG_SENTRY_KEY;
  if (!expected || typeof provided !== 'string' || !provided) {
    return false;
  }
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(providedBuffer, expectedBuffer);
};

const redactValue = () => '[Filtered]';

const redactObject = (value: unknown, depth = 0): unknown => {
  if (depth > 5 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = { ...(value as Record<string, unknown>) };
    for (const key of Object.keys(result)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = redactValue();
      } else {
        result[key] = redactObject(result[key], depth + 1);
      }
    }
    return result;
  }
  return value;
};

export const redactSensitiveDataFromRequest = (
  rawRequest: RequestEventData | undefined,
): RequestEventData | undefined => {
  if (!rawRequest) {
    return rawRequest;
  }

  const request = cloneDeep(rawRequest);

  try {
    if (typeof request.data === 'string' && request.data) {
      request.data = JSON.stringify(redactObject(JSON.parse(request.data)));
    } else if (request.data && typeof request.data === 'object') {
      request.data = redactObject(request.data);
    }
  } catch {
    // request data is not JSON, leave as is
  }

  if (request.headers) {
    const headers: Record<string, string> = {};
    for (const key of Object.keys(request.headers)) {
      headers[key] = SENSITIVE_KEY_PATTERN.test(key) ? redactValue() : request.headers[key];
    }
    request.headers = headers;
  }

  if (request.cookies) {
    // redactObject only swaps values for strings, but it is typed as unknown since it also handles nested data
    request.cookies = redactObject(request.cookies) as RequestEventData['cookies'];
  }

  if (request.url) {
    request.url = redactSecretsFromString(request.url);
  }

  if (request['query_string']) {
    const parsed =
      typeof request['query_string'] === 'string'
        ? querystring.parse(request['query_string'])
        : request['query_string'];
    // Sentry accepts any JSON-like value here at runtime, whereas its type only models flat string maps
    request['query_string'] = redactObject(parsed) as RequestEventData['query_string'];
  }

  return request;
};

/**
 * Removes credentials from the free-text parts of an event (messages, exception values, breadcrumbs) and its request.
 */
export const redactSensitiveDataFromEvent = <T extends Sentry.Event>(event: T): T => {
  event.request = redactSensitiveDataFromRequest(event.request);
  event.message = redactSecretsFromString(event.message);
  if (event.transaction) {
    event.transaction = redactSecretsFromString(event.transaction);
  }
  event.exception?.values?.forEach((exception) => {
    exception.value = redactSecretsFromString(exception.value);
  });
  event.breadcrumbs?.forEach((breadcrumb) => {
    breadcrumb.message = redactSecretsFromString(breadcrumb.message);
    if (breadcrumb.data?.url) {
      breadcrumb.data.url = redactSecretsFromString(breadcrumb.data.url);
    }
  });
  return event;
};

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.OC_ENV || process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
  release: process.env.HEROKU_SLUG_COMMIT,
  dist: process.env.OC_ENV || process.env.NODE_ENV,
  enabled: checkIfSentryConfigured() && process.env.NODE_ENV !== 'test',
  attachStacktrace: true,
  // Uncaught exceptions and unhandled rejections are reported by Sentry's default integrations.
  integrations: compact([
    PROFILES_SAMPLE_RATE > 0 && nodeProfilingIntegration(),
    // Captures errors thrown in (or forwarded with next(err) from) Express handlers. Only 5xx are reported, except
    // when the API is unavailable (see shouldReportExpressError).
    Sentry.expressIntegration({
      shouldHandleError: shouldReportExpressError,
    }),
  ]),
  beforeSend(event) {
    return redactSensitiveDataFromEvent(event);
  },
  beforeSendTransaction(event) {
    return redactSensitiveDataFromEvent(event);
  },
  tracesSampler: (samplingContext) => {
    if (!TRACES_SAMPLE_RATE || !samplingContext) {
      return 0;
    } else if (samplingContext.normalizedRequest?.headers?.['x-sentry-force-sample']) {
      return 1;
    } else {
      return samplingContext.inheritOrSampleWith(TRACES_SAMPLE_RATE);
    }
  },
  // Relative to tracesSampler
  profileSessionSampleRate: PROFILES_SAMPLE_RATE,
});

export function reportErrorToSentry(err: Error, params: CaptureErrorParams = {}): void {
  if (checkIfSentryConfigured() && process.env.NODE_ENV !== 'test') {
    Sentry.withScope((scope) => {
      scope.setLevel(params.severity || 'error');
      if (params.handler) {
        scope.setTag('handler', params.handler);
      }
      if (params.tags) {
        for (const [key, value] of Object.entries(params.tags)) {
          scope.setTag(key, value);
        }
      }
      if (params.extra) {
        for (const [key, value] of Object.entries(params.extra)) {
          scope.setExtra(key, value);
        }
      }
      Sentry.captureException(err);
    });
  } else if (process.env.NODE_ENV !== 'test') {
    logger.error(err.stack || err.message);
  }
}

export function reportMessageToSentry(message: string, params: CaptureErrorParams = {}): void {
  if (checkIfSentryConfigured() && process.env.NODE_ENV !== 'test') {
    Sentry.withScope((scope) => {
      scope.setLevel(params.severity || 'error');
      if (params.handler) {
        scope.setTag('handler', params.handler);
      }
      Sentry.captureMessage(message);
    });
  } else if (process.env.NODE_ENV !== 'test') {
    logger.error(`[Sentry fallback] ${message}`);
  }
}

export { Sentry };
export default Sentry;

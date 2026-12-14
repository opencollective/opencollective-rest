import { isUserSessionToken } from '../../../src/server/lib/utils';
import { generateJWT } from '../../utils';

const unsignedJwt = (payload: Record<string, unknown>) =>
  ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'signature'].join('.');

describe('isUserSessionToken', () => {
  it('accepts a session token, with or without the Bearer prefix', () => {
    const token = generateJWT();
    expect(isUserSessionToken(token)).toBe(true);
    expect(isUserSessionToken(`Bearer ${token}`)).toBe(true);
  });

  it('treats a token without scope as a session token, like the API', () => {
    expect(isUserSessionToken(`Bearer ${unsignedJwt({ sub: '1' })}`)).toBe(true);
  });

  it('rejects OAuth tokens and other scopes', () => {
    expect(isUserSessionToken(`Bearer ${unsignedJwt({ scope: 'oauth' })}`)).toBe(false);
    expect(isUserSessionToken(`Bearer ${unsignedJwt({ scope: 'login' })}`)).toBe(false);
  });

  it('rejects missing and malformed values', () => {
    expect(isUserSessionToken(undefined)).toBe(false);
    expect(isUserSessionToken('')).toBe(false);
    expect(isUserSessionToken('Bearer abc')).toBe(false);
    expect(isUserSessionToken('Bearer a.!!!.c')).toBe(false);
    expect(isUserSessionToken(`Bearer a.${Buffer.from('null').toString('base64url')}.c`)).toBe(false);
  });
});

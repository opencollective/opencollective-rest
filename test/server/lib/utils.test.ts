import { isUserSessionToken, json2csv, neutralizeCsvCell, rowsToCsv } from '../../../src/server/lib/utils';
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

describe('neutralizeCsvCell', () => {
  it('prefixes formula-leading text with a quote', () => {
    for (const value of [
      '=1+1',
      '+1+1',
      '-1+1',
      '@SUM(1,1)',
      '\t=1+1',
      '\r=1+1',
      '\n=1+1',
      '＝1+1',
      '＋1',
      '－1',
      '＠SUM(1,1)',
      ' =1+1',
      '\u0000=1+1',
      '\u000b=1+1',
      '\uFEFF=1+1',
    ]) {
      expect(neutralizeCsvCell(value)).toEqual(`'${value}`);
    }
  });

  it('leaves other text unchanged', () => {
    for (const value of ['', 'Jane', "'=1+1", 'a=1+1', 'https://example.com', '2026-01-01']) {
      expect(neutralizeCsvCell(value)).toEqual(value);
    }
  });

  it('leaves values that are not text unchanged', () => {
    for (const value of [-3, 0, true, null, undefined, { value: '=1+1' }, ['=1+1']]) {
      expect(neutralizeCsvCell(value)).toBe(value);
    }
  });
});

describe('json2csv', () => {
  it('neutralizes formula-leading text, not numbers nor the header', () => {
    const csv = json2csv([{ name: '=1+1', company: '@SUM(1,1)', note: '\r=1+1\r\nok "x"', amount: -3 }]);
    expect(csv.split('\n')).toEqual([
      '"name","company","note","amount"',
      `"'=1+1","'@SUM(1,1)","'  =1+1  ok ""x""","-3"`,
    ]);
  });

  it('serializes and neutralizes the values that are not text, numbers nor booleans', () => {
    expect(json2csv([{ list: ['=1+1', 'x"y'], data: { a: 1 }, flag: true }]).split('\n')).toEqual([
      '"list","data","flag"',
      `"[""=1+1"",""x\\""y""]","{""a"":1}","true"`,
    ]);
  });
});

describe('rowsToCsv', () => {
  const rows = [{ name: '-1+1', email: '\t=1+1', amount: -3, displayAmount: '-$3.00 USD', tags: ['=1+1'] }];

  it('neutralizes formula-leading text, not numbers nor the header', () => {
    expect(rowsToCsv(rows).split('\n')).toEqual([
      '"name","email","amount","displayAmount","tags"',
      `"'-1+1","'\t=1+1",-3,"'-$3.00 USD","[""=1+1""]"`,
    ]);
  });

  it('leaves the trusted fields unchanged', () => {
    expect(rowsToCsv(rows, { header: false }, new Set(['displayAmount']))).toEqual(
      `"'-1+1","'\t=1+1",-3,"-$3.00 USD","[""=1+1""]"`,
    );
  });

  it('neutralizes the text that a dotted field reads in an object, also in a trusted field', () => {
    const nested = [{ data: { note: '=1+1', list: ['@SUM(1,1)'] }, displayAmount: '-$3.00 USD', empty: null }];
    const fields = ['data.note', 'data.list[0]', 'data', 'displayAmount', 'displayAmount.value', 'empty'];
    expect(rowsToCsv(nested, { fields, header: false }, new Set(['displayAmount']))).toEqual(
      `"'=1+1","'@SUM(1,1)","{""note"":""=1+1"",""list"":[""@SUM(1,1)""]}","-$3.00 USD","'-$3.00 USD",`,
    );
  });

  it('neutralizes the header labels', () => {
    expect(rowsToCsv([], { fields: ['name', '=1+1', { label: '@SUM(1,1)', value: 'email' }] })).toEqual(
      `"name","'=1+1","'@SUM(1,1)"`,
    );
  });
});

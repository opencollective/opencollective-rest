import gql from 'graphql-tag';
import nodeFetch from 'node-fetch';

import { graphqlRequest } from '../../../src/server/lib/graphql';

jest.mock('node-fetch', () => jest.fn());

const nodeFetchMock = nodeFetch as unknown as jest.Mock;

const query = gql`
  query Test {
    host(slug: "test") {
      id
    }
  }
`;

const mockResponse = () =>
  nodeFetchMock.mockImplementation(async () => {
    const { Response } = jest.requireActual('node-fetch');
    return new Response(JSON.stringify({ data: { host: { id: '1' } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

describe('server/lib/graphql', () => {
  const previousEnv = { API_URL: process.env.API_URL, API_KEY: process.env.API_KEY };

  beforeEach(() => {
    process.env.API_URL = 'https://api.example.com';
    process.env.API_KEY = 'internal-key';
    nodeFetchMock.mockReset();
    mockResponse();
  });

  afterAll(() => {
    process.env.API_URL = previousEnv.API_URL;
    process.env.API_KEY = previousEnv.API_KEY;
  });

  test('sends the internal API key in the body, not in the URL', async () => {
    await graphqlRequest(query, {}, { version: 'v2' });

    expect(nodeFetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = nodeFetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/graphql/v2');
    expect(JSON.parse(options.body)).toMatchObject({ ['api_key']: 'internal-key', operationName: 'Test' });
  });

  test('sends a user-provided API key in the Api-Key header, not in the URL or body', async () => {
    await graphqlRequest(query, {}, { version: 'v2', apiKey: 'user-key' });

    const [url, options] = nodeFetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/graphql/v2');
    expect(JSON.parse(options.body)).not.toHaveProperty('api_key');
    expect(options.headers['api-key'] ?? options.headers['Api-Key']).toBe('user-key');
    expect(JSON.stringify(options)).not.toContain('internal-key');
  });
});

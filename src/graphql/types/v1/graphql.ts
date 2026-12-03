/* eslint-disable */
import { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type AllTransactionsQueryVariables = Exact<{
  collectiveSlug: string;
  limit?: number | null | undefined;
  offset?: number | null | undefined;
  type?: string | null | undefined;
}>;

export type AllTransactionsQuery = {
  allTransactions: Array<
    | {
        id: number | null;
        uuid: string | null;
        type: string | null;
        amount: number | null;
        currency: string | null;
        hostCurrency: string | null;
        hostCurrencyFxRate: number | null;
        hostFeeInHostCurrency: number | null;
        platformFeeInHostCurrency: number | null;
        paymentProcessorFeeInHostCurrency: number | null;
        netAmountInCollectiveCurrency: number | null;
        createdAt: any;
        host: { id: number | null; slug: string | null } | null;
        createdByUser: { id: number | null; email: string | null } | null;
        fromCollective:
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | null;
        collective:
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | null;
        paymentMethod: { id: number | null; service: string | null; name: string | null } | null;
      }
    | {
        id: number | null;
        uuid: string | null;
        type: string | null;
        amount: number | null;
        currency: string | null;
        hostCurrency: string | null;
        hostCurrencyFxRate: number | null;
        hostFeeInHostCurrency: number | null;
        platformFeeInHostCurrency: number | null;
        paymentProcessorFeeInHostCurrency: number | null;
        netAmountInCollectiveCurrency: number | null;
        createdAt: any;
        host: { id: number | null; slug: string | null } | null;
        createdByUser: { id: number | null; email: string | null } | null;
        fromCollective:
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | null;
        collective:
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | { id: number | null; slug: string | null; name: string | null; image: string | null }
          | null;
        paymentMethod: { id: number | null; service: string | null; name: string | null } | null;
      }
    | null
  > | null;
};

export const AllTransactionsDocument = {
  kind: 'Document',
  definitions: [
    {
      kind: 'OperationDefinition',
      operation: 'query',
      name: { kind: 'Name', value: 'AllTransactions' },
      variableDefinitions: [
        {
          kind: 'VariableDefinition',
          variable: { kind: 'Variable', name: { kind: 'Name', value: 'collectiveSlug' } },
          type: { kind: 'NonNullType', type: { kind: 'NamedType', name: { kind: 'Name', value: 'String' } } },
        },
        {
          kind: 'VariableDefinition',
          variable: { kind: 'Variable', name: { kind: 'Name', value: 'limit' } },
          type: { kind: 'NamedType', name: { kind: 'Name', value: 'Int' } },
        },
        {
          kind: 'VariableDefinition',
          variable: { kind: 'Variable', name: { kind: 'Name', value: 'offset' } },
          type: { kind: 'NamedType', name: { kind: 'Name', value: 'Int' } },
        },
        {
          kind: 'VariableDefinition',
          variable: { kind: 'Variable', name: { kind: 'Name', value: 'type' } },
          type: { kind: 'NamedType', name: { kind: 'Name', value: 'String' } },
        },
      ],
      selectionSet: {
        kind: 'SelectionSet',
        selections: [
          {
            kind: 'Field',
            name: { kind: 'Name', value: 'allTransactions' },
            arguments: [
              {
                kind: 'Argument',
                name: { kind: 'Name', value: 'collectiveSlug' },
                value: { kind: 'Variable', name: { kind: 'Name', value: 'collectiveSlug' } },
              },
              {
                kind: 'Argument',
                name: { kind: 'Name', value: 'limit' },
                value: { kind: 'Variable', name: { kind: 'Name', value: 'limit' } },
              },
              {
                kind: 'Argument',
                name: { kind: 'Name', value: 'offset' },
                value: { kind: 'Variable', name: { kind: 'Name', value: 'offset' } },
              },
              {
                kind: 'Argument',
                name: { kind: 'Name', value: 'type' },
                value: { kind: 'Variable', name: { kind: 'Name', value: 'type' } },
              },
            ],
            selectionSet: {
              kind: 'SelectionSet',
              selections: [
                { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                { kind: 'Field', name: { kind: 'Name', value: 'uuid' } },
                { kind: 'Field', name: { kind: 'Name', value: 'type' } },
                { kind: 'Field', name: { kind: 'Name', value: 'amount' } },
                { kind: 'Field', name: { kind: 'Name', value: 'currency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'hostCurrency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'hostCurrencyFxRate' } },
                { kind: 'Field', name: { kind: 'Name', value: 'hostFeeInHostCurrency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'platformFeeInHostCurrency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'paymentProcessorFeeInHostCurrency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'netAmountInCollectiveCurrency' } },
                { kind: 'Field', name: { kind: 'Name', value: 'createdAt' } },
                {
                  kind: 'Field',
                  name: { kind: 'Name', value: 'host' },
                  selectionSet: {
                    kind: 'SelectionSet',
                    selections: [
                      { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'slug' } },
                    ],
                  },
                },
                {
                  kind: 'Field',
                  name: { kind: 'Name', value: 'createdByUser' },
                  selectionSet: {
                    kind: 'SelectionSet',
                    selections: [
                      { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'email' } },
                    ],
                  },
                },
                {
                  kind: 'Field',
                  name: { kind: 'Name', value: 'fromCollective' },
                  selectionSet: {
                    kind: 'SelectionSet',
                    selections: [
                      { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'slug' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'name' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'image' } },
                    ],
                  },
                },
                {
                  kind: 'Field',
                  name: { kind: 'Name', value: 'collective' },
                  selectionSet: {
                    kind: 'SelectionSet',
                    selections: [
                      { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'slug' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'name' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'image' } },
                    ],
                  },
                },
                {
                  kind: 'Field',
                  name: { kind: 'Name', value: 'paymentMethod' },
                  selectionSet: {
                    kind: 'SelectionSet',
                    selections: [
                      { kind: 'Field', name: { kind: 'Name', value: 'id' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'service' } },
                      { kind: 'Field', name: { kind: 'Name', value: 'name' } },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
} as unknown as DocumentNode<AllTransactionsQuery, AllTransactionsQueryVariables>;

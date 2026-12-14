import type { CodegenConfig } from '@graphql-codegen/cli';

const sharedConfig = {
  defaultScalarType: 'any',
  namingConvention: {
    enumValues: 'keep', // Otherwise we end up with duplicate enum value, e.g. in PaymentMethodType where we have "creditcard" (deprecated) and "CREDITCARD"
  },
};

const config: CodegenConfig = {
  generates: {
    // V2 documents use the `gql` identifier
    './src/graphql/types/v2/': {
      preset: 'client',
      presetConfig: {
        fragmentMasking: false,
      },
      schema: './src/graphql/schemaV2.graphql',
      documents: [
        'src/server/controllers/account-contributors.ts',
        'src/server/controllers/account-orders.ts',
        'src/server/controllers/account-transactions.ts',
        'src/server/controllers/hosted-collectives.ts',
        'src/server/lib/accounts.ts',
        'src/server/lib/members.ts',
      ],
      config: sharedConfig,
    },
  },
  pluckConfig: {
    globalGqlIdentifierName: 'gql',
  },
};

// config file
export default config;

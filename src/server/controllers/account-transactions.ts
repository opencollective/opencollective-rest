import type { RequestHandler } from 'express';
import gql from 'graphql-tag';
import { difference, get, head, intersection, isNil, pick, toUpper, trim } from 'lodash';
import moment from 'moment';

import type { AccountTransactionsQuery, HostTransactionsQuery } from '../../graphql/types/v2/graphql';
import { accountNameAndLegalName, amountAsString } from '../lib/formatting';
import { graphqlRequestWithRetry } from '../lib/graphql';
import { getPage, hasNextPage } from '../lib/pagination';
import {
  applyMapping,
  type FieldMapping,
  isUserSessionToken,
  parseToBooleanDefaultFalse,
  parseToBooleanDefaultTrue,
  rowsToCsv,
  setPrivateCacheHeadersIfAuthenticated,
  splitEnums,
  splitIds,
} from '../lib/utils';
import { logger } from '../logger';

type TransactionsResponse = AccountTransactionsQuery | HostTransactionsQuery;
type Transaction = NonNullable<NonNullable<TransactionsResponse['transactions']['nodes']>[number]>;

// Only some account types have a parent
const getParent = (account: Transaction['account']) => (account && 'parent' in account ? account.parent : null);

export const transactionsFragment = gql`
  fragment TransactionsFragment on TransactionCollection {
    __typename
    limit
    offset
    totalCount @include(if: $withCount)
    nodes {
      id
      legacyId
      publicId
      group
      type
      kind
      description(dynamic: true, full: $fullDescription)
      createdAt
      clearedAt
      amount {
        value
        currency
      }
      amountInHostCurrency {
        value
        currency
      }
      balanceInHostCurrency {
        value
        currency
      }
      paymentProcessorFee(fetchPaymentProcessorFee: $fetchPaymentProcessorFee) {
        value
        currency
      }
      platformFee {
        value
        currency
      }
      hostFee(fetchHostFee: $fetchHostFee) {
        value
        currency
      }
      netAmountInHostCurrency(
        fetchHostFee: $fetchHostFee
        fetchPaymentProcessorFee: $fetchPaymentProcessorFee
        fetchTax: $fetchTax
      ) {
        value
        currency
      }
      taxAmount(fetchTax: $fetchTax) {
        value
        currency
      }
      taxInfo {
        id
        type
        rate
        idNumber
      }
      account {
        id
        publicId
        slug
        name
        legalName
        type
        ... on Individual {
          email
        }
        ... on AccountWithParent {
          parent {
            id
            publicId
            slug
            name
            legalName
            type
            ... on Individual {
              email
            }
          }
        }
      }
      oppositeAccount {
        id
        publicId
        slug
        name
        legalName
        type
        ... on Individual {
          email
        }
        ... on AccountWithParent {
          parent {
            id
            publicId
            slug
            name
            legalName
            type
            ... on Individual {
              email
            }
          }
        }
      }
      host {
        id
        publicId
        slug
        name
        legalName
        type
      }
      order {
        id
        legacyId
        publicId
        status
        createdAt
        frequency
        memo
        processedAt
        customData
        fromAccount {
          id
          publicId
          name
          location {
            address
            country
          }
        }
        accountingCategory @include(if: $hasAccountingCategoryField) {
          id
          publicId
          code
          name
        }
        transactionImportRow @include(if: $hasTransactionImportRowField) {
          id
          publicId
          sourceId
          description
          date
          rawValue
          transactionsImport {
            id
            name
          }
          amount {
            value
            currency
          }
        }
        manualPaymentProvider {
          id
          publicId
          name
        }
      }
      balanceAccountingCategory @include(if: $hasBalanceAccountingCategoryField) {
        id
        publicId
        code
        name
      }
      paymentMethod {
        service
        type
      }
      expense {
        id
        legacyId
        publicId
        type
        tags
        createdAt
        reference
        transferReference
        payeeLocation {
          address
          country
        }
        amount: amountV2 {
          value
          currency
        }
        payoutMethod {
          publicId
          type
        }
        accountingCategory @include(if: $hasAccountingCategoryField) {
          id
          publicId
          code
          name
        }
        transactionImportRow @include(if: $hasTransactionImportRowField) {
          id
          publicId
          sourceId
          description
          date
          rawValue
          transactionsImport {
            id
            name
          }
          amount {
            value
            currency
          }
        }
        approvedBy {
          publicId
          slug
        }
        paidBy {
          publicId
          slug
        }
        createdByAccount {
          publicId
          slug
        }
      }
      isRefund
      isRefunded
      refundTransaction {
        id
        legacyId
        publicId
        refundKind
      }
      refundKind
      merchantId
    }
  }
`;

/* $fetchHostFee seems not used but it is in fragment */

const transactionsQuery = gql`
  query AccountTransactions(
    $withCount: Boolean = true
    $accountingCategory: [String]
    $clearedFrom: DateTime
    $clearedTo: DateTime
    $dateFrom: DateTime
    $dateTo: DateTime
    $excludeAccount: [AccountReferenceInput!]
    $expense: ExpenseReferenceInput
    $expenseType: [ExpenseType]
    $fetchHostFee: Boolean
    $fetchPaymentProcessorFee: Boolean
    $fetchTax: Boolean
    $fullDescription: Boolean
    $group: [String]
    $hasAccountingCategoryField: Boolean!
    $hasBalanceAccountingCategoryField: Boolean!
    $hasTransactionImportRowField: Boolean!
    $includeChildrenTransactions: Boolean
    $includeEditedReversedTransactions: Boolean
    $includeGiftCardTransactions: Boolean
    $includeIncognitoTransactions: Boolean
    $includeRegularTransactions: Boolean
    $isRefund: Boolean
    $kind: [TransactionKind]
    $limit: Int
    $maxAmount: Int
    $merchantId: [String]
    $minAmount: Int
    $offset: Int
    $order: OrderReferenceInput
    $manualPaymentProvider: [ManualPaymentProviderReferenceInput!]
    $paymentMethod: [PaymentMethodReferenceInput]
    $paymentMethodService: [PaymentMethodService]
    $paymentMethodType: [PaymentMethodType]
    $payoutMethod: PayoutMethodReferenceInput
    $searchTerm: String
    $slug: String
    $type: TransactionType
    $virtualCard: [VirtualCardReferenceInput]
  ) {
    transactions(
      account: { slug: $slug }
      accountingCategory: $accountingCategory
      clearedFrom: $clearedFrom
      clearedTo: $clearedTo
      dateFrom: $dateFrom
      dateTo: $dateTo
      excludeAccount: $excludeAccount
      expense: $expense
      expenseType: $expenseType
      group: $group
      includeChildrenTransactions: $includeChildrenTransactions
      includeDebts: true
      includeEditedReversedTransactions: $includeEditedReversedTransactions
      includeGiftCardTransactions: $includeGiftCardTransactions
      includeIncognitoTransactions: $includeIncognitoTransactions
      includeRegularTransactions: $includeRegularTransactions
      isRefund: $isRefund
      kind: $kind
      limit: $limit
      manualPaymentProvider: $manualPaymentProvider
      maxAmount: $maxAmount
      merchantId: $merchantId
      minAmount: $minAmount
      offset: $offset
      order: $order
      paymentMethod: $paymentMethod
      paymentMethodService: $paymentMethodService
      paymentMethodType: $paymentMethodType
      payoutMethod: $payoutMethod
      searchTerm: $searchTerm
      type: $type
      virtualCard: $virtualCard
    ) {
      ...TransactionsFragment
    }
  }
  ${transactionsFragment}
`;

const hostTransactionsQuery = gql`
  query HostTransactions(
    $withCount: Boolean = true
    $account: [AccountReferenceInput!]
    $accountingCategory: [String]
    $clearedFrom: DateTime
    $clearedTo: DateTime
    $dateFrom: DateTime
    $dateTo: DateTime
    $excludeAccount: [AccountReferenceInput!]
    $expense: ExpenseReferenceInput
    $expenseType: [ExpenseType]
    $fetchHostFee: Boolean
    $fetchPaymentProcessorFee: Boolean
    $fetchTax: Boolean
    $fullDescription: Boolean
    $group: [String]
    $hasAccountingCategoryField: Boolean!
    $hasBalanceAccountingCategoryField: Boolean!
    $hasTransactionImportRowField: Boolean!
    $includeChildrenTransactions: Boolean
    $includeEditedReversedTransactions: Boolean
    $includeHost: Boolean
    $isRefund: Boolean
    $hasDebt: Boolean
    $kind: [TransactionKind]
    $limit: Int
    $maxAmount: Int
    $merchantId: [String]
    $minAmount: Int
    $offset: Int
    $order: OrderReferenceInput
    $manualPaymentProvider: [ManualPaymentProviderReferenceInput!]
    $paymentMethod: [PaymentMethodReferenceInput]
    $paymentMethodService: [PaymentMethodService]
    $paymentMethodType: [PaymentMethodType]
    $payoutMethod: PayoutMethodReferenceInput
    $searchTerm: String
    $slug: String
    $type: TransactionType
    $virtualCard: [VirtualCardReferenceInput]
  ) {
    transactions(
      account: $account
      accountingCategory: $accountingCategory
      clearedFrom: $clearedFrom
      clearedTo: $clearedTo
      dateFrom: $dateFrom
      dateTo: $dateTo
      excludeAccount: $excludeAccount
      expense: $expense
      expenseType: $expenseType
      group: $group
      host: { slug: $slug }
      includeChildrenTransactions: $includeChildrenTransactions
      includeDebts: true
      includeEditedReversedTransactions: $includeEditedReversedTransactions
      includeHost: $includeHost
      isRefund: $isRefund
      hasDebt: $hasDebt
      kind: $kind
      limit: $limit
      manualPaymentProvider: $manualPaymentProvider
      maxAmount: $maxAmount
      merchantId: $merchantId
      minAmount: $minAmount
      offset: $offset
      order: $order
      paymentMethod: $paymentMethod
      paymentMethodService: $paymentMethodService
      paymentMethodType: $paymentMethodType
      payoutMethod: $payoutMethod
      searchTerm: $searchTerm
      type: $type
      virtualCard: $virtualCard
    ) {
      ...TransactionsFragment
    }
  }
  ${transactionsFragment}
`;

const getAccountingCategory = (transaction: Transaction) => {
  return get(transaction, 'expense.accountingCategory') || get(transaction, 'order.accountingCategory');
};

const columnNames: Record<string, string> = {
  datetime: 'Date & Time',
  effectiveDate: 'Effective Date & Time',
  legacyId: 'Transaction ID',
  publicId: 'Transaction Public ID',
  group: 'Group ID',
  description: 'Description',
  type: 'Credit/Debit',
  kind: 'Kind',
  netAmount: 'Amount Single Column',
  debitAndCreditAmounts: 'Amount Debit/Credit Columns',
  currency: 'Currency',
  displayAmount: 'Original Currency Amount',
  isReverse: 'Is Reverse',
  isReversed: 'Is Reversed',
  accountingCategoryCode: 'Accounting Category Code',
  accountingCategoryName: 'Accounting Category Name',
  balanceAccountingCategoryCode: 'Balance Accounting Category Code',
  balanceAccountingCategoryName: 'Balance Accounting Category Name',
  merchantId: 'Merchant ID',
  paymentMethodService: 'Payment Processor',
  paymentMethodType: 'Payment Method',
  accountSlug: 'Account Handle',
  accountName: 'Account Name',
  accountType: 'Account Type',
  accountEmail: 'Account Email',
  oppositeAccountSlug: 'Opposite Account Handle',
  oppositeAccountName: 'Opposite Account Name',
  oppositeAccountType: 'Opposite Account Type',
  oppositeAccountEmail: 'Opposite Account Email',
  parentAccountSlug: 'Parent Account Handle',
  parentAccountName: 'Parent Account Name',
  parentAccountType: 'Parent Account Type',
  parentAccountEmail: 'Parent Account Email',
  oppositeParentAccountSlug: 'Opposite Parent Account Handle',
  oppositeParentAccountName: 'Opposite Parent Account Name',
  oppositeParentAccountType: 'Opposite Parent Account Type',
  oppositeParentAccountEmail: 'Opposite Parent Account Email',
  orderLegacyId: 'Contribution ID',
  orderPublicId: 'Contribution Public ID',
  orderMemo: 'Contribution Memo',
  orderFrequency: 'Contribution Frequency',
  orderCustomData: 'Contribution Custom Data',
  orderContributorAddress: 'Contributor Address',
  orderContributorCountry: 'Contributor Country',
  expenseLegacyId: 'Expense ID',
  expensePublicId: 'Expense Public ID',
  expenseType: 'Expense Type',
  expenseTags: 'Expense Tags',
  taxType: 'Tax Type',
  taxRate: 'Tax Rate',
  taxIdNumber: 'Tax ID Number',
  date: 'Date',
  id: 'Transaction GraphQL ID',
  shortId: 'Short Transaction ID',
  shortGroup: 'Short Group ID',
  amount: 'Gross Amount',
  paymentProcessorFee: 'Payment Processor Fee',
  expenseId: 'Expense GraphQL ID',
  payoutMethodType: 'Expense Payout Method Type',
  platformFee: 'Platform Fee',
  hostFee: 'Host Fee',
  orderId: 'Contribution GraphQL ID',
  reverseId: 'Reverse ID',
  reverseLegacyId: 'Reverse Transaction ID',
  reversePublicId: 'Reverse Transaction Public ID',
  reverseKind: 'Reverse Kind',
  expenseTotalAmount: 'Expense Total Amount',
  expenseCurrency: 'Expense Currency',
  expenseSubmittedByHandle: 'Expense Submitted By Handle',
  expenseApprovedByHandle: 'Expense Approved By Handle',
  expensePaidByHandle: 'Expense Paid By Handle',
  expenseReference: 'Expense Reference Number',
  expenseTransferReference: 'Expense Transfer Reference',
  expensePayeeAddress: 'Payee Address',
  expensePayeeCountry: 'Payee Country',
  importSourceName: 'Import Source Name',
  importSourceId: 'Import Source ID',
  importSourceDescription: 'Import Source Description',
  importSourceAmount: 'Import Source Amount',
  importSourceDate: 'Import Source Date',
  importSourceData: 'Import Source Data',
  shortRefundId: 'Short Refund Transaction ID',
  refundLegacyId: 'Refund Transaction ID',
  refundPublicId: 'Refund Transaction Public ID',
  refundId: 'Refund ID',
  isRefund: 'Is Refund',
  isRefunded: 'Is Refunded',
  balance: 'Balance',
  hostSlug: 'Host Handle',
  hostName: 'Host Name',
  hostType: 'Host Type',
  orderProcessedDate: 'Contribution Processed Date',
  taxAmount: 'Tax Amount',
};

const csvMapping: FieldMapping<Transaction> = {
  accountingCategoryCode: (t) => getAccountingCategory(t)?.code || '',
  accountingCategoryName: (t) => getAccountingCategory(t)?.name || '',
  balanceAccountingCategoryCode: (t) => t.balanceAccountingCategory?.code || '',
  balanceAccountingCategoryName: (t) => t.balanceAccountingCategory?.name || '',
  date: (t) => moment.utc(t.createdAt).format('YYYY-MM-DD'),
  datetime: (t) => moment.utc(t.createdAt).format('YYYY-MM-DDTHH:mm:ss'),
  effectiveDate: (t) => (t.clearedAt ? moment.utc(t.clearedAt).format('YYYY-MM-DDTHH:mm:ss') : ''),
  id: 'id',
  legacyId: 'legacyId',
  publicId: 'publicId',
  shortId: (t) => t.id.substr(0, 8),
  shortGroup: (t) => t.group.substr(0, 8),
  group: 'group',
  description: 'description',
  type: 'type',
  kind: 'kind',
  isRefund: (t) => (t.isRefund ? 'REFUND' : ''),
  isRefunded: (t) => (t.isRefunded ? 'REFUNDED' : ''),
  refundId: (t) => get(t, 'refundTransaction.id', ''),
  shortRefundId: (t) => get(t, 'refundTransaction.id', '').substr(0, 8),
  refundLegacyId: (t) => get(t, 'refundTransaction.legacyId', ''),
  refundPublicId: (t) => get(t, 'refundTransaction.publicId', ''),
  refundKind: 'refundKind',
  isReverse: (t) => (t.isRefund ? 'REVERSE' : ''),
  isReversed: (t) => (t.isRefunded ? 'REVERSED' : ''),
  reverseId: (t) => get(t, 'refundTransaction.id', ''),
  reverseLegacyId: (t) => get(t, 'refundTransaction.legacyId', ''),
  reversePublicId: (t) => get(t, 'refundTransaction.publicId', ''),
  reverseKind: 'refundKind',
  displayAmount: (t) => amountAsString(t.amount),
  amount: (t) => get(t, 'amountInHostCurrency.value', 0),
  creditAmount: (t) => (t.type === 'CREDIT' ? get(t, 'amountInHostCurrency.value', 0) : ''),
  debitAmount: (t) => (t.type === 'DEBIT' ? get(t, 'amountInHostCurrency.value', 0) : ''),
  paymentProcessorFee: (t) => get(t, 'paymentProcessorFee.value', 0),
  platformFee: (t) => get(t, 'platformFee.value', 0),
  hostFee: (t) => get(t, 'hostFee.value', 0),
  netAmount: (t) => get(t, 'netAmountInHostCurrency.value', 0),
  balance: (t) => get(t, 'balanceInHostCurrency.value'),
  currency: (t) => get(t, 'amountInHostCurrency.currency'),
  accountSlug: (t) => get(t, 'account.slug'),
  accountName: (t) => accountNameAndLegalName(t.account),
  accountType: (t) => get(t, 'account.type'),
  accountEmail: (t) => get(t, 'account.email'),
  oppositeAccountSlug: (t) => get(t, 'oppositeAccount.slug'),
  oppositeAccountName: (t) => accountNameAndLegalName(t.oppositeAccount),
  oppositeAccountType: (t) => get(t, 'oppositeAccount.type'),
  oppositeAccountEmail: (t) => get(t, 'oppositeAccount.email'),
  parentAccountSlug: (t) => get(t, 'account.parent.slug'),
  parentAccountName: (t) => accountNameAndLegalName(getParent(t.account)),
  parentAccountType: (t) => get(t, 'account.parent.type'),
  parentAccountEmail: (t) => get(t, 'account.parent.email'),
  oppositeParentAccountSlug: (t) => get(t, 'oppositeAccount.parent.slug'),
  oppositeParentAccountName: (t) => accountNameAndLegalName(getParent(t.oppositeAccount)),
  oppositeParentAccountType: (t) => get(t, 'oppositeAccount.parent.type'),
  oppositeParentAccountEmail: (t) => get(t, 'oppositeAccount.parent.email'),
  hostSlug: (t) => get(t, 'host.slug'),
  hostName: (t) => accountNameAndLegalName(t.host),
  hostType: (t) => get(t, 'host.type'),
  orderId: (t) => get(t, 'order.id'),
  orderPublicId: (t) => get(t, 'order.publicId'),
  orderLegacyId: (t) => get(t, 'order.legacyId'),
  orderFrequency: (t) => get(t, 'order.frequency'),
  orderContributorAddress: (t) => get(t, 'order.fromAccount.location.address'),
  orderContributorCountry: (t) => get(t, 'order.fromAccount.location.country'),
  paymentMethodService: (t) => {
    const pmService = get(t, 'paymentMethod.service');
    if (pmService) {
      return pmService;
    }

    const manualProvider = get(t, 'order.manualPaymentProvider');
    return manualProvider ? 'opencollective' : undefined;
  },
  paymentMethodType: (t) => {
    const pmType = get(t, 'paymentMethod.type');
    if (pmType) {
      return pmType;
    }

    const manualProvider = get(t, 'order.manualPaymentProvider');
    return manualProvider ? `Manual: ${manualProvider.name} (#${manualProvider.publicId})` : undefined;
  },
  expenseId: (t) => get(t, 'expense.id'),
  expenseLegacyId: (t) => get(t, 'expense.legacyId'),
  expensePublicId: (t) => get(t, 'expense.publicId'),
  expenseType: (t) => get(t, 'expense.type'),
  expenseTags: (t) => get(t, 'expense.tags', []).join(', '),
  expensePayeeAddress: (t) => get(t, 'expense.payeeLocation.address'),
  expensePayeeCountry: (t) => get(t, 'expense.payeeLocation.country'),
  payoutMethodType: (t) => get(t, 'expense.payoutMethod.type'),
  merchantId: (t) => get(t, 'merchantId'),
  orderMemo: (t) => get(t, 'order.memo'),
  orderProcessedDate: (t) => (t.order?.processedAt ? moment.utc(t.order.processedAt).format('YYYY-MM-DD') : ''),
  orderCustomData: (t) => get(t, 'order.customData'),
  taxAmount: (t) => get(t, 'taxAmount.value', 0),
  taxType: (t) => get(t, 'taxInfo.type'),
  taxRate: (t) => get(t, 'taxInfo.rate'),
  taxIdNumber: (t) => get(t, 'taxInfo.idNumber'),
  expenseTotalAmount: (t) => get(t, 'expense.amount.value'),
  expenseCurrency: (t) => get(t, 'expense.amount.currency'),
  expenseSubmittedByHandle: (t) => get(t, 'expense.createdByAccount.slug'),
  expenseApprovedByHandle: (t) =>
    get(t, 'expense.approvedBy', [])
      ?.map((a) => a?.slug)
      .join(' '),
  expensePaidByHandle: (t) => get(t, 'expense.paidBy.slug'),
  expenseReference: (t) => get(t, 'expense.reference'),
  expenseTransferReference: (t) => get(t, 'expense.transferReference'),
  // Transactions import
  importSourceName: (t) => get(getTransactionImportRowFromTransaction(t), 'transactionsImport.name'),
  importSourceId: (t) => get(getTransactionImportRowFromTransaction(t), 'sourceId'),
  importSourceDescription: (t) => get(getTransactionImportRowFromTransaction(t), 'description'),
  importSourceAmount: (t) => get(getTransactionImportRowFromTransaction(t), 'amount.value'),
  importSourceDate: (t) => get(getTransactionImportRowFromTransaction(t), 'date'),
  importSourceData: (t) => get(getTransactionImportRowFromTransaction(t), 'rawValue'),
};

// Generated by `amountAsString`, a negative amount starts with `-` (`-$3.00 USD`)
const amountStringFields: ReadonlySet<string> = new Set(['displayAmount']);

const getTransactionImportRowFromTransaction = (transaction: Transaction) => {
  return get(transaction, 'expense.transactionImportRow') || get(transaction, 'order.transactionImportRow');
};

const allKinds = [
  'ADDED_FUNDS',
  'APPLICATION_FEE',
  'BALANCE_TRANSFER',
  'CONTRIBUTION',
  'EXPENSE',
  'HOST_FEE',
  'HOST_FEE_SHARE',
  'HOST_FEE_SHARE_DEBT',
  'PAYMENT_PROCESSOR_COVER',
  'PAYMENT_PROCESSOR_FEE',
  'PAYMENT_PROCESSOR_DISPUTE_FEE',
  'PLATFORM_FEE',
  'PLATFORM_TIP',
  'PLATFORM_TIP_DEBT',
  'PREPAID_PAYMENT_METHOD',
  'TAX',
];

const allFields = Object.keys(csvMapping);

const defaultFields = [
  'datetime',
  'shortId',
  'shortGroup',
  'description',
  'type',
  'kind',
  'isRefund',
  'isRefunded',
  'shortRefundId',
  'displayAmount',
  'amount',
  'paymentProcessorFee',
  'hostFee',
  'netAmount',
  'balance',
  'currency',
  'accountSlug',
  'accountName',
  'oppositeAccountSlug',
  'oppositeAccountName',
  // Payment Method (for orders)
  'paymentMethodService',
  'paymentMethodType',
  // Type and Payout Method (for expenses)
  'expenseType',
  'expenseTags',
  'payoutMethodType',
  // Extra fields
  'merchantId',
  'orderMemo',
  'orderProcessedDate',
  'refundKind',
];

// Shape probed on what is caught below: it is not guaranteed by the type of the thrown value
interface RequestError extends Error {
  networkError?: { result?: { errors?: unknown[] } };
}

type Params = {
  slug: string;
  reportType: 'hostTransactions' | 'transactions';
  type?: 'credit' | 'debit';
  kind?: string;
  format: 'json' | 'csv' | 'txt';
};

const accountTransactions: RequestHandler<Params> = async (req, res) => {
  if (!['HEAD', 'GET'].includes(req.method)) {
    res.status(405).send({ error: { message: 'Method not allowed' } });
    return;
  }

  const variables: any = pick({ ...req.params, ...req.query }, [
    'account',
    'accountingCategory',
    'dateFrom',
    'dateTo',
    'clearedFrom',
    'clearedTo',
    'excludeAccount',
    'expenseId',
    'expensePublicId',
    'expenseType',
    'group',
    'hasDebt',
    'includeChildrenTransactions',
    'includeEditedReversedTransactions',
    'includeGiftCardTransactions',
    'includeHost',
    'includeIncognitoTransactions',
    'includeRegularTransactions',
    'isRefund',
    'kind',
    'limit',
    'maxAmount',
    'merchantId',
    'minAmount',
    'offset',
    'orderId',
    'orderPublicId',
    'manualPaymentProvider',
    'paymentMethod',
    'paymentMethodService',
    'paymentMethodType',
    'payoutMethod',
    'searchTerm',
    'slug',
    'type',
    'useFieldNames',
    'virtualCard',
  ]);

  const useFieldNames =
    variables.useFieldNames === '1' || variables.useFieldNames === true || variables.useFieldNames === 'true';

  variables.limit =
    // If HEAD, we only want count, so we set limit to 0
    req.method === 'HEAD'
      ? 0
      : // Else, we use the limit provided by the user, or default to 1000
        variables.limit
        ? Number(variables.limit)
        : 1000;
  variables.offset = Number(variables.offset) || 0;

  if (variables.account) {
    variables.account = variables.account.split(',').map((slug: string) => ({ slug }));
  }
  if (variables.excludeAccount) {
    variables.excludeAccount = variables.excludeAccount.split(',').map((slug: string) => ({ slug }));
  }

  if (variables.dateFrom) {
    variables.dateFrom = moment.utc(variables.dateFrom).toISOString();
  }
  if (variables.dateTo) {
    // Detect short form (e.g: 2021-08-30)
    const shortDate = variables.dateTo.match(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    variables.dateTo = moment.utc(variables.dateTo);
    // Extend to end of the day, 1 sec before midnight
    if (shortDate) {
      variables.dateTo.set('hour', 23).set('minute', 59).set('second', 59);
    }
    variables.dateTo = variables.dateTo.toISOString();
  }
  if (variables.clearedFrom) {
    variables.clearedFrom = moment.utc(variables.clearedFrom).toISOString();
  }
  if (variables.clearedTo) {
    // Detect short form (e.g: 2021-08-30)
    const shortDate = variables.clearedTo.match(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    variables.clearedTo = moment.utc(variables.clearedTo);
    // Extend to end of the day, 1 sec before midnight
    if (shortDate) {
      variables.clearedTo.set('hour', 23).set('minute', 59).set('second', 59);
    }
    variables.clearedTo = variables.clearedTo.toISOString();
  }

  if (variables.minAmount) {
    variables.minAmount = Number(variables.minAmount);
  }
  if (variables.maxAmount) {
    variables.maxAmount = Number(variables.maxAmount);
  }

  if (variables.type) {
    variables.type = intersection(variables.type.split(',').map(toUpper), ['CREDIT', 'DEBIT']);

    // Not a list in GraphQL for now, take the first
    variables.type = head(variables.type);
  }

  if (variables.kind) {
    variables.kind = splitEnums(variables.kind);
  }
  if (variables.paymentMethodService) {
    variables.paymentMethodService = splitEnums(variables.paymentMethodService);
  }
  if (variables.paymentMethodType) {
    variables.paymentMethodType = splitEnums(variables.paymentMethodType);
  }
  if (variables.manualPaymentProvider && typeof variables.manualPaymentProvider === 'string') {
    variables.manualPaymentProvider = splitIds(variables.manualPaymentProvider).map((id) => ({ id }));
  }
  if (variables.paymentMethod && typeof variables.paymentMethod === 'string') {
    variables.paymentMethod = splitIds(variables.paymentMethod).map((id) => ({ id }));
  }
  if (variables.payoutMethod && typeof variables.payoutMethod === 'string') {
    variables.payoutMethod = { id: variables.payoutMethod };
  }
  if (variables.virtualCard && typeof variables.virtualCard === 'string') {
    variables.virtualCard = splitIds(variables.virtualCard).map((id) => ({ id }));
  }

  if (variables.group) {
    variables.group = splitIds(variables.group);
  }
  if (variables.merchantId) {
    variables.merchantId = splitIds(variables.merchantId);
  }
  if (variables.accountingCategory) {
    variables.accountingCategory = splitIds(variables.accountingCategory);
  }

  if (variables.includeIncognitoTransactions) {
    variables.includeIncognitoTransactions = parseToBooleanDefaultFalse(variables.includeIncognitoTransactions);
  }

  if (variables.includeChildrenTransactions) {
    variables.includeChildrenTransactions = parseToBooleanDefaultFalse(variables.includeChildrenTransactions);
  }

  if (variables.includeGiftCardTransactions) {
    variables.includeGiftCardTransactions = parseToBooleanDefaultFalse(variables.includeGiftCardTransactions);
  }

  if (variables.includeRegularTransactions) {
    variables.includeRegularTransactions = parseToBooleanDefaultTrue(variables.includeRegularTransactions);
  }

  if (variables.includeHost) {
    variables.includeHost = parseToBooleanDefaultTrue(variables.includeHost);
  }

  variables.fetchHostFee = parseToBooleanDefaultFalse(req.query.flattenHostFee as string);
  if (variables.fetchHostFee) {
    variables.kind = difference(variables.kind || allKinds, ['HOST_FEE']);
  }

  variables.fetchPaymentProcessorFee = parseToBooleanDefaultFalse(req.query.flattenPaymentProcessorFee as string);
  if (variables.fetchPaymentProcessorFee) {
    variables.kind = difference(variables.kind || allKinds, ['PAYMENT_PROCESSOR_FEE']);
  }

  variables.fetchTax = parseToBooleanDefaultFalse(req.query.flattenTax as string);
  if (variables.fetchTax) {
    variables.kind = difference(variables.kind || allKinds, ['TAX']);
  }

  if (variables.expenseType) {
    variables.expenseType = splitEnums(variables.expenseType);
  }

  if (variables.orderId) {
    variables.order = { legacyId: parseInt(variables.orderId) };
  } else if (variables.orderPublicId) {
    variables.order = { publicId: variables.orderPublicId };
  }

  if (variables.expenseId) {
    variables.expense = { legacyId: parseInt(variables.expenseId) };
  } else if (variables.expensePublicId) {
    variables.expense = { publicId: variables.expensePublicId };
  }

  // isRefund can be false but default should be undefined
  if (!isNil(variables.isRefund)) {
    variables.isRefund = parseToBooleanDefaultFalse(variables.isRefund);
  }

  // hasDebt can be false but default should be undefined
  if (!isNil(variables.hasDebt)) {
    variables.hasDebt = parseToBooleanDefaultFalse(variables.hasDebt);
  }

  // includeEditedReversedTransactions can be false but default should be undefined (API defaults to true)
  if (!isNil(variables.includeEditedReversedTransactions)) {
    variables.includeEditedReversedTransactions = parseToBooleanDefaultTrue(
      variables.includeEditedReversedTransactions,
    );
  }

  if (req.query.fullDescription) {
    variables.fullDescription = parseToBooleanDefaultFalse(req.query.fullDescription as string);
  } else {
    variables.fullDescription = req.params.reportType === 'hostTransactions' ? true : false;
  }

  // Only the known fields: the CSV parser reads a dotted field (`orderCustomData.note`) as a path into the row
  let fields = (get(req.query, 'fields', '') as string)
    .split(',')
    .map(trim)
    .filter((v) => allFields.includes(v));

  if (fields.length === 0) {
    const remove = (get(req.query, 'remove', '') as string)
      .split(',')
      .map(trim)
      .filter((v) => !!v);

    const add = (get(req.query, 'add', '') as string)
      .split(',')
      .map(trim)
      .filter((v) => !!v);

    const baseAllFields =
      req.params.reportType === 'hostTransactions' ? allFields.filter((field) => field !== 'balance') : allFields;

    let baseDefaultFields = defaultFields;
    if (!variables.fetchHostFee) {
      baseDefaultFields = baseDefaultFields.filter((field) => field !== 'hostFee');
    }
    if (!variables.fetchPaymentProcessorFee) {
      baseDefaultFields = baseDefaultFields.filter((field) => field !== 'paymentProcessorFee');
    }
    if (!variables.fetchTax) {
      // No need to remove taxAmount because it's not in the default fields
      // baseDefaultFields = baseDefaultFields.filter((field) => field !== 'taxAmount');
    }
    // Remove netAmount if not needed
    // For later
    // if (!variables.fetchPaymentProcessorFee && !variables.fetchTax) {
    //   baseDefaultFields = baseDefaultFields.filter((field) => field !== 'netAmount');
    // }
    fields = difference(intersection(baseAllFields, [...baseDefaultFields, ...add]), remove);
  }

  const fetchAll = variables.offset ? false : parseToBooleanDefaultFalse(req.query.fetchAll as string);

  // Add fields info to the query, to prevent fetching what's not needed
  variables.hasAccountingCategoryField = fields.some((field) => field.startsWith('accountingCategory'));
  variables.hasBalanceAccountingCategoryField = fields.some((field) => field.startsWith('balanceAccountingCategory'));
  variables.hasTransactionImportRowField = fields.some((field) => field.startsWith('importSource'));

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

    // Only retry full exports made by a logged-in user (dashboard download or the API export worker): an
    // anonymous or API client retrying timeouts multiplies the load on the API, it can retry on its own.
    const retryOptions = { maxAttempts: fetchAll && isUserSessionToken(authorization) ? 3 : 1 };

    const query = req.params.reportType === 'hostTransactions' ? hostTransactionsQuery : transactionsQuery;

    let result = await graphqlRequestWithRetry<TransactionsResponse>(
      query,
      variables,
      { version: 'v2', headers },
      retryOptions,
    );

    switch (req.params.format) {
      case 'txt':
      case 'csv': {
        if (req.params.format === 'csv') {
          res.append('Content-Type', `text/csv;charset=utf-8`);
        } else {
          res.append('Content-Type', `text/plain;charset=utf-8`);
        }
        let filename =
          req.params.reportType === 'hostTransactions'
            ? `${variables.slug}-host-transactions`
            : `${variables.slug}-transactions`;
        if (variables.dateFrom) {
          const until = variables.dateTo || moment.utc().toISOString();
          filename += `-${variables.dateFrom.slice(0, 10)}-${until.slice(0, 10)}`;
        }
        filename += `.${req.params.format}`;
        res.append('Content-Disposition', `attachment; filename="${filename}"`);
        res.append('Access-Control-Expose-Headers', 'X-Exported-Rows');
        let page = getPage<Transaction>(result.transactions);
        res.append('X-Exported-Rows', String(page.totalCount));
        if (req.method === 'HEAD') {
          res.status(200).end();
          return;
        }

        const exportFields = useFieldNames
          ? fields.map((field) => ({ label: columnNames[field] || field, value: field }))
          : fields;

        if (page.totalCount === 0) {
          res.write(rowsToCsv([], { fields: exportFields }));
          res.write(`\n`);
          res.end();
          return;
        }

        const mapping = pick(csvMapping, fields);

        const mappedTransactions = page.nodes.map((t) => applyMapping(mapping, t));
        res.write(rowsToCsv(mappedTransactions, { fields: exportFields }, amountStringFields));
        res.write(`\n`);

        if (page.totalCount > page.limit) {
          if (fetchAll && page.limit > 0) {
            let totalCount = page.totalCount;
            do {
              variables.offset += page.limit;
              // Count again only on the page expected to be the last one: if transactions were added since the
              // first page, offsets have shifted and the export needs more pages to reach the oldest rows
              variables.withCount = variables.offset + page.limit >= totalCount;

              result = await graphqlRequestWithRetry<TransactionsResponse>(
                query,
                variables,
                { version: 'v2', headers },
                retryOptions,
              );
              if (variables.withCount) {
                totalCount = Math.max(totalCount, result.transactions.totalCount ?? 0);
              }
              page = { ...getPage<Transaction>(result.transactions), totalCount };
              if (page.nodes.length === 0) {
                break;
              }

              const mappedTransactions = page.nodes.map((t) => applyMapping(mapping, t));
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
        res.send(result.transactions);
        break;
    }
  } catch (e) {
    // Everything thrown by the GraphQL client is an Error
    const err = e as RequestError;
    if (err.message.match(/No account found/)) {
      res.status(404).send('Not account found.');
    } else {
      logger.error(`Error while fetching collective transactions: ${err.message}`);
      if (err.networkError?.result?.errors?.length) {
        logger.debug(JSON.stringify(err.networkError.result.errors, null, 2));
      }

      if (res.headersSent) {
        res.end(`\nError while fetching account transactions.`);
      } else {
        res.status(400).send(`Error while fetching account transactions.`);
      }
    }
  }
};

export default accountTransactions;

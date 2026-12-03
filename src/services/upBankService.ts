import crypto from 'crypto';
import { UpBankWebhook, UpBankTransaction, TransactionRequest } from '../types';
import { config } from '../utils/config';
import { logger } from '../utils/logger';
import { normalizeTransactionDate } from '../utils/validation';

export class UpBankWebhookError extends Error {
  public statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class UpBankService {
  private static instance: UpBankService;

  private constructor() {}

  public static getInstance(): UpBankService {
    if (!UpBankService.instance) {
      UpBankService.instance = new UpBankService();
    }
    return UpBankService.instance;
  }

  public async processWebhook(webhook: UpBankWebhook): Promise<TransactionRequest | null> {
    try {
      const eventType = webhook.data.attributes.eventType;
      const transactionId = webhook.data.relationships.transaction?.data?.id;
      logger.info('Processing UpBank webhook', { eventType, ...(transactionId && { transactionId }) });

      // Only process transaction events
      if (eventType !== 'TRANSACTION_CREATED') {
        logger.info('Ignoring non-transaction webhook event');
        return null;
      }

      if (!transactionId) {
        throw new UpBankWebhookError('No transaction ID found in webhook', 400);
      }

      // Get transaction details from UpBank API
      const transaction = await this.getTransaction(transactionId);

      // UpBank sends webhooks for every account the token can see (personal, joint, savers),
      // so only import transactions from the accounts we were told to.
      const upBankAccountId = transaction.data.relationships.account?.data?.id;
      const allowedAccountIds = config.upBankAccountIds;
      if (allowedAccountIds && (!upBankAccountId || !allowedAccountIds.includes(upBankAccountId))) {
        logger.info('Ignoring transaction from UpBank account not in UPBANK_ACCOUNT_IDS', {
          transactionId,
          upBankAccountId,
        });
        return null;
      }

      return this.convertUpBankToActualTransaction(transaction);
    } catch (error) {
      logger.error('Error processing UpBank webhook:', error);
      throw error;
    }
  }

  /**
   * Verify the UpBank token by calling the API ping endpoint.
   * See https://developer.up.com.au/#get_util_ping
   */
  public async verifyToken(): Promise<boolean> {
    if (!config.upBankToken) {
      logger.warn('UpBank token not configured, skipping token verification');
      return false;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch('https://api.up.com.au/api/v1/util/ping', {
        headers: {
          'Authorization': `Bearer ${config.upBankToken}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });
      if (response.ok) {
        const data = await response.json() as { meta?: { id?: string; statusEmoji?: string } };
        logger.info('UpBank token verified successfully', { customerId: data.meta?.id });
        return true;
      }
      logger.error('UpBank token verification failed', { status: response.status, statusText: response.statusText });
      return false;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        logger.error('UpBank token verification request timed out');
        return false;
      }
      const cause = error instanceof Error && 'cause' in error ? (error as Error & { cause?: unknown }).cause : undefined;
      logger.error('UpBank token verification failed (request error)', { error, cause: cause != null ? String(cause) : undefined });
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async getTransaction(transactionId: string): Promise<UpBankTransaction> {
    if (!config.upBankToken) {
      throw new UpBankWebhookError('UpBank token not configured', 500);
    }

    const url = `https://api.up.com.au/api/v1/transactions/${transactionId}`;

    const controller = new AbortController();
    const timeoutMs = 10000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${config.upBankToken}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        logger.error(`UpBank API error: ${response.status} ${response.statusText}`);
        throw new UpBankWebhookError('UpBank API request failed', 502);
      }

      const transaction = await response.json() as UpBankTransaction;
      return transaction;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        logger.error('UpBank API request timed out');
        throw new UpBankWebhookError('UpBank API request timed out', 504);
      }

      const cause = error instanceof Error && 'cause' in error ? (error as Error & { cause?: unknown }).cause : undefined;
      logger.error('Error fetching transaction from UpBank:', { error, cause: cause != null ? String(cause) : undefined });
      if (error instanceof UpBankWebhookError) {
        throw error;
      }
      throw new UpBankWebhookError('UpBank API request failed', 502);
    } finally {
      clearTimeout(timeout);
    }
  }

  private convertUpBankToActualTransaction(upBankTransaction: UpBankTransaction): TransactionRequest {
    const { attributes } = upBankTransaction.data;
    
    // Use base units (already integer minor units) for Actual Budget import format
    const amount = attributes.amount.valueInBaseUnits;
    
    // Use description as payee, fallback to rawText or 'Unknown'
    const payee = attributes.description || attributes.rawText || 'Unknown';
    
    // Use message as notes if available
    const notes = attributes.message || '';
    
    // Use UpBank transaction ID as imported_id to prevent duplicates
    const imported_id = upBankTransaction.data.id;
    
    // Use creation date (normalized to YYYY-MM-DD) as transaction date
    const transaction_date = normalizeTransactionDate(attributes.createdAt);

    const account_id = this.resolveAccountId(upBankTransaction);

    return {
      account_id,
      transaction_date,
      amount,
      payee,
      notes,
      imported_id,
    };
  }

  private resolveAccountId(upBankTransaction: UpBankTransaction): string {
    const upBankAccountId = upBankTransaction.data.relationships.account?.data?.id;
    const accountMap = config.upBankAccountMap;

    if (accountMap && upBankAccountId && accountMap[upBankAccountId]) {
      return accountMap[upBankAccountId];
    }

    if (config.defaultAccountId) {
      return config.defaultAccountId;
    }

    if (accountMap && upBankAccountId) {
      throw new UpBankWebhookError(`No account mapping found for UpBank account ${upBankAccountId}`, 500);
    }

    throw new UpBankWebhookError('Default account ID not configured for UpBank integration', 500);
  }

  public validateWebhookSignature(payload: string, signatureHeader?: string): boolean {
    if (!signatureHeader) {
      logger.warn('Missing UpBank webhook signature');
      return false;
    }
    if (!config.upBankWebhookSecret) {
      logger.error('UpBank webhook secret not configured');
      return false;
    }

    const signature = signatureHeader.startsWith('sha256=')
      ? signatureHeader.slice('sha256='.length)
      : signatureHeader;

    const computed = crypto
      .createHmac('sha256', config.upBankWebhookSecret)
      .update(payload, 'utf8')
      .digest('hex');

    try {
      return crypto.timingSafeEqual(
        Buffer.from(computed, 'hex'),
        Buffer.from(signature, 'hex')
      );
    } catch {
      logger.warn('Invalid UpBank webhook signature format');
      return false;
    }
  }
}

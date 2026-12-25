import type { Connection, PublicKey, Transaction } from '@solana/web3.js';
import {
  batchFeeLamports,
  buildBatchTransaction,
  fetchTokenAccounts,
  planBatches,
} from './solana';
import {
  errorDetail,
  friendlyError,
  isUserRejection,
  sanitizeErrorText,
} from './errors';
import { formatSol } from './format';
import type {
  ExecutionOutcome,
  ExecutionProgress,
  ExecutionSignature,
  TokenAccountRow,
} from './types';

export type SignTransactionFn = (transaction: Transaction) => Promise<Transaction>;

export interface ExecuteBurnCloseParams {
  rows: TokenAccountRow[];
  owner: PublicKey;
  connection: Connection;
  signTransaction: SignTransactionFn;
  priorityFeeMicroLamports: number;
  onProgress?: (progress: ExecutionProgress) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function emitProgress(
  onProgress: ExecuteBurnCloseParams['onProgress'],
  progress: ExecutionProgress,
): void {
  try {
    onProgress?.(progress);
  } catch {
    // A UI progress callback must never break a signed transaction flow.
  }
}

function baseProgress(rows: TokenAccountRow[]): ExecutionProgress {
  return {
    stage: 'verifying',
    batchIndex: 0,
    totalBatches: 0,
    completedBatches: 0,
    totalAccounts: rows.length,
    completedAccounts: 0,
    currentBatchCount: 0,
    signatures: [],
  };
}

function stopOutcome(
  rows: TokenAccountRow[],
  onProgress: ExecuteBurnCloseParams['onProgress'],
  status: ExecutionOutcome['status'],
  message: string,
  options: {
    completedIds?: string[];
    signatures?: ExecutionSignature[];
    detail?: string;
    pendingSignature?: string;
    progress?: ExecutionProgress;
  } = {},
): ExecutionOutcome {
  const progress = options.progress ?? baseProgress(rows);
  emitProgress(onProgress, {
    ...progress,
    stage: 'stopped',
    error: message,
    currentSignature: options.pendingSignature ?? progress.currentSignature,
  });
  return {
    status,
    completedIds: options.completedIds ?? [],
    signatures: options.signatures ?? [],
    totalAccountCount: rows.length,
    error: message,
    detail: options.detail,
    pendingSignature: options.pendingSignature,
  };
}

function stateChangedReason(
  snapshot: TokenAccountRow,
  fresh: TokenAccountRow,
): string | null {
  if (snapshot.mint !== fresh.mint) return `${snapshot.pubkey}：Mint 已变化`;
  if (!fresh.canClose) return `${snapshot.pubkey}：账户已无法关闭`;
  if (snapshot.amountRaw !== fresh.amountRaw) return `${snapshot.pubkey}：余额已变化`;
  if (snapshot.rentLamports !== fresh.rentLamports) return `${snapshot.pubkey}：租金已变化`;
  if (snapshot.totalLamports !== fresh.totalLamports) return `${snapshot.pubkey}：账户余额已变化`;
  if (snapshot.needsBurn !== fresh.needsBurn) return `${snapshot.pubkey}：处理方式已变化`;
  return null;
}

export async function confirmSignature(
  connection: Connection,
  signature: string,
  lastValidBlockHeight: number,
): Promise<void> {
  const startedAt = Date.now();
  let consecutiveErrors = 0;

  for (let poll = 0; ; poll += 1) {
    if (Date.now() - startedAt > 120_000) {
      throw new Error('交易确认超时。交易可能仍会继续上链，请先查看区块浏览器。');
    }

    let statusValue:
      | {
          err: unknown;
          confirmationStatus?: string | null;
        }
      | null
      | undefined;

    try {
      const status = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      statusValue = status.value[0] as typeof statusValue;
      consecutiveErrors = 0;
    } catch (error) {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 6) {
        throw new Error(
          `无法查询交易状态：${friendlyError(error, 'RPC 请求失败。')}`,
          { cause: error },
        );
      }
      await sleep(1_200);
      continue;
    }

    if (statusValue?.err) {
      throw new Error(`交易执行失败：${JSON.stringify(statusValue.err)}`);
    }
    if (
      statusValue?.confirmationStatus === 'confirmed' ||
      statusValue?.confirmationStatus === 'finalized'
    ) {
      return;
    }

    if (poll > 0 && poll % 5 === 0) {
      let blockHeight: number;
      try {
        blockHeight = await connection.getBlockHeight('confirmed');
      } catch {
        await sleep(1_200);
        continue;
      }

      if (blockHeight > lastValidBlockHeight) {
        const finalStatus = await connection.getSignatureStatuses([signature], {
          searchTransactionHistory: true,
        });
        const finalValue = finalStatus.value[0];
        if (finalValue?.err) {
          throw new Error(`交易执行失败：${JSON.stringify(finalValue.err)}`);
        }
        if (
          finalValue?.confirmationStatus === 'confirmed' ||
          finalValue?.confirmationStatus === 'finalized'
        ) {
          return;
        }
        throw new Error('交易已过期（区块哈希失效），未能确认。');
      }
    }

    await sleep(1_200);
  }
}

export async function executeBurnClose(
  params: ExecuteBurnCloseParams,
): Promise<ExecutionOutcome> {
  const {
    rows,
    owner,
    connection,
    signTransaction,
    priorityFeeMicroLamports,
    onProgress,
  } = params;

  if (rows.length === 0) {
    return {
      status: 'error',
      completedIds: [],
      signatures: [],
      totalAccountCount: 0,
      error: '没有选择任何账户。',
    };
  }

  let progress = baseProgress(rows);
  emitProgress(onProgress, progress);

  let freshAccounts: TokenAccountRow[];
  let freshSolBalance: number;
  try {
    const fresh = await fetchTokenAccounts(connection, owner.toBase58());
    freshAccounts = fresh.accounts;
    freshSolBalance = fresh.solBalance;
  } catch (error) {
    return stopOutcome(
      rows,
      onProgress,
      'error',
      `无法核对最新链上状态：${friendlyError(error, 'RPC 请求失败。')}`,
      { detail: errorDetail(error), progress },
    );
  }

  const freshMap = new Map(freshAccounts.map((account) => [account.id, account]));
  const freshRows: TokenAccountRow[] = [];
  const changes: string[] = [];

  for (const snapshot of rows) {
    const fresh = freshMap.get(snapshot.id);
    if (!fresh) {
      changes.push(`${snapshot.pubkey}：账户已不存在`);
      continue;
    }
    const reason = stateChangedReason(snapshot, fresh);
    if (reason) {
      changes.push(reason);
      continue;
    }
    freshRows.push(fresh);
  }

  if (changes.length > 0) {
    return stopOutcome(
      rows,
      onProgress,
      'stale',
      '账户状态已发生变化，本次没有发起任何交易。列表已刷新，请重新选择并确认。',
      { detail: changes.slice(0, 20).join('\n'), progress },
    );
  }

  let plans;
  try {
    plans = planBatches(freshRows, owner, priorityFeeMicroLamports);
  } catch (error) {
    return stopOutcome(
      rows,
      onProgress,
      'error',
      friendlyError(error, '无法规划交易。'),
      { detail: errorDetail(error), progress },
    );
  }

  const firstBatchFee = plans[0]
    ? batchFeeLamports(plans[0], priorityFeeMicroLamports)
    : 0;
  if (freshSolBalance < firstBatchFee) {
    return stopOutcome(
      rows,
      onProgress,
      'error',
      `SOL 余额不足以支付首批交易费用（至少需要 ${formatSol(firstBatchFee, {
        maxDecimals: 9,
      })} SOL），请先向钱包充入少量 SOL。`,
      { progress },
    );
  }

  progress = {
    ...progress,
    totalBatches: plans.length,
  };

  const signatures: ExecutionSignature[] = [];
  const completedIds: string[] = [];
  let completedAccounts = 0;

  for (let batchIndex = 0; batchIndex < plans.length; batchIndex += 1) {
    const plan = plans[batchIndex];
    let pendingSignature: string | undefined;

    const batchProgress: ExecutionProgress = {
      stage: 'signing',
      batchIndex,
      totalBatches: plans.length,
      completedBatches: batchIndex,
      totalAccounts: rows.length,
      completedAccounts,
      currentBatchCount: plan.rows.length,
      signatures: [...signatures],
    };

    try {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
      const transaction = buildBatchTransaction(
        plan,
        owner,
        blockhash,
        priorityFeeMicroLamports,
      );

      emitProgress(onProgress, batchProgress);
      const signed = await signTransaction(transaction);

      emitProgress(onProgress, { ...batchProgress, stage: 'sending' });
      const signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: 'confirmed',
        maxRetries: 3,
      });
      pendingSignature = signature;

      emitProgress(onProgress, {
        ...batchProgress,
        stage: 'confirming',
        currentSignature: signature,
      });
      await confirmSignature(connection, signature, lastValidBlockHeight);

      const signatureInfo: ExecutionSignature = {
        signature,
        accountIds: plan.rows.map((row) => row.id),
        accountCount: plan.rows.length,
        burnedCount: plan.rows.filter((row) => row.needsBurn).length,
        grossLamports: plan.rows.reduce((total, row) => total + row.totalLamports, 0),
        plannedFeeLamports: batchFeeLamports(plan, priorityFeeMicroLamports),
      };
      signatures.push(signatureInfo);
      completedIds.push(...signatureInfo.accountIds);
      completedAccounts += signatureInfo.accountCount;

      emitProgress(onProgress, {
        stage: 'confirmed',
        batchIndex,
        totalBatches: plans.length,
        completedBatches: batchIndex + 1,
        totalAccounts: rows.length,
        completedAccounts,
        currentBatchCount: plan.rows.length,
        currentSignature: signature,
        signatures: [...signatures],
      });
    } catch (error) {
      const rejected = isUserRejection(error);
      const status: ExecutionOutcome['status'] = rejected ? 'cancelled' : 'error';
      const message = rejected
        ? '已取消钱包签名，本次操作已停止。已确认的交易不会回滚。'
        : friendlyError(error, '交易未能完成。');

      return stopOutcome(rows, onProgress, status, message, {
        completedIds,
        signatures,
        detail: errorDetail(error),
        pendingSignature,
        progress: {
          ...batchProgress,
          stage: 'stopped',
          completedBatches: batchIndex,
          completedAccounts,
          currentSignature: pendingSignature,
        },
      });
    }
  }

  const doneProgress: ExecutionProgress = {
    stage: 'done',
    batchIndex: Math.max(0, plans.length - 1),
    totalBatches: plans.length,
    completedBatches: plans.length,
    totalAccounts: rows.length,
    completedAccounts: rows.length,
    currentBatchCount: plans[plans.length - 1]?.rows.length ?? 0,
    signatures: [...signatures],
  };
  emitProgress(onProgress, doneProgress);

  return {
    status: 'success',
    completedIds,
    signatures,
    totalAccountCount: rows.length,
  };
}

export function sanitizeOutcomeDetail(detail: string | undefined): string | undefined {
  if (!detail) return undefined;
  const sanitized = sanitizeErrorText(detail);
  return sanitized || undefined;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useConnection } from '@solana/wallet-adapter-react';
import type { PublicKey } from '@solana/web3.js';
import { errorDetail, friendlyError } from '../lib/errors';
import {
  enrichTokenMetadata,
  hasCachedMetadata,
  mergeMetadata,
} from '../lib/metadata';
import { fetchTokenAccounts } from '../lib/solana';
import type { Cluster, TokenScanState } from '../lib/types';

const INITIAL_STATE: TokenScanState = {
  status: 'idle',
  accounts: [],
  solBalance: null,
  scannedAt: null,
  slot: null,
  error: null,
  detail: null,
  metadataPending: false,
};

export interface UseTokenScanResult extends TokenScanState {
  refresh: () => Promise<void>;
}

export function useTokenScan(
  publicKey: PublicKey | null,
  cluster: Cluster | null,
): UseTokenScanResult {
  const { connection } = useConnection();
  const ownerAddress = publicKey?.toBase58() ?? null;
  const [state, setState] = useState<TokenScanState>(INITIAL_STATE);
  const requestIdRef = useRef(0);
  const metadataControllerRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    metadataControllerRef.current?.abort();
    metadataControllerRef.current = null;

    if (!ownerAddress || !cluster) {
      setState(INITIAL_STATE);
      return;
    }

    setState({ ...INITIAL_STATE, status: 'scanning' });

    let result;
    try {
      result = await fetchTokenAccounts(connection, ownerAddress);
    } catch (error) {
      if (requestIdRef.current !== requestId) return;
      setState({
        ...INITIAL_STATE,
        status: 'error',
        error: friendlyError(error, '扫描代币子账户失败，请稍后重试。'),
        detail: errorDetail(error),
      });
      return;
    }

    if (requestIdRef.current !== requestId) return;

    const metadataPending =
      cluster === 'mainnet-beta' && result.accounts.some((account) => !hasCachedMetadata(account.mint));

    setState({
      status: 'success',
      accounts: result.accounts,
      solBalance: result.solBalance,
      scannedAt: Date.now(),
      slot: result.slot,
      error: null,
      detail: null,
      metadataPending,
    });

    if (!metadataPending) return;

    const controller = new AbortController();
    metadataControllerRef.current = controller;
    const mints = Array.from(new Set(result.accounts.map((account) => account.mint)));

    void enrichTokenMetadata(mints, controller.signal, (mint, metadata) => {
      if (requestIdRef.current !== requestId || controller.signal.aborted) return;
      setState((previous) => {
        if (previous.status !== 'success') return previous;
        let changed = false;
        const accounts = previous.accounts.map((account) => {
          if (account.mint !== mint) return account;
          const next = mergeMetadata(account.metadata, metadata);
          if (
            next.symbol === account.metadata.symbol &&
            next.name === account.metadata.name &&
            next.icon === account.metadata.icon &&
            next.usdPrice === account.metadata.usdPrice
          ) {
            return account;
          }
          changed = true;
          return { ...account, metadata: next };
        });
        return changed ? { ...previous, accounts } : previous;
      });
    })
      .catch(() => undefined)
      .finally(() => {
        if (requestIdRef.current === requestId) {
          setState((previous) =>
            previous.status === 'success' ? { ...previous, metadataPending: false } : previous,
          );
        }
      });
  }, [cluster, connection, ownerAddress]);

  useEffect(() => {
    void refresh();
    return () => {
      requestIdRef.current += 1;
      metadataControllerRef.current?.abort();
    };
  }, [refresh]);

  return { ...state, refresh };
}

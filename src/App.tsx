import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from '@solana/wallet-adapter-react';
import { BackpackWalletAdapter } from '@solana/wallet-adapter-backpack';
import { GlowWalletAdapter } from '@solana/wallet-adapter-glow';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { useStandardWalletAdapters } from '@solana/wallet-standard-wallet-adapter-react';
import { friendlyError } from './lib/errors';
import { formatSol, tokenUsdValue } from './lib/format';
import { loadSettings, saveSettings } from './lib/rpc';
import { batchFeeLamports, planBatches } from './lib/solana';
import { emitToast } from './lib/toast';
import type {
  AccountFilter,
  AccountSort,
  ExecutionOutcome,
  FilterCounts,
  ScanStatus,
  Settings,
  TokenAccountRow,
} from './lib/types';
import { useCluster } from './hooks/useCluster';
import { useTokenScan } from './hooks/useTokenScan';
import { AccountsPanel } from './components/AccountsPanel';
import { ActionBar } from './components/ActionBar';
import { FlowModal } from './components/FlowModal';
import { Footer, HowItWorks } from './components/HowItWorks';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { SettingsModal } from './components/SettingsModal';
import { StatsGrid } from './components/StatsGrid';
import { Toaster } from './components/Toaster';
import { WalletModal } from './components/WalletModal';
import { WrapPanel } from './components/WrapPanel';

// web3.js adds a custom "solana-client" header, which turns every RPC call into
// a CORS preflight. Many public gateways do not allow that header, so strip it
// and let the browser send a simple JSON POST request.
const rpcFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  headers.delete('solana-client');
  return fetch(input, { ...init, headers });
};

const CONNECTION_CONFIG = { commitment: 'confirmed' as const, fetch: rpcFetch };

function handleWalletError(error: Error): void {
  emitToast(friendlyError(error, '钱包连接失败，请重试。'), 'error');
}

function WalletProviders({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (settings: Settings) => void;
}) {
  const baseWallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
      new BackpackWalletAdapter(),
      new GlowWalletAdapter(),
    ],
    [],
  );
  const wallets = useStandardWalletAdapters(baseWallets);

  return (
    <WalletProvider wallets={wallets} autoConnect onError={handleWalletError}>
      <AppContent settings={settings} onSettingsChange={onSettingsChange} />
    </WalletProvider>
  );
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  return (
    <ConnectionProvider endpoint={settings.rpcUrl} config={CONNECTION_CONFIG}>
      <WalletProviders settings={settings} onSettingsChange={setSettings} />
    </ConnectionProvider>
  );
}

function AppContent({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (settings: Settings) => void;
}) {
  const { publicKey, connecting } = useWallet();
  const ownerAddress = publicKey?.toBase58() ?? null;
  const hasWallet = Boolean(publicKey);

  const clusterInfo = useCluster(settings.rpcUrl);
  const clusterReady = clusterInfo.status === 'ok' && clusterInfo.rpcUrl === settings.rpcUrl;
  const clusterErrorCurrent =
    clusterInfo.status === 'error' && clusterInfo.rpcUrl === settings.rpcUrl;
  const clusterForScan = clusterReady ? clusterInfo.cluster : null;
  const scan = useTokenScan(publicKey, clusterForScan);

  let effectiveStatus: ScanStatus = 'idle';
  if (hasWallet) {
    if (clusterErrorCurrent) effectiveStatus = 'error';
    else if (!clusterReady || scan.status === 'idle') effectiveStatus = 'scanning';
    else effectiveStatus = scan.status;
  }

  const effectiveError = clusterErrorCurrent
    ? clusterInfo.error || 'RPC 连接失败，请更换节点。'
    : scan.error;
  const effectiveDetail = clusterErrorCurrent ? null : scan.detail;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<AccountSort>('rent');
  const resetSelectionRef = useRef(true);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [flowRows, setFlowRows] = useState<TokenAccountRow[] | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
    setFilter('all');
    setSearch('');
    resetSelectionRef.current = true;
  }, [ownerAddress, settings.rpcUrl]);

  useEffect(() => {
    if (effectiveStatus !== 'success') return;

    if (resetSelectionRef.current) {
      resetSelectionRef.current = false;
      setSelectedIds(
        new Set(
          scan.accounts
            .filter((row) => row.canClose && row.amountRaw === 0n)
            .map((row) => row.id),
        ),
      );
      return;
    }

    setSelectedIds((previous) => {
      const valid = new Map(scan.accounts.map((row) => [row.id, row]));
      let changed = false;
      const next = new Set<string>();
      for (const id of previous) {
        const row = valid.get(id);
        if (row?.canClose) next.add(id);
        else changed = true;
      }
      return changed ? next : previous;
    });
  }, [effectiveStatus, scan.accounts]);

  const counts = useMemo<FilterCounts>(() => {
    const result: FilterCounts = { all: 0, empty: 0, balance: 0, wsol: 0, locked: 0 };
    for (const row of scan.accounts) {
      result.all += 1;
      if (row.amountRaw === 0n) result.empty += 1;
      else result.balance += 1;
      if (row.isWsol) result.wsol += 1;
      if (!row.canClose) result.locked += 1;
    }
    return result;
  }, [scan.accounts]);

  const summary = useMemo(() => {
    let closable = 0;
    let emptyClosable = 0;
    let rentLamports = 0;
    let wsolLamports = 0;
    for (const row of scan.accounts) {
      if (!row.canClose) continue;
      closable += 1;
      if (row.amountRaw === 0n) emptyClosable += 1;
      rentLamports += row.rentLamports;
      wsolLamports += row.nativeLamports;
    }
    return { closable, emptyClosable, rentLamports, wsolLamports };
  }, [scan.accounts]);

  const visibleAccounts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = scan.accounts.filter((row) => {
      if (filter === 'empty' && row.amountRaw !== 0n) return false;
      if (filter === 'balance' && row.amountRaw === 0n) return false;
      if (filter === 'wsol' && !row.isWsol) return false;
      if (filter === 'locked' && row.canClose) return false;
      if (!query) return true;

      const haystack = [
        row.metadata.symbol,
        row.metadata.name,
        row.mint,
        row.pubkey,
        row.programKind === 'spl' ? 'spl token' : 'token-2022',
        row.isWsol ? 'wsol' : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });

    filtered.sort((a, b) => {
      if (sort === 'rent') {
        if (b.totalLamports !== a.totalLamports) return b.totalLamports - a.totalLamports;
        return a.metadata.symbol.localeCompare(b.metadata.symbol, 'en');
      }
      if (sort === 'value') {
        const valueA = tokenUsdValue(a) ?? -1;
        const valueB = tokenUsdValue(b) ?? -1;
        if (valueB !== valueA) return valueB - valueA;
        if (b.totalLamports !== a.totalLamports) return b.totalLamports - a.totalLamports;
        return a.metadata.symbol.localeCompare(b.metadata.symbol, 'en');
      }
      const nameCompare = a.metadata.symbol.localeCompare(b.metadata.symbol, 'zh-CN');
      if (nameCompare !== 0) return nameCompare;
      return b.totalLamports - a.totalLamports;
    });

    return filtered;
  }, [filter, scan.accounts, search, sort]);

  const selectedRows = useMemo(
    () => scan.accounts.filter((row) => selectedIds.has(row.id) && row.canClose),
    [scan.accounts, selectedIds],
  );

  const selection = useMemo(() => {
    let grossLamports = 0;
    let rentLamports = 0;
    let wsolLamports = 0;
    let burnCount = 0;
    let wsolCount = 0;
    let nftCount = 0;
    let burnUsd = 0;

    for (const row of selectedRows) {
      grossLamports += row.totalLamports;
      rentLamports += row.rentLamports;
      wsolLamports += row.nativeLamports;
      if (row.needsBurn) {
        burnCount += 1;
        if (row.isNft) nftCount += 1;
        burnUsd += tokenUsdValue(row) ?? 0;
      }
      if (row.isNative && row.amountRaw > 0n) wsolCount += 1;
    }

    let feeLamports = 0;
    let firstBatchFee = 0;
    let planError: string | null = null;

    if (selectedRows.length > 0 && publicKey) {
      try {
        const plans = planBatches(selectedRows, publicKey, settings.priorityFeeMicroLamports);
        feeLamports = plans.reduce(
          (total, plan) => total + batchFeeLamports(plan, settings.priorityFeeMicroLamports),
          0,
        );
        firstBatchFee = plans[0]
          ? batchFeeLamports(plans[0], settings.priorityFeeMicroLamports)
          : 0;
      } catch (error) {
        planError = friendlyError(error, '无法预估网络费。');
      }
    }

    return {
      grossLamports,
      rentLamports,
      wsolLamports,
      burnCount,
      wsolCount,
      nftCount,
      burnUsd,
      feeLamports,
      firstBatchFee,
      netLamports: grossLamports - feeLamports,
      planError,
    };
  }, [publicKey, selectedRows, settings.priorityFeeMicroLamports]);

  let disabledReason: string | null = selection.planError;
  if (!disabledReason && selectedRows.length > 0) {
    if (selection.netLamports <= 0) {
      disabledReason = '预计网络费高于可回收金额，请降低优先费或减少所选账户。';
    } else if (
      scan.solBalance !== null &&
      selection.firstBatchFee > 0 &&
      scan.solBalance < selection.firstBatchFee
    ) {
      disabledReason = `SOL 余额不足以支付首批交易费用（约 ${formatSol(selection.firstBatchFee, {
        maxDecimals: 9,
      })} SOL）。`;
    }
  }

  const handleRefresh = useCallback(() => {
    resetSelectionRef.current = true;
    void scan.refresh();
  }, [scan.refresh]);

  const handleSoftRefresh = useCallback(() => {
    void scan.refresh();
  }, [scan.refresh]);

  const handleSelectEmpty = useCallback(() => {
    setSelectedIds(
      new Set(
        scan.accounts
          .filter((row) => row.canClose && row.amountRaw === 0n)
          .map((row) => row.id),
      ),
    );
  }, [scan.accounts]);

  const handleSelectAll = useCallback(() => {
    setSelectedIds(new Set(scan.accounts.filter((row) => row.canClose).map((row) => row.id)));
  }, [scan.accounts]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const handleToggleAccount = useCallback((id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleOpenFlow = useCallback(() => {
    if (!publicKey || selectedRows.length === 0 || disabledReason) return;
    setFlowRows(selectedRows);
  }, [disabledReason, publicKey, selectedRows]);

  const handleFlowFinished = useCallback(
    (outcome: ExecutionOutcome) => {
      if (outcome.status === 'success') resetSelectionRef.current = true;
      void scan.refresh();
    },
    [scan.refresh],
  );

  const handleSaveSettings = useCallback(
    (next: Settings) => {
      onSettingsChange(next);
      setSettingsOpen(false);
      emitToast('设置已保存。', 'success');
    },
    [onSettingsChange],
  );

  const openWalletModal = useCallback(() => setWalletModalOpen(true), []);
  const closeWalletModal = useCallback(() => setWalletModalOpen(false), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const showActionBar =
    hasWallet &&
    effectiveStatus === 'success' &&
    selectedRows.length > 0 &&
    clusterReady;

  const heroAccountCount = effectiveStatus === 'success' ? scan.accounts.length : 0;
  const statsLoading = effectiveStatus === 'scanning' || effectiveStatus === 'idle';
  const statsError = effectiveStatus === 'error';

  return (
    <div className={`app ${showActionBar ? 'has-action-bar' : ''}`}>
      <div className="app-bg" aria-hidden="true" />

      <Header
        clusterInfo={clusterInfo}
        onOpenWallet={openWalletModal}
        onOpenSettings={openSettings}
      />

      <main>
        <div className="shell">
          <Hero
            connected={hasWallet}
            connecting={connecting}
            status={effectiveStatus}
            accountCount={heroAccountCount}
            closableCount={summary.closable}
            emptyClosableCount={summary.emptyClosable}
            balanceCount={counts.balance}
            lockedCount={counts.locked}
            rentLamports={summary.rentLamports}
            wsolLamports={summary.wsolLamports}
            solBalance={scan.solBalance}
            onConnect={openWalletModal}
            onRefresh={handleRefresh}
          />

          {hasWallet && (
            <StatsGrid
              loading={statsLoading}
              error={statsError}
              total={scan.accounts.length}
              emptyClosable={summary.emptyClosable}
              balanceCount={counts.balance}
              solBalance={scan.solBalance}
            />
          )}

          {hasWallet && clusterReady && (
            <WrapPanel
              key={ownerAddress ?? 'wrap'}
              status={effectiveStatus}
              accounts={scan.accounts}
              solBalance={scan.solBalance}
              priorityFeeMicroLamports={settings.priorityFeeMicroLamports}
              onRefresh={handleSoftRefresh}
            />
          )}

          {hasWallet && (
            <AccountsPanel
              status={effectiveStatus}
              accounts={scan.accounts}
              visibleAccounts={visibleAccounts}
              counts={counts}
              filter={filter}
              onFilterChange={setFilter}
              search={search}
              onSearchChange={setSearch}
              sort={sort}
              onSortChange={setSort}
              selectedIds={selectedIds}
              onToggle={handleToggleAccount}
              onSelectEmpty={handleSelectEmpty}
              onSelectAll={handleSelectAll}
              onClearSelection={handleClearSelection}
              onRefresh={handleRefresh}
              onOpenSettings={openSettings}
              error={effectiveError}
              errorDetail={effectiveDetail}
              scannedAt={scan.scannedAt}
              metadataPending={scan.metadataPending}
              clusterInfo={clusterInfo}
              rpcUrl={settings.rpcUrl}
            />
          )}

          <HowItWorks />
        </div>
      </main>

      <Footer />

      {showActionBar && (
        <ActionBar
          selectedCount={selectedRows.length}
          burnCount={selection.burnCount}
          nftCount={selection.nftCount}
          wsolCount={selection.wsolCount}
          feeLamports={selection.feeLamports}
          netLamports={selection.netLamports}
          burnUsd={selection.burnUsd}
          disabledReason={disabledReason}
          onClear={handleClearSelection}
          onExecute={handleOpenFlow}
        />
      )}

      {walletModalOpen && <WalletModal onClose={closeWalletModal} />}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={closeSettings}
        />
      )}
      {flowRows && (
        <FlowModal
          rows={flowRows}
          clusterInfo={clusterInfo}
          rpcUrl={settings.rpcUrl}
          priorityFeeMicroLamports={settings.priorityFeeMicroLamports}
          solBalance={scan.solBalance}
          onClose={() => setFlowRows(null)}
          onFinished={handleFlowFinished}
        />
      )}

      <Toaster />
    </div>
  );
}

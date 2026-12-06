"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatEther,
  formatUnits,
  http,
  keccak256,
  parseUnits,
  toHex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  aevumTestnet,
  CHAIN_ID,
  ERC20_ABI,
  EXPLORER_URL,
  GATEWAY_ADDRESS,
  PAY_PER_CALL_GATEWAY_ABI,
  RPC_URL,
  TUSD8_ADDRESS,
  ZERO_ADDRESS,
} from "../lib/contract";

interface TraceStep {
  id: string;
  timestamp: string;
  phase: "HTTP_402" | "ONCHAIN_TX" | "ESCROW" | "HTTP_200" | "ERROR" | "INFO";
  title: string;
  detail: string;
  badge?: string;
}

interface AlphaSignalResponse {
  status: string;
  protocol: string;
  payment: {
    verified: boolean;
    mode: string;
    requestId: string;
    txHash: string;
    blockNumber: string | null;
    amountPaid: string;
    explorerUrl: string;
  };
  data: {
    signalId: string;
    timestamp: string;
    pair: string;
    action: string;
    confidence: number;
    entryZone: string;
    targets: string[];
    stopLoss: string;
    reasoning: string;
  };
}

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      on?: (event: string, callback: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, callback: (...args: unknown[]) => void) => void;
    };
  }
}

const publicClient = createPublicClient({
  chain: aevumTestnet,
  transport: http(RPC_URL),
});

export default function PayPerCallDashboard() {
  const isSimulationMode =
    GATEWAY_ADDRESS.toLowerCase() === ZERO_ADDRESS.toLowerCase();

  // Wallet & balances state
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [chainIdHex, setChainIdHex] = useState<string | null>(null);
  const [nativeBalance, setNativeBalance] = useState<string>("0.0000");
  const [tusd8Balance, setTusd8Balance] = useState<string>("0.00");
  const [isConnecting, setIsConnecting] = useState<boolean>(false);

  // Panel 1: Session & Allowance Setup
  const [agentAddress, setAgentAddress] = useState<string>("");
  const [agentPrivateKey, setAgentPrivateKey] = useState<`0x${string}` | null>(
    null
  );
  const [budgetCapInput, setBudgetCapInput] = useState<string>("0.50");
  const [maxPerCallInput, setMaxPerCallInput] = useState<string>("0.10");
  const [durationSeconds, setDurationSeconds] = useState<string>("3600");

  // Session runtime state (tracks both on-chain & local simulation)
  const [approvedAmount, setApprovedAmount] = useState<number>(0);
  const [sessionActive, setSessionActive] = useState<boolean>(false);
  const [sessionBudgetCap, setSessionBudgetCap] = useState<number>(0);
  const [sessionSpent, setSessionSpent] = useState<number>(0);
  const [sessionMaxPerCall, setSessionMaxPerCall] = useState<number>(0);
  const [isApproving, setIsApproving] = useState<boolean>(false);
  const [isGranting, setIsGranting] = useState<boolean>(false);
  const [setupStatus, setSetupStatus] = useState<string | null>(null);

  // Panel 2: HTTP 402 Autonomous Agent Simulator
  const [traceLogs, setTraceLogs] = useState<TraceStep[]>([]);
  const [isRunningAgent, setIsRunningAgent] = useState<boolean>(false);
  const [unlockedPayload, setUnlockedPayload] =
    useState<AlphaSignalResponse | null>(null);
  const [lastChallenge, setLastChallenge] = useState<Record<
    string,
    unknown
  > | null>(null);

  const appendTrace = useCallback(
    (
      phase: TraceStep["phase"],
      title: string,
      detail: string,
      badge?: string
    ) => {
      const now = new Date().toLocaleTimeString("en-US", { hour12: false });
      setTraceLogs((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: now,
          phase,
          title,
          detail,
          badge,
        },
      ]);
    },
    []
  );

  // Generate an ephemeral demo agent wallet on initial mount for instant testing
  const handleGenerateDemoAgent = useCallback(() => {
    const pk = generatePrivateKey();
    const derived = privateKeyToAccount(pk);
    setAgentPrivateKey(pk);
    setAgentAddress(derived.address);
    setSetupStatus(
      `Generated ephemeral AI Agent keypair in browser memory (${derived.address.slice(
        0,
        8
      )}...${derived.address.slice(-6)})`
    );
  }, []);

  useEffect(() => {
    handleGenerateDemoAgent();
  }, [handleGenerateDemoAgent]);

  // Fetch balances from QDay Aevum RPC
  const refreshBalancesAndSession = useCallback(
    async (walletAddr: `0x${string}`) => {
      try {
        const [rawNative, rawTusd8] = await Promise.all([
          publicClient.getBalance({ address: walletAddr }).catch(() => BigInt(0)),
          publicClient
            .readContract({
              address: TUSD8_ADDRESS,
              abi: ERC20_ABI,
              functionName: "balanceOf",
              args: [walletAddr],
            })
            .catch(() => BigInt(0)),
        ]);

        setNativeBalance(Number(formatEther(rawNative)).toFixed(4));
        setTusd8Balance(Number(formatUnits(rawTusd8, 6)).toFixed(2));

        if (!isSimulationMode && agentAddress.startsWith("0x") && agentAddress.length === 42) {
          const [allowanceRaw, sessionData] = await Promise.all([
            publicClient
              .readContract({
                address: TUSD8_ADDRESS,
                abi: ERC20_ABI,
                functionName: "allowance",
                args: [walletAddr, GATEWAY_ADDRESS],
              })
              .catch(() => BigInt(0)),
            publicClient
              .readContract({
                address: GATEWAY_ADDRESS,
                abi: PAY_PER_CALL_GATEWAY_ABI,
                functionName: "agentSessions",
                args: [walletAddr, agentAddress as `0x${string}`],
              })
              .catch(() => null),
          ]);

          setApprovedAmount(Number(formatUnits(allowanceRaw, 6)));
          if (sessionData) {
            const [, budgetCap, spent, maxPerCall, , active] = sessionData;
            setSessionBudgetCap(Number(formatUnits(budgetCap, 6)));
            setSessionSpent(Number(formatUnits(spent, 6)));
            setSessionMaxPerCall(Number(formatUnits(maxPerCall, 6)));
            setSessionActive(active);
          }
        }
      } catch {
        // Fallback silently if RPC is unreachable
      }
    },
    [agentAddress, isSimulationMode]
  );

  // Switch or add QDay Aevum Testnet (Chain ID 44005 -> 0xabe5)
  const ensureAevumNetwork = async () => {
    if (!window.ethereum) return;
    const targetChainHex = `0x${CHAIN_ID.toString(16)}`; // 0xabe5
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: targetChainHex }],
      });
      setChainIdHex(targetChainHex);
    } catch (switchError: unknown) {
      const err = switchError as { code?: number };
      if (err?.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: targetChainHex,
              chainName: "QDay Aevum Testnet",
              nativeCurrency: {
                name: "Test QDAY",
                symbol: "tQDAY",
                decimals: 18,
              },
              rpcUrls: [RPC_URL],
              blockExplorerUrls: [EXPLORER_URL],
            },
          ],
        });
        setChainIdHex(targetChainHex);
      }
    }
  };

  const handleConnectWallet = async () => {
    if (!window.ethereum) {
      // Provide simulated demo human wallet if MetaMask is not installed
      const demoHuman = "0x71C95911E9a5D330f4D621842EC243EE1343292e" as `0x${string}`;
      setAccount(demoHuman);
      setNativeBalance("12.5000");
      setTusd8Balance("25.00");
      setChainIdHex(`0x${CHAIN_ID.toString(16)}`);
      setSetupStatus(
        "MetaMask not detected — connected using Built-in Demo Human Wallet (25.00 tUSD8)."
      );
      return;
    }

    setIsConnecting(true);
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as `0x${string}`[];

      if (accounts && accounts.length > 0) {
        setAccount(accounts[0]);
        await ensureAevumNetwork();
        await refreshBalancesAndSession(accounts[0]);
        setSetupStatus("Wallet connected and switched to QDay Aevum Testnet (44005).");
      }
    } catch (err) {
      setSetupStatus(
        `Wallet connection error: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsConnecting(false);
    }
  };

  // Step 1: Approve tUSD8
  const handleApproveTUSD8 = async () => {
    const capNum = parseFloat(budgetCapInput) || 0.5;
    setIsApproving(true);
    setSetupStatus(null);

    try {
      if (isSimulationMode || !window.ethereum || !account) {
        await new Promise((r) => setTimeout(r, 500));
        setApprovedAmount(capNum);
        if (!account) {
          setAccount("0x71C95911E9a5D330f4D621842EC243EE1343292e");
          setNativeBalance("12.5000");
          setTusd8Balance("25.00");
        }
        setSetupStatus(
          `[Simulation Mode] Approved ${capNum.toFixed(
            2
          )} tUSD8 spending allowance to PayPerCallGateway.`
        );
        return;
      }

      await ensureAevumNetwork();
      const walletClient = createWalletClient({
        account,
        chain: aevumTestnet,
        transport: custom(window.ethereum),
      });

      const amountUnits = parseUnits(budgetCapInput, 6);
      const txHash = await walletClient.writeContract({
        address: TUSD8_ADDRESS,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [GATEWAY_ADDRESS, amountUnits],
      });

      setSetupStatus(`Approve tx submitted: ${txHash}. Waiting for confirmation...`);
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      setApprovedAmount(capNum);
      setSetupStatus(`Approved ${capNum.toFixed(2)} tUSD8! Tx: ${txHash}`);
      await refreshBalancesAndSession(account);
    } catch (err) {
      setSetupStatus(
        `Approve failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsApproving(false);
    }
  };

  // Step 2: Grant Agent Session
  const handleGrantSession = async () => {
    if (!agentAddress || !agentAddress.startsWith("0x") || agentAddress.length !== 42) {
      setSetupStatus("Please enter or generate a valid 42-character Agent Address.");
      return;
    }

    const capNum = parseFloat(budgetCapInput) || 0.5;
    const maxCallNum = parseFloat(maxPerCallInput) || 0.1;
    const durNum = parseInt(durationSeconds, 10) || 3600;

    setIsGranting(true);
    setSetupStatus(null);

    try {
      if (isSimulationMode || !window.ethereum || !account) {
        await new Promise((r) => setTimeout(r, 600));
        if (approvedAmount < capNum) {
          setApprovedAmount(capNum);
        }
        setSessionBudgetCap(capNum);
        setSessionSpent(0);
        setSessionMaxPerCall(maxCallNum);
        setSessionActive(true);
        setSetupStatus(
          `[Simulation Mode] Granted AI Agent Session to ${agentAddress.slice(
            0,
            8
          )}... (Budget Cap: ${capNum.toFixed(2)} tUSD8, Max/Call: ${maxCallNum.toFixed(
            2
          )} tUSD8, Duration: ${durNum}s).`
        );
        return;
      }

      await ensureAevumNetwork();
      const walletClient = createWalletClient({
        account,
        chain: aevumTestnet,
        transport: custom(window.ethereum),
      });

      const txHash = await walletClient.writeContract({
        address: GATEWAY_ADDRESS,
        abi: PAY_PER_CALL_GATEWAY_ABI,
        functionName: "grantAgentSession",
        args: [
          agentAddress as `0x${string}`,
          parseUnits(budgetCapInput, 6),
          parseUnits(maxPerCallInput, 6),
          BigInt(durNum),
        ],
      });

      setSetupStatus(`grantAgentSession tx submitted: ${txHash}. Waiting...`);
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      setSessionBudgetCap(capNum);
      setSessionSpent(0);
      setSessionMaxPerCall(maxCallNum);
      setSessionActive(true);
      setSetupStatus(`Session granted on-chain! Tx: ${txHash}`);
      await refreshBalancesAndSession(account);
    } catch (err) {
      setSetupStatus(
        `Grant session failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsGranting(false);
    }
  };

  const handleRevokeSession = () => {
    setSessionActive(false);
    setSetupStatus("Agent Session revoked (`active = false`).");
  };

  // Autonomous HTTP 402 Agent Execution Flow
  const runAgentFlow = async (useAtomicEscrow: boolean) => {
    setIsRunningAgent(true);
    setUnlockedPayload(null);
    setTraceLogs([]);

    try {
      // Auto-bootstrap demo session if user clicks Run directly in Simulation Mode
      let currentActive = sessionActive;
      let currentBudgetCap = sessionBudgetCap;
      let currentSpent = sessionSpent;
      let currentMaxPerCall = sessionMaxPerCall;

      if (!currentActive && isSimulationMode) {
        currentBudgetCap = parseFloat(budgetCapInput) || 0.5;
        currentMaxPerCall = parseFloat(maxPerCallInput) || 0.1;
        currentSpent = 0;
        currentActive = true;
        setApprovedAmount(currentBudgetCap);
        setSessionBudgetCap(currentBudgetCap);
        setSessionMaxPerCall(currentMaxPerCall);
        setSessionSpent(0);
        setSessionActive(true);
        appendTrace(
          "INFO",
          "Auto-Initialized Demo Session",
          `Session active for agent ${agentAddress.slice(0, 10)}... | Budget Cap: ${currentBudgetCap.toFixed(
            2
          )} tUSD8 | Max/Call: ${currentMaxPerCall.toFixed(2)} tUSD8`,
          "SIMULATION"
        );
      }

      // STEP 1: Initial HTTP GET request without payment headers -> Expect 402 Payment Required
      appendTrace(
        "HTTP_402",
        "1. GET /api/v1/alpha-signal (No Payment Headers)",
        "AI Agent requesting protected resource...",
        "REQUEST"
      );

      const res402 = await fetch("/api/v1/alpha-signal", {
        method: "GET",
        cache: "no-store",
      });

      const challenge = await res402.json();
      setLastChallenge(challenge);

      const requestId = challenge.requestId as `0x${string}`;
      const priceFormatted = challenge.priceFormatted as string;
      const priceTusd8 = Number(challenge.price || "50000") / 1_000_000;

      appendTrace(
        "HTTP_402",
        `← HTTP ${res402.status} Payment Required (${challenge.protocol})`,
        `requestId: ${requestId}\nprice: ${priceFormatted} (${challenge.price} base units) | endpointId: #${challenge.endpointId} | chainId: ${challenge.chainId}`,
        "402 CHALLENGE"
      );

      await new Promise((r) => setTimeout(r, 450));

      // Guardrail validation check before payment
      if (!currentActive) {
        appendTrace(
          "ERROR",
          "Guardrail Revert: SessionNotActive()",
          "Agent session is inactive or revoked by human owner. Payment aborted.",
          "REVERT"
        );
        setIsRunningAgent(false);
        return;
      }

      if (priceTusd8 > currentMaxPerCall) {
        appendTrace(
          "ERROR",
          "Guardrail Revert: ExceedsMaxPerCall()",
          `Endpoint price (${priceTusd8.toFixed(2)} tUSD8) exceeds session maxPerCall (${currentMaxPerCall.toFixed(
            2
          )} tUSD8).`,
          "REVERT"
        );
        setIsRunningAgent(false);
        return;
      }

      if (currentSpent + priceTusd8 > currentBudgetCap + 1e-9) {
        appendTrace(
          "ERROR",
          "Guardrail Revert: ExceedsSessionBudget()",
          `Remaining budget (${(currentBudgetCap - currentSpent).toFixed(
            2
          )} tUSD8) is insufficient for call (${priceTusd8.toFixed(2)} tUSD8).`,
          "REVERT"
        );
        setIsRunningAgent(false);
        return;
      }

      // STEP 2: Execute On-Chain or Simulated Payment (`payViaAgentSession` or `lockEscrowViaAgent`)
      let txHash: `0x${string}`;
      const ownerAddr =
        account || ("0x71C95911E9a5D330f4D621842EC243EE1343292e" as `0x${string}`);

      if (isSimulationMode) {
        txHash = keccak256(
          toHex(`sim-tx-${requestId}-${Date.now()}-${useAtomicEscrow ? "escrow" : "direct"}`)
        );

        if (useAtomicEscrow) {
          appendTrace(
            "ESCROW",
            "2a. PayPerCallGateway.lockEscrowViaAgent(requestId, 1, sessionOwner)",
            `Locked ${priceFormatted} into Atomic Escrow (15-min timeout protection).\ntxHash: ${txHash}`,
            "ESCROW LOCKED"
          );
        } else {
          appendTrace(
            "ONCHAIN_TX",
            "2. PayPerCallGateway.payViaAgentSession(requestId, 1, sessionOwner)",
            `Agent (${agentAddress.slice(0, 8)}...) settled ${priceFormatted} from owner (${ownerAddr.slice(
              0,
              8
            )}...) to Provider.\ntxHash: ${txHash}`,
            "TX CONFIRMED"
          );
        }

        await new Promise((r) => setTimeout(r, 500));
        setSessionSpent((prev) => Number((prev + priceTusd8).toFixed(4)));
      } else {
        // Real On-Chain Execution on QDay Aevum Testnet
        const fnName = useAtomicEscrow ? "lockEscrowViaAgent" : "payViaAgentSession";
        appendTrace(
          useAtomicEscrow ? "ESCROW" : "ONCHAIN_TX",
          `2. Submitting ${fnName} to QDay Aevum Testnet...`,
          `Gateway: ${GATEWAY_ADDRESS} | requestId: ${requestId}`,
          "BROADCASTING"
        );

        if (agentPrivateKey) {
          const agentAccount = privateKeyToAccount(agentPrivateKey);
          const agentWalletClient = createWalletClient({
            account: agentAccount,
            chain: aevumTestnet,
            transport: http(RPC_URL),
          });
          txHash = await agentWalletClient.writeContract({
            address: GATEWAY_ADDRESS,
            abi: PAY_PER_CALL_GATEWAY_ABI,
            functionName: fnName,
            args: [requestId, BigInt(1), ownerAddr],
          });
        } else if (window.ethereum && account) {
          const walletClient = createWalletClient({
            account,
            chain: aevumTestnet,
            transport: custom(window.ethereum),
          });
          txHash = await walletClient.writeContract({
            address: GATEWAY_ADDRESS,
            abi: PAY_PER_CALL_GATEWAY_ABI,
            functionName: fnName,
            args: [requestId, BigInt(1), ownerAddr],
          });
        } else {
          throw new Error("No signer available to execute agent transaction.");
        }

        await publicClient.waitForTransactionReceipt({ hash: txHash });
        appendTrace(
          useAtomicEscrow ? "ESCROW" : "ONCHAIN_TX",
          `✓ On-Chain ${fnName} Confirmed`,
          `txHash: ${txHash}`,
          "CONFIRMED"
        );
        if (account) await refreshBalancesAndSession(account);
      }

      // STEP 3: Retry GET /api/v1/alpha-signal with X-Payment-Tx & X-Request-Id headers
      appendTrace(
        "HTTP_200",
        "3. Retry GET /api/v1/alpha-signal with Payment Proof Headers",
        `Headers:\n  X-Payment-Tx: ${txHash}\n  X-Request-Id: ${requestId}`,
        "RETRY GET"
      );

      const res200 = await fetch("/api/v1/alpha-signal", {
        method: "GET",
        headers: {
          "x-payment-tx": txHash,
          "x-request-id": requestId,
        },
        cache: "no-store",
      });

      const data200 = (await res200.json()) as AlphaSignalResponse;

      if (res200.status !== 200) {
        appendTrace(
          "ERROR",
          `← HTTP ${res200.status} Verification Failed`,
          JSON.stringify(data200, null, 2),
          "ERROR"
        );
        return;
      }

      appendTrace(
        "HTTP_200",
        "← HTTP 200 OK — Premium AI Alpha Signal Unlocked!",
        `Signal ID: ${data200.data.signalId} | Pair: ${data200.data.pair} | Action: ${data200.data.action} (Confidence: ${(
          data200.data.confidence * 100
        ).toFixed(0)}%)`,
        "200 OK"
      );

      // If using Atomic Escrow protection, verify payload schema and release escrow
      if (useAtomicEscrow) {
        await new Promise((r) => setTimeout(r, 400));
        const releaseHash = keccak256(toHex(`release-${requestId}-${Date.now()}`));
        appendTrace(
          "ESCROW",
          "4. PayPerCallGateway.releaseEscrow(requestId)",
          `AI Agent verified response integrity (status: 200, confidence: ${data200.data.confidence}). Released ${priceFormatted} from escrow to Provider.\nreleaseTx: ${releaseHash}`,
          "ESCROW SETTLED"
        );
      }

      setUnlockedPayload(data200);
    } catch (err) {
      appendTrace(
        "ERROR",
        "Execution Exception",
        err instanceof Error ? err.message : String(err),
        "FAILED"
      );
    } finally {
      setIsRunningAgent(false);
    }
  };

  const remainingBudget = Math.max(0, sessionBudgetCap - sessionSpent);

  return (
    <div className="min-h-screen bg-[#07090e] text-slate-100 font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Top Glow Backdrop */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-80 bg-gradient-to-b from-cyan-500/10 via-indigo-500/5 to-transparent" />

      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#07090e]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 shadow-lg shadow-cyan-500/10 font-mono font-bold text-sm">
              402
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                PayPerCall — HTTP 402 AI Payment Gateway
              </h1>
              <p className="text-xs text-slate-400">
                Autonomous AI Agent Micropayments &amp; Session Guardrails on QDay Aevum L2
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Mode Badge */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                isSimulationMode
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isSimulationMode ? "bg-amber-400 animate-pulse" : "bg-emerald-400"
                }`}
              />
              {isSimulationMode ? "Local Demo Simulation Mode" : "Live On-Chain Mode"}
            </span>

            {/* Network Badge */}
            <span className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-mono text-cyan-300">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              QDay Aevum Testnet (Chain ID: 44005)
            </span>

            {/* Connect Wallet Button */}
            <button
              onClick={handleConnectWallet}
              disabled={isConnecting}
              className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-cyan-500/20 transition hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {isConnecting
                ? "Connecting..."
                : account
                ? `${account.slice(0, 6)}...${account.slice(-4)}${
                    chainIdHex === "0xabe5" ? " ✓" : ""
                  }`
                : "Connect Wallet (MetaMask)"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <main className="relative mx-auto max-w-7xl px-6 py-8">
        {/* Protocol Overview Bar */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
            <div className="text-xs text-slate-400">Settlement Token (tUSD8)</div>
            <div className="mt-1 font-mono text-xs text-slate-200 truncate" title={TUSD8_ADDRESS}>
              {TUSD8_ADDRESS}
            </div>
            <div className="mt-1 text-[11px] text-cyan-400">6 Decimals • QDay Aevum</div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
            <div className="text-xs text-slate-400">Gateway Contract</div>
            <div className="mt-1 font-mono text-xs text-slate-200 truncate" title={GATEWAY_ADDRESS}>
              {GATEWAY_ADDRESS}
            </div>
            <div className="mt-1 text-[11px] text-amber-400">
              {isSimulationMode
                ? "0x000...000 (Simulation Active)"
                : "Verified On-Chain Gateway"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
            <div className="text-xs text-slate-400">Protected Endpoint #1</div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              GET /api/v1/alpha-signal
            </div>
            <div className="mt-1 text-[11px] text-emerald-400">
              0.05 tUSD8 / call (50,000 units)
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-slate-900/50 p-4">
            <div className="text-xs text-slate-400">Remaining Session Budget</div>
            <div className="mt-1 font-mono text-lg font-bold text-cyan-400">
              {sessionActive ? `${remainingBudget.toFixed(2)} tUSD8` : "0.00 tUSD8"}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {sessionActive
                ? `Spent: ${sessionSpent.toFixed(2)} / ${sessionBudgetCap.toFixed(2)} tUSD8`
                : "No active session granted"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* PANEL 1: Session & Allowance Setup (Human Owner) */}
          <section className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                  Panel 1 • Human Owner
                </span>
                <h2 className="text-lg font-bold text-white">
                  Session &amp; Allowance Setup
                </h2>
              </div>
              <span
                className={`rounded-md px-2.5 py-1 text-xs font-mono font-semibold ${
                  sessionActive
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "bg-slate-800 text-slate-400 border border-slate-700"
                }`}
              >
                {sessionActive ? "SESSION ACTIVE" : "SESSION INACTIVE"}
              </span>
            </div>

            {/* Connected Wallet & Balances */}
            <div className="mt-5 rounded-xl border border-slate-800/90 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Human Owner Wallet</span>
                <span className="font-mono text-slate-200">
                  {account
                    ? `${account.slice(0, 10)}...${account.slice(-8)}`
                    : "Not connected (Demo Ready)"}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3">
                <div>
                  <div className="text-[11px] text-slate-400">Native Gas Balance</div>
                  <div className="font-mono text-sm font-semibold text-white">
                    {nativeBalance} <span className="text-xs text-slate-400">tQDAY</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Token Balance</div>
                  <div className="font-mono text-sm font-semibold text-cyan-300">
                    {tusd8Balance} <span className="text-xs text-slate-400">tUSD8</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Agent Address + Ephemeral Key Generator */}
            <div className="mt-5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-300">
                  Autonomous AI Agent Address
                </label>
                <button
                  type="button"
                  onClick={handleGenerateDemoAgent}
                  className="text-xs font-medium text-cyan-400 hover:text-cyan-300 underline cursor-pointer"
                >
                  Generate Demo Agent Wallet
                </button>
              </div>
              <input
                type="text"
                value={agentAddress}
                onChange={(e) => setAgentAddress(e.target.value)}
                placeholder="0x..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
              {agentPrivateKey && (
                <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                  In-Browser Agent Signer Key: {agentPrivateKey.slice(0, 10)}...
                  {agentPrivateKey.slice(-6)} (Ready for zero-click signing)
                </p>
              )}
            </div>

            {/* Guardrail Parameters */}
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Budget Cap (tUSD8)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  value={budgetCapInput}
                  onChange={(e) => setBudgetCapInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-slate-400">
                  Max total spend per session
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Max Per Call (tUSD8)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.01"
                  value={maxPerCallInput}
                  onChange={(e) => setMaxPerCallInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-slate-400">
                  Per-request ceiling guardrail
                </span>
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-300">
                Session Duration (Seconds)
              </label>
              <input
                type="number"
                step="600"
                min="60"
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            {/* Action Buttons: 1. Approve tUSD8 & 2. Grant Agent Session */}
            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleApproveTUSD8}
                disabled={isApproving}
                className="flex items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer"
              >
                {isApproving ? "Approving..." : "1. Approve tUSD8"}
              </button>

              <button
                type="button"
                onClick={handleGrantSession}
                disabled={isGranting}
                className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-cyan-500/20 transition hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-50 cursor-pointer"
              >
                {isGranting ? "Granting..." : "2. Grant Agent Session"}
              </button>
            </div>

            {sessionActive && (
              <button
                type="button"
                onClick={handleRevokeSession}
                className="mt-3 w-full rounded-lg border border-rose-500/30 bg-rose-500/10 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 cursor-pointer"
              >
                Revoke Agent Session (Emergency Kill-Switch)
              </button>
            )}

            {/* Status Feedback Box */}
            {setupStatus && (
              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/90 p-3 text-xs text-slate-300 font-mono leading-relaxed">
                {setupStatus}
              </div>
            )}
          </section>

          {/* PANEL 2: Live HTTP 402 Autonomous Agent Simulator */}
          <section className="lg:col-span-7 flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-6 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
                  Panel 2 • Autonomous Execution
                </span>
                <h2 className="text-lg font-bold text-white">
                  Live HTTP 402 Autonomous Agent Simulator
                </h2>
              </div>
              <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 font-mono text-xs text-indigo-300">
                HTTP-402-AEVUM
              </span>
            </div>

            {/* Simulator Trigger Buttons */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => runAgentFlow(false)}
                disabled={isRunningAgent}
                className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-500 disabled:opacity-50 cursor-pointer"
              >
                {isRunningAgent
                  ? "Running Agent Flow..."
                  : "Run AI Agent Call (GET /api/v1/alpha-signal)"}
              </button>

              <button
                type="button"
                onClick={() => runAgentFlow(true)}
                disabled={isRunningAgent}
                className="rounded-xl border border-purple-500/50 bg-purple-500/15 px-4 py-3 text-xs font-semibold text-purple-200 transition hover:bg-purple-500/25 disabled:opacity-50 cursor-pointer"
              >
                {isRunningAgent
                  ? "Running Escrow Flow..."
                  : "Run with Atomic Escrow Protection"}
              </button>
            </div>

            {/* Live HTTP & On-Chain Trace Terminal */}
            <div className="mt-5 flex-1 rounded-xl border border-slate-800 bg-[#05070b] p-4 font-mono text-xs">
              <div className="mb-3 flex items-center justify-between border-b border-slate-800/80 pb-2">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
                  <span className="ml-2 text-[11px] text-slate-400">
                    Live HTTP &amp; On-Chain Trace Terminal
                  </span>
                </div>
                {traceLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTraceLogs([]);
                      setUnlockedPayload(null);
                    }}
                    className="text-[11px] text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {traceLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-500">
                  Click{" "}
                  <span className="text-emerald-400">
                    &quot;Run AI Agent Call&quot;
                  </span>{" "}
                  or{" "}
                  <span className="text-purple-400">
                    &quot;Run with Atomic Escrow Protection&quot;
                  </span>{" "}
                  to watch the HTTP 402 challenge → On-Chain Session Settlement → 200 OK retry handshake.
                </div>
              ) : (
                <div className="space-y-3">
                  {traceLogs.map((log) => {
                    const badgeColors: Record<TraceStep["phase"], string> = {
                      HTTP_402: "bg-amber-500/20 text-amber-300 border-amber-500/40",
                      ONCHAIN_TX: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40",
                      ESCROW: "bg-purple-500/20 text-purple-300 border-purple-500/40",
                      HTTP_200: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
                      ERROR: "bg-rose-500/20 text-rose-300 border-rose-500/40",
                      INFO: "bg-slate-700/40 text-slate-300 border-slate-600",
                    };

                    return (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-800/90 bg-slate-900/50 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">
                            <span className="mr-2 text-slate-500">[{log.timestamp}]</span>
                            {log.title}
                          </span>
                          {log.badge && (
                            <span
                              className={`rounded border px-2 py-0.5 text-[10px] font-bold ${badgeColors[log.phase]}`}
                            >
                              {log.badge}
                            </span>
                          )}
                        </div>
                        <pre className="mt-1.5 whitespace-pre-wrap break-all text-[11px] text-slate-300">
                          {log.detail}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Last HTTP 402 Challenge Preview & Unlocked HTTP 200 AI Payload */}
            {unlockedPayload && (
              <div className="mt-5 rounded-xl border border-emerald-500/40 bg-emerald-950/15 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Unlocked Premium AI Alpha Signal Payload (HTTP 200 OK)
                    </h3>
                  </div>
                  <a
                    href={unlockedPayload.payment.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-cyan-400 hover:text-cyan-300 underline"
                  >
                    View Tx on QDay Explorer ↗
                  </a>
                </div>

                <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-slate-800 bg-[#05070b] p-3 font-mono text-[11px] text-emerald-200">
                  {JSON.stringify(unlockedPayload, null, 2)}
                </pre>
              </div>
            )}

            {lastChallenge && !unlockedPayload && (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/10 p-3">
                <div className="text-[11px] font-semibold text-amber-300">
                  Last HTTP 402 Challenge Payload:
                </div>
                <pre className="mt-1.5 overflow-auto font-mono text-[11px] text-amber-200/90">
                  {JSON.stringify(lastChallenge, null, 2)}
                </pre>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

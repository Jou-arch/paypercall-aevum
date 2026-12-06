import { defineChain } from "viem";

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || "https://rpc-test.qday.info";
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 44005);
export const EXPLORER_URL = "https://explorer-test.qday.info";

export const TUSD8_ADDRESS = (process.env.NEXT_PUBLIC_TUSD8_ADDRESS ||
  "0x456569838f1d43009A91ebA4263147Afd7233483") as `0x${string}`;

export const GATEWAY_ADDRESS = (process.env.NEXT_PUBLIC_GATEWAY_ADDRESS ||
  "0x0000000000000000000000000000000000000000") as `0x${string}`;

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export const aevumTestnet = defineChain({
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: {
    decimals: 18,
    name: "Test QDAY",
    symbol: "tQDAY",
  },
  rpcUrls: {
    default: {
      http: [RPC_URL],
    },
  },
  blockExplorers: {
    default: {
      name: "QDay Aevum Explorer",
      url: EXPLORER_URL,
    },
  },
  testnet: true,
});

export const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

export const PAY_PER_CALL_GATEWAY_ABI = [
  {
    type: "constructor",
    inputs: [{ name: "_tUSD8", type: "address", internalType: "address" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "ESCROW_TIMEOUT",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "agentSessions",
    inputs: [
      { name: "", type: "address", internalType: "address" },
      { name: "", type: "address", internalType: "address" },
    ],
    outputs: [
      { name: "owner", type: "address", internalType: "address" },
      { name: "budgetCap", type: "uint256", internalType: "uint256" },
      { name: "spent", type: "uint256", internalType: "uint256" },
      { name: "maxPerCall", type: "uint256", internalType: "uint256" },
      { name: "expiresAt", type: "uint256", internalType: "uint256" },
      { name: "active", type: "bool", internalType: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "endpoints",
    inputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    outputs: [
      { name: "provider", type: "address", internalType: "address" },
      { name: "pricePerCall", type: "uint256", internalType: "uint256" },
      { name: "active", type: "bool", internalType: "bool" },
      { name: "metadataURI", type: "string", internalType: "string" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "escrows",
    inputs: [{ name: "", type: "bytes32", internalType: "bytes32" }],
    outputs: [
      { name: "payer", type: "address", internalType: "address" },
      { name: "provider", type: "address", internalType: "address" },
      { name: "endpointId", type: "uint256", internalType: "uint256" },
      { name: "amount", type: "uint256", internalType: "uint256" },
      { name: "deadline", type: "uint256", internalType: "uint256" },
      { name: "settled", type: "bool", internalType: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getRemainingSessionBudget",
    inputs: [
      { name: "owner", type: "address", internalType: "address" },
      { name: "agent", type: "address", internalType: "address" },
    ],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "grantAgentSession",
    inputs: [
      { name: "agent", type: "address", internalType: "address" },
      { name: "budgetCap", type: "uint256", internalType: "uint256" },
      { name: "maxPerCall", type: "uint256", internalType: "uint256" },
      { name: "durationSeconds", type: "uint256", internalType: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "lockEscrowViaAgent",
    inputs: [
      { name: "requestId", type: "bytes32", internalType: "bytes32" },
      { name: "endpointId", type: "uint256", internalType: "uint256" },
      { name: "sessionOwner", type: "address", internalType: "address" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "nextEndpointId",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "payDirect",
    inputs: [
      { name: "requestId", type: "bytes32", internalType: "bytes32" },
      { name: "endpointId", type: "uint256", internalType: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "payViaAgentSession",
    inputs: [
      { name: "requestId", type: "bytes32", internalType: "bytes32" },
      { name: "endpointId", type: "uint256", internalType: "uint256" },
      { name: "sessionOwner", type: "address", internalType: "address" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "processedRequests",
    inputs: [{ name: "", type: "bytes32", internalType: "bytes32" }],
    outputs: [{ name: "", type: "bool", internalType: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "refundEscrow",
    inputs: [{ name: "requestId", type: "bytes32", internalType: "bytes32" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "registerEndpoint",
    inputs: [
      { name: "pricePerCall", type: "uint256", internalType: "uint256" },
      { name: "metadataURI", type: "string", internalType: "string" },
    ],
    outputs: [{ name: "endpointId", type: "uint256", internalType: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "releaseEscrow",
    inputs: [{ name: "requestId", type: "bytes32", internalType: "bytes32" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "revokeAgentSession",
    inputs: [{ name: "agent", type: "address", internalType: "address" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "tUSD8",
    inputs: [],
    outputs: [{ name: "", type: "address", internalType: "contract IERC20" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "updateEndpoint",
    inputs: [
      { name: "endpointId", type: "uint256", internalType: "uint256" },
      { name: "newPrice", type: "uint256", internalType: "uint256" },
      { name: "active", type: "bool", internalType: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "event",
    name: "AgentSessionGranted",
    inputs: [
      { name: "owner", type: "address", indexed: true, internalType: "address" },
      { name: "agent", type: "address", indexed: true, internalType: "address" },
      { name: "budgetCap", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "maxPerCall", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "expiresAt", type: "uint256", indexed: false, internalType: "uint256" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "AgentSessionRevoked",
    inputs: [
      { name: "owner", type: "address", indexed: true, internalType: "address" },
      { name: "agent", type: "address", indexed: true, internalType: "address" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "CallPaid",
    inputs: [
      { name: "requestId", type: "bytes32", indexed: true, internalType: "bytes32" },
      { name: "endpointId", type: "uint256", indexed: true, internalType: "uint256" },
      { name: "payer", type: "address", indexed: true, internalType: "address" },
      { name: "executor", type: "address", indexed: false, internalType: "address" },
      { name: "amount", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "isAgent", type: "bool", indexed: false, internalType: "bool" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "EndpointRegistered",
    inputs: [
      { name: "endpointId", type: "uint256", indexed: true, internalType: "uint256" },
      { name: "provider", type: "address", indexed: true, internalType: "address" },
      { name: "pricePerCall", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "metadataURI", type: "string", indexed: false, internalType: "string" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "EndpointUpdated",
    inputs: [
      { name: "endpointId", type: "uint256", indexed: true, internalType: "uint256" },
      { name: "newPrice", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "active", type: "bool", indexed: false, internalType: "bool" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "EscrowLocked",
    inputs: [
      { name: "requestId", type: "bytes32", indexed: true, internalType: "bytes32" },
      { name: "endpointId", type: "uint256", indexed: true, internalType: "uint256" },
      { name: "payer", type: "address", indexed: true, internalType: "address" },
      { name: "amount", type: "uint256", indexed: false, internalType: "uint256" },
      { name: "deadline", type: "uint256", indexed: false, internalType: "uint256" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "EscrowRefunded",
    inputs: [
      { name: "requestId", type: "bytes32", indexed: true, internalType: "bytes32" },
      { name: "payer", type: "address", indexed: true, internalType: "address" },
      { name: "amount", type: "uint256", indexed: false, internalType: "uint256" },
    ],
    anonymous: false,
  },
  {
    type: "event",
    name: "EscrowReleased",
    inputs: [
      { name: "requestId", type: "bytes32", indexed: true, internalType: "bytes32" },
      { name: "provider", type: "address", indexed: true, internalType: "address" },
      { name: "amount", type: "uint256", indexed: false, internalType: "uint256" },
    ],
    anonymous: false,
  },
  { type: "error", name: "EndpointNotActive", inputs: [] },
  { type: "error", name: "EscrowAlreadySettled", inputs: [] },
  { type: "error", name: "EscrowNotExpiredYet", inputs: [] },
  { type: "error", name: "EscrowNotFound", inputs: [] },
  { type: "error", name: "ExceedsMaxPerCall", inputs: [] },
  { type: "error", name: "ExceedsSessionBudget", inputs: [] },
  { type: "error", name: "InvalidAddress", inputs: [] },
  { type: "error", name: "InvalidAmount", inputs: [] },
  { type: "error", name: "NotEndpointProvider", inputs: [] },
  { type: "error", name: "NotEscrowPayer", inputs: [] },
  { type: "error", name: "RequestAlreadyProcessed", inputs: [] },
  { type: "error", name: "SessionExpired", inputs: [] },
  { type: "error", name: "SessionNotActive", inputs: [] },
] as const;

export const GATEWAY_ABI = PAY_PER_CALL_GATEWAY_ABI;

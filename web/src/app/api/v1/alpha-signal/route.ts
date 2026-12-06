import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { randomBytes } from "crypto";
import {
  aevumTestnet,
  CHAIN_ID,
  EXPLORER_URL,
  GATEWAY_ADDRESS,
  PAY_PER_CALL_GATEWAY_ABI,
  RPC_URL,
  TUSD8_ADDRESS,
  ZERO_ADDRESS,
} from "../../../../lib/contract";

const publicClient = createPublicClient({
  chain: aevumTestnet,
  transport: http(RPC_URL),
});

function generateRandomBytes32(): `0x${string}` {
  return `0x${randomBytes(32).toString("hex")}`;
}

export async function GET(request: NextRequest) {
  const paymentTx = request.headers.get("x-payment-tx") as `0x${string}` | null;
  const requestId = request.headers.get("x-request-id") as `0x${string}` | null;

  // Step 1: If no payment headers are provided, return HTTP 402 Payment Required challenge
  if (!paymentTx || !requestId) {
    const newRequestId = generateRandomBytes32();
    return NextResponse.json(
      {
        error: "Payment Required",
        protocol: "HTTP-402-AEVUM",
        chainId: CHAIN_ID,
        gatewayAddress: GATEWAY_ADDRESS,
        tokenAddress: TUSD8_ADDRESS,
        endpointId: 1,
        price: "50000",
        priceFormatted: "0.05 tUSD8",
        requestId: newRequestId,
      },
      {
        status: 402,
        headers: {
          "WWW-Authenticate": `HTTP-402-AEVUM chainId="${CHAIN_ID}", gateway="${GATEWAY_ADDRESS}", token="${TUSD8_ADDRESS}", endpointId="1", price="50000", requestId="${newRequestId}"`,
        },
      }
    );
  }

  // Step 2: Verify payment proof (supports local simulation mode if gatewayAddress is 0x000...000)
  const isSimulationMode =
    GATEWAY_ADDRESS.toLowerCase() === ZERO_ADDRESS.toLowerCase();

  let verifiedOnChain = false;
  let blockNumber: string | null = null;

  if (!isSimulationMode) {
    try {
      const receipt = await publicClient
        .getTransactionReceipt({ hash: paymentTx })
        .catch(() =>
          publicClient.waitForTransactionReceipt({
            hash: paymentTx,
            timeout: 15_000,
          })
        );

      if (receipt.status !== "success") {
        return NextResponse.json(
          {
            error: "Payment transaction reverted on-chain",
            txHash: paymentTx,
            requestId,
          },
          { status: 402 }
        );
      }

      const isProcessed = await publicClient.readContract({
        address: GATEWAY_ADDRESS,
        abi: PAY_PER_CALL_GATEWAY_ABI,
        functionName: "processedRequests",
        args: [requestId],
      });

      if (!isProcessed) {
        return NextResponse.json(
          {
            error: "Request ID not marked as processed in PayPerCallGateway",
            txHash: paymentTx,
            requestId,
          },
          { status: 402 }
        );
      }

      verifiedOnChain = true;
      blockNumber = receipt.blockNumber.toString();
    } catch (err) {
      return NextResponse.json(
        {
          error: "Failed to verify payment on QDay Aevum RPC",
          details: err instanceof Error ? err.message : String(err),
          txHash: paymentTx,
          requestId,
        },
        { status: 402 }
      );
    }
  } else {
    verifiedOnChain = true;
    blockNumber = "simulated-local";
  }

  // Step 3: Return HTTP 200 OK with premium AI Alpha Signal payload & explorer link
  return NextResponse.json(
    {
      status: "ok",
      protocol: "HTTP-402-AEVUM",
      payment: {
        verified: verifiedOnChain,
        mode: isSimulationMode ? "simulation" : "on-chain",
        requestId,
        txHash: paymentTx,
        blockNumber,
        amountPaid: "0.05 tUSD8",
        explorerUrl: `${EXPLORER_URL}/tx/${paymentTx}`,
      },
      data: {
        signalId: `SIG-AEVUM-${Date.now()}`,
        timestamp: new Date().toISOString(),
        pair: "QDAY/USDT",
        action: "STRONG_BUY",
        confidence: 0.94,
        entryZone: "$0.4180 - $0.4250",
        targets: ["$0.4650", "$0.5100", "$0.5800"],
        stopLoss: "$0.3920",
        reasoning:
          "On-chain liquidity inflow on QDay Aevum L2 surged +38.4% over the last 4 hours alongside rising AI agent micropayment settlement volume.",
      },
    },
    { status: 200 }
  );
}

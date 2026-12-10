import { NextRequest, NextResponse } from "next/server";
import {
  parseUnits,
  parseAbi,
  decodeFunctionData,
} from "viem";

const SWAP_ABI = parseAbi([
  "function snwap(address tokenIn, uint256 amountIn, address recipient, address tokenOut, uint256 amountOutMin, address executor, bytes executorData) payable returns (uint256)",
  "function snwapMultiple((address token, uint256 amountIn, address transferTo)[] inputTokens, (address token, address recipient, uint256 amountOutMin)[] outputTokens, (address executor, uint256 value, bytes data)[] executors) payable returns (uint256[])"
]);

const SUPPORTED_CHAINS = new Set([
  250, 42220, 42170, 534352, 5000, 81457, 2222
]);

const EXPECTED_ROUTER =
  "0xac4c6e212a361c968f1725b4d055b47e63f80b75";

const TEST_SENDER =
  "0x0000000000000000000000000000000000001234";

export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const chainId = Number(p.get("chainId"));
    const src = p.get("src") || "";
    const dst = p.get("dst") || "";
    const amount = p.get("amount") || "";
    const decimals = Number(p.get("srcDecimals") ?? "-1");
    const bps = Number(p.get("slippageBps") ?? "50");

    if (
      !SUPPORTED_CHAINS.has(chainId) ||
      !/^0x[0-9a-fA-F]{40}$/.test(src) ||
      !/^0x[0-9a-fA-F]{40}$/.test(dst) ||
      src.toLowerCase() === dst.toLowerCase() ||
      !/^\d+(\.\d+)?$/.test(amount) ||
      amount.length > 100 ||
      !Number.isInteger(decimals) ||
      decimals < 0 || decimals > 36 ||
      !Number.isInteger(bps) ||
      bps < 0 || bps > 10000 ||
      (amount.split(".")[1]?.length ?? 0) > decimals
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid swap parameters" },
        { status: 400 }
      );
    }

    const amountWei = parseUnits(amount, decimals);

    if (amountWei <= 0n || amountWei >= 2n ** 256n) {
      return NextResponse.json(
        { ok: false, error: "Invalid amount" },
        { status: 400 }
      );
    }

    const params = new URLSearchParams({
      tokenIn: src,
      tokenOut: dst,
      amount: amountWei.toString(),
      maxSlippage: String(bps / 10000),
      sender: TEST_SENDER,
      simulate: "false",
    });

    const r = await fetch(
      `https://api.sushi.com/swap/v7/${chainId}?${params}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      }
    );

    const j = await r.json();

    if (
      !r.ok ||
      j.status !== "Success" ||
      j.tx?.to?.toLowerCase() !== EXPECTED_ROUTER ||
      j.tx?.from?.toLowerCase() !== TEST_SENDER ||
      String(j.amountIn) !== amountWei.toString() ||
      j.tokens?.[j.tokenFrom]?.address?.toLowerCase()
        !== src.toLowerCase() ||
      j.tokens?.[j.tokenTo]?.address?.toLowerCase()
        !== dst.toLowerCase() ||
      !/^[0-9]+$/.test(String(j.assumedAmountOut ?? "")) ||
      BigInt(j.assumedAmountOut) <= 0n ||
      !/^0x([0-9a-fA-F]{2}){4,}$/.test(j.tx?.data ?? "")
    ) {
      return NextResponse.json(
        { ok: false, error: "Sushi swap preview rejected" },
        { status: 422 }
      );
    }

    const decoded = decodeFunctionData({
      abi: SWAP_ABI,
      data: j.tx.data,
    });

    const quotedOutput = BigInt(j.assumedAmountOut);
    const minimumOutput =
      quotedOutput * BigInt(10000 - bps) / 10000n;

    const matches = (a: string, b: string) =>
      a.toLowerCase() === b.toLowerCase();

    let valid = false;

    if (decoded.functionName === "snwap") {
      const [
        tokenIn, inputAmount, recipient,
        tokenOut, minOut
      ] = decoded.args;

      valid =
        matches(tokenIn, src) &&
        matches(tokenOut, dst) &&
        matches(recipient, TEST_SENDER) &&
        inputAmount === amountWei &&
        minOut > 0n &&
        minOut >= minimumOutput;

    } else if (decoded.functionName === "snwapMultiple") {
      const [inputs, outputs, executors] = decoded.args;

      valid =
        inputs.length === 1 &&
        outputs.length === 1 &&
        executors.length > 0 &&
        matches(inputs[0].token, src) &&
        inputs[0].amountIn === amountWei &&
        matches(outputs[0].token, dst) &&
        matches(outputs[0].recipient, TEST_SENDER) &&
        outputs[0].amountOutMin > 0n &&
        outputs[0].amountOutMin >= minimumOutput &&
        executors.every(e => e.value === 0n);
    }

    if (!valid || BigInt(j.tx.value ?? "0") !== 0n) {
      return NextResponse.json(
        { ok: false, error: "Transaction details did not match request" },
        { status: 422 }
      );
    }

    return NextResponse.json({
      ok: true,
      provider: "sushi",
      chainId,
      previewOnly: true,
      executionEnabled: false,
      router: j.tx.to,
      amountWei: amountWei.toString(),
      quote: {
        dstAmount: String(j.assumedAmountOut),
        gas: j.gasSpent ?? null,
        gasPrice: j.tx.gasPrice ?? null,
      },
      transactionDataReceived: true,
      transactionDetailsValidated: true,
      methodSelector: j.tx.data.slice(0, 10),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Sushi swap request failed" },
      { status: 502 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { parseUnits } from "viem";

const SUPPORTED_CHAINS = new Set([
  250, 42220, 42170, 534352, 5000, 81457, 2222
]);

export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const chainId = Number(p.get("chainId"));
    const src = p.get("src") || "";
    const dst = p.get("dst") || "";
    const amount = p.get("amount") || "";
    const decimals = Number(p.get("srcDecimals") ?? "-1");
    const bps = Number(p.get("slippageBps") ?? "50");

    if (!SUPPORTED_CHAINS.has(chainId)) {
      return NextResponse.json(
        { ok: false, error: "Unsupported Sushi chain" },
        { status: 400 }
      );
    }

    if (
      !/^0x[0-9a-fA-F]{40}$/.test(src) ||
      !/^0x[0-9a-fA-F]{40}$/.test(dst) ||
      src.toLowerCase() === dst.toLowerCase() ||
      !/^\d+(\.\d+)?$/.test(amount) ||
      amount.length > 100 ||
      !Number.isInteger(decimals) ||
      decimals < 0 || decimals > 36 ||
      !Number.isInteger(bps) || bps < 0 || bps > 10000 ||
      (amount.split(".")[1]?.length ?? 0) > decimals
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid quote parameters" },
        { status: 400 }
      );
    }

    const amountWei = parseUnits(amount, decimals);

    if (amountWei <= 0n) {
      return NextResponse.json(
        { ok: false, error: "Amount must be positive" },
        { status: 400 }
      );
    }

    const params = new URLSearchParams({
      tokenIn: src,
      tokenOut: dst,
      amount: amountWei.toString(),
      maxSlippage: String(bps / 10000),
    });

    const r = await fetch(
      `https://api.sushi.com/quote/v7/${chainId}?${params}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }
    );

    const j = await r.json();

    if (
      !r.ok ||
      j.status !== "Success" ||
      !/^[0-9]+$/.test(String(j.assumedAmountOut ?? "")) ||
      BigInt(j.assumedAmountOut) <= 0n
    ) {
      return NextResponse.json(
        { ok: false, error: "Sushi quote unavailable" },
        { status: r.ok ? 422 : r.status }
      );
    }

    return NextResponse.json({
      ok: true,
      provider: "sushi",
      chainId,
      src,
      dst,
      amountWei: amountWei.toString(),
      quote: {
        dstAmount: String(j.assumedAmountOut),
        gas: j.gasSpent ?? null,
        gasPrice: null,
        routeSummary: "SushiSwap Aggregator",
      },
      raw: j,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Sushi quote request failed" },
      { status: 502 }
    );
  }
}

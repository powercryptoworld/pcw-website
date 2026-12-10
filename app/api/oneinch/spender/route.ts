import { NextResponse } from "next/server";

// 1inch router (spender) address mapping.
// It's the same address on many EVM chains.
const ONEINCH_SPENDER_BY_CHAIN: Record<number, `0x${string}`> = {
  1:     "0x111111125421ca6dc452d289314280a0f8842a65", // Ethereum
  56:    "0x111111125421ca6dc452d289314280a0f8842a65", // BNB
  137:   "0x111111125421ca6dc452d289314280a0f8842a65", // Polygon
  43114: "0x111111125421ca6dc452d289314280a0f8842a65", // Avalanche
  100:   "0x111111125421ca6dc452d289314280a0f8842a65", // Gnosis
  42161: "0x111111125421ca6dc452d289314280a0f8842a65", // Arbitrum
  10:    "0x111111125421ca6dc452d289314280a0f8842a65", // Optimism
  8453:  "0x111111125421ca6dc452d289314280a0f8842a65", // Base
  324:   "0x6fd4383cb451173d5f9304f041c7bcbf27d561ff", // zkSync Era
  59144: "0x111111125421ca6dc452d289314280a0f8842a65", // Linea
};

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const chainId = Number(searchParams.get("chainId") || "1");
    const spender = ONEINCH_SPENDER_BY_CHAIN[chainId];

    if (!spender) {
      return NextResponse.json(
        { ok: false, error: `Unsupported chainId: ${chainId}` },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      chainId,
      spender,
      source: "static-map:1inch",
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Unhandled error" },
      { status: 500 }
    );
  }
}

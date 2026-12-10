import { NextRequest, NextResponse } from "next/server";
import { encodeFunctionData, erc20Abi, isAddress } from "viem";

const SUPPORTED_CHAINS = new Set([
  250, 42220, 42170, 534352, 5000, 81457, 2222
]);

const SPENDER =
  "0xac4c6e212a361c968f1725b4d055b47e63f80b75";

export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const chainId = Number(p.get("chainId"));
    const token = p.get("token") || "";
    const wallet = p.get("wallet") || "";
    const amount = p.get("amount") || "";

    if (
      !SUPPORTED_CHAINS.has(chainId) ||
      !isAddress(token) ||
      !isAddress(wallet) ||
      token.toLowerCase() === "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" ||
      token === "0x0000000000000000000000000000000000000000" ||
      !/^[0-9]+$/.test(amount) ||
      amount.length > 78 ||
      BigInt(amount) <= 0n ||
      BigInt(amount) >= 2n ** 256n - 1n
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid Sushi approval parameters" },
        { status: 400 }
      );
    }

    const data = encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [SPENDER, BigInt(amount)],
    });

    return NextResponse.json({
      ok: true,
      provider: "sushi",
      chainId,
      spender: SPENDER,
      previewOnly: true,
      executionEnabled: false,
      tx: {
        to: token,
        data,
        value: "0",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Sushi approval preview failed" },
      { status: 500 }
    );
  }
}

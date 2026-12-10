import "server-only";
import { NextResponse } from "next/server";

const SUPPORTED_CHAINS = new Set([
  1, 56, 137, 43114, 100, 42161, 10, 8453, 324, 59144
]);

function pickChain(chainId: number) {
  return SUPPORTED_CHAINS.has(chainId)
    ? { base: `https://api.1inch.dev/swap/v6.0/${chainId}` }
    : null;
}

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const chainId = Number(u.searchParams.get("chainId") || "1");
    const token = u.searchParams.get("token") || "";   // ERC-20 address to approve (e.g., WETH)
    const wallet = u.searchParams.get("wallet") || ""; // required for 1inch context, but tx is generic

    if (!process.env.ONEINCH_API_KEY) {
      return NextResponse.json({ ok:false, error:"ONEINCH_API_KEY missing" }, { status:500 });
    }
    if (!chainId || !token || !wallet) {
      return NextResponse.json({ ok:false, error:"Missing chainId/token/wallet" }, { status:400 });
    }
    const cfg = pickChain(chainId);
    if (!cfg) return NextResponse.json({ ok:false, error:"Unsupported chain" }, { status:400 });

    const api = new URL(`${cfg.base}/approve/transaction`);
    api.searchParams.set("tokenAddress", token);
    const amount = u.searchParams.get("amount");

    if (!amount || !/^[0-9]+$/.test(amount) ||
        BigInt(amount) <= 0n || BigInt(amount) >= 2n ** 256n - 1n) {
      return NextResponse.json(
        { ok: false, error: "Valid exact approval amount required" },
        { status: 400 }
      );
    }

    api.searchParams.set("amount", amount);

    const expectedSpender = chainId === 324
      ? "0x6fd4383cb451173d5f9304f041c7bcbf27d561ff"
      : "0x111111125421ca6dc452d289314280a0f8842a65";


    const r = await fetch(api.toString(), {
      headers: { Authorization: `Bearer ${process.env.ONEINCH_API_KEY}` },
      cache: "no-store",
    });

    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = (j && (j.description || j.message || j.error)) || `HTTP ${r.status}`;
      return NextResponse.json({ ok:false, error:msg, raw:j }, { status:r.status });
    }

    const expectedData = "0x095ea7b3"
      + expectedSpender.slice(2).padStart(64, "0")
      + BigInt(amount).toString(16).padStart(64, "0");

    if (
      j?.to?.toLowerCase() !== token.toLowerCase() ||
      j?.data?.toLowerCase() !== expectedData ||
      BigInt(j?.value ?? "0") !== 0n
    ) {
      return NextResponse.json(
        { ok: false, error: "Unexpected approval transaction" },
        { status: 422 }
      );
    }

    // { to, data, value } for the approve tx
    return NextResponse.json({ ok:true, tx:j, source:"1inch:approve" });
  } catch (e:any) {
    return NextResponse.json({ ok:false, error:e?.message || "approve failed" }, { status:500 });
  }
}

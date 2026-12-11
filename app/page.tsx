"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import TokenRow from "@/components/swap/TokenRow";
import QuotePanel from "@/components/swap/QuotePanel";
import { ChainSelect } from "@/components/ChainSelect";
import InlineRowLogoInjector from "@/components/evm/InlineRowLogoInjector";
import { SolRowLogo } from "@/components/sol/SolRowLogo";
import { EVM_CHAINS } from "@/lib/chains";
import { normalizeList } from "@/lib/normalizeList";
import { useEvmQuote } from "@/hooks/useEvmQuote";

type Addr = `0x${string}`;
type TokenRef = { chainId: number; address: Addr; decimals: number; symbol?: string; name?: string; logoURI?: string };

// small utility (no classnames dep)
const cx = (...a: (string | undefined | false | null)[]) => a.filter(Boolean).join(" ");

const USDC_BY_CHAIN: Record<number, TokenRef> = {
  1:   { chainId: 1, address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6,  symbol: "USDC", name: "USD Coin" },
  56:  { chainId: 56, address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18, symbol: "USDC", name: "USD Coin" },
  137: { chainId: 137, address: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174", decimals: 6,  symbol: "USDC", name: "USD Coin" },
  8453:{ chainId: 8453,address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6,  symbol: "USDC", name: "USD Coin" },
  42161:{ chainId: 42161,address: "0xaf88d065e77c8C2239327C5EDb3A432268e5831", decimals: 6, symbol: "USDC", name: "USD Coin" },
  10:  { chainId: 10, address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", decimals: 6,  symbol: "USDC", name: "USD Coin" },
};

const WETH_MAINNET: TokenRef = {
  chainId: 1,
  address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  decimals: 18,
  symbol: "WETH",
  name: "Wrapped Ether",
};

function useDebounced<T>(value: T, ms = 180) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
function isEvmAddr(s: string) { return /^0x[a-fA-F0-9]{40}$/.test((s||"").trim()); }

// Token chip shown above rows — supports EVM or Solana preview
function TokenChip({
  family,
  chainId,
  address,
  symbol,
  name,
  logoURI,
  mint,
  onClear,
  className
}:{
  family:"evm"|"sol";
  chainId?: number;
  address?: string;
  symbol?: string;
  name?: string;
  logoURI?: string | null;
  mint?: string;
  onClear?: () => void;
  className?: string;
}) {
  return (
    <span className={cx("inline-flex items-center gap-2 px-2 py-1 rounded-lg border border-white/10 bg-white/5", className)}>
      {family === "evm" ? (
        <InlineRowLogoInjector
          address={(address || "") as any}
          chainId={chainId!}
          symbol={symbol}
          name={name}
          logoURI={logoURI || undefined}
          size={48}
        />
      ) : (
        <SolRowLogo mint={mint || ""} size={48} />
      )}
      <span className="text-xs font-medium">{symbol || (family==="sol" ? "SOL" : "TKN")}</span>
      {family === "sol" && <span className="text-[10px] px-1 py-0.5 rounded bg-yellow-500/20 border border-yellow-500/30">Solana preview</span>}
      {onClear && (
        <button onClick={onClear} title="Clear" className="text-[10px] px-1 rounded">×</button>
      )}
    </span>
  );
}

export default function Page() {
  // Background
  const HeroBg = (
    <div aria-hidden style={{
      position:"fixed", inset:0, zIndex:-6,
      backgroundImage:"url(/swap-hero.jpg)", backgroundSize:"cover",
      backgroundPosition:"center 55%", backgroundRepeat:"no-repeat",
      filter:"saturate(115%) brightness(0.95)", pointerEvents:"none"
    }}/>
  );
  const NeonOverlay = <div className="swap-vfx" aria-hidden />;

  // === Swap state (EVM) ===
  const [chainId, setChainId] = useState<number>(1);
  const [payToken, setPayToken] = useState<TokenRef>(WETH_MAINNET);
  const [receiveToken, setReceiveToken] = useState<TokenRef>(USDC_BY_CHAIN[1]);
  const [payAmount, setPayAmount] = useState<string>("0.00");
  const [receiveAmount, setReceiveAmount] = useState<string>("");
  const [mode, setMode] = useState<"pay" | "receive">("pay");

  const debouncedPay = useDebounced(payAmount);
  const debouncedReceive = useDebounced(receiveAmount);
  const src = mode === "pay" ? payToken : receiveToken;
  const dst = mode === "pay" ? receiveToken : payToken;
  const humanAmount = mode === "pay" ? debouncedPay : debouncedReceive;

  // === Picker (inside the card) ===
  const [picker, setPicker] = useState<"pay" | "receive" | null>("pay");
  const [family, setFamily] = useState<"evm" | "solana">("evm");
  const [selectedChainId, setSelectedChainId] = useState<number>(56);
  const [searchText, setSearchText] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // NEW: Solana preview (UI-only)
  const [solPay, setSolPay] = useState<any | null>(null);
  const [solReceive, setSolReceive] = useState<any | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  const doSearch = useCallback(async () => {
    const q = (searchText || "").trim();
    if (!q) { setResults([]); return; }
    setLoading(true);
    try {
      if (family === "solana") {
        const r = await fetch(`/api/sol-search?q=${encodeURIComponent(q)}`, { cache: "no-store" });
        const j = await r.json();
        setResults(normalizeList(j));
      } else {
        if (isEvmAddr(q)) {
          const r = await fetch(`/api/evm-search?q=${encodeURIComponent(q)}&chainId=${selectedChainId}`, { cache: "no-store" });
          const j = await r.json().catch(()=>null);
          setResults(normalizeList(j));
        } else {
          const r1 = await fetch(`/api/evm-search?q=${encodeURIComponent(q)}&chainId=${selectedChainId}`, { cache: "no-store" });
          const j1 = await r1.json().catch(()=>null);
          let items = normalizeList(j1);
          if (!items.length) {
            const r2 = await fetch(`/api/evm-search?q=${encodeURIComponent(q)}`, { cache: "no-store" }).catch(()=>null);
            const j2 = r2 ? await r2.json().catch(()=>null) : null;
            const items2 = normalizeList(j2);
            if (items2.length) items = items2.filter(Boolean);
          }
          setResults(items);
        }
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [searchText, family, selectedChainId]);

  // Autofocus the search when picker opens; clear results when toggling tabs/chain
  useEffect(() => {
    if (picker && searchRef.current) searchRef.current.focus();
    if (picker) setResults([]);
  }, [picker, family, selectedChainId]);

  // Close on ESC
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPicker(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const applyEvmSelection = (t: any) => {
    if (
      t.decimals == null ||
      !Number.isInteger(Number(t.decimals)) ||
      Number(t.decimals) < 0 ||
      Number(t.decimals) > 36
    ) {
      alert("Token decimals could not be verified. Please search again.");
      return;
    }

    const picked: TokenRef = {
      chainId: (t.chainId ?? selectedChainId) as number,
      address: t.address as Addr,
      decimals: Number(t.decimals),
      symbol: t.symbol || "TKN",
      name: t.name || "Token",
      logoURI: t.logoURI || null as any,
    };
    if (picker === "pay") {
      setPayToken(picked);
      if (picked.chainId !== chainId) setChainId(picked.chainId);
      setSolPay(null); // clear sol preview if any
    } else if (picker === "receive") {
      setReceiveToken(picked);
      if (picked.chainId !== chainId) setChainId(picked.chainId);
      setSolReceive(null); // clear sol preview if any
    }
    setPicker(null);
  };

  // NEW: Apply Solana preview (UI-only — does NOT affect EVM rows/quotes)
  const applySolPreview = (t: any) => {
    if (picker === "pay") setSolPay(t);
    if (picker === "receive") setSolReceive(t);
    setPicker(null);
  };

  // === Amount mirroring via useEvmQuote (Swap Lab parity) ===
  const q = useEvmQuote({
    chainId,
    src: { address: (src.address as Addr), decimals: src.decimals, symbol: src.symbol },
    dst: { address: (dst.address as Addr), decimals: dst.decimals, symbol: dst.symbol },
    amount: humanAmount || "0",
    slippageBps: 50,
    includeProtocols: true,
    gasSpeed: "fast",
  });

  useEffect(() => {
    const dstAmount = q?.data?.dstAmount ?? null;
    if (!dstAmount) return;
    const human = Number(dstAmount) / 10 ** (dst.decimals ?? 18);
    let out = human.toLocaleString(undefined, { maximumFractionDigits: Math.min(8, dst.decimals ?? 8) }).replace(/,/g,"");
    out = out.replace(/(\.\d*?[1-9])0+$/,"$1").replace(/\.0+$/,"").replace(/\.$/,"");
    if (mode === "pay") {
      if (out !== receiveAmount) setReceiveAmount(out);
    } else {
      if (out !== payAmount) setPayAmount(out);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.data?.dstAmount, mode, dst.decimals]);

  const flip = () => {
    setPayToken(receiveToken);
    setReceiveToken(payToken);
    setPayAmount(receiveAmount || "");
    setReceiveAmount(payAmount || "");
    // keep Solana previews with their rows
    const sp = solPay; const sr = solReceive;
    setSolPay(sr); setSolReceive(sp);
  };

  const solNotice = (solPay || solReceive) ? (
    <div className="mt-2 text-[11px] px-2 py-1 rounded border border-yellow-500/30 bg-yellow-500/10">
      Solana token selected in {solPay ? "Pay" : ""}{solPay && solReceive ? " & " : ""}{solReceive ? "Receive" : ""} — EVM quotes shown only. Solana swaps coming soon.
    </div>
  ) : null;

  return (
    <>
      {/* Background */}
      <div aria-hidden style={{
        position:"fixed", inset:0, zIndex:-6,
        backgroundImage:"url(/swap-hero.jpg)", backgroundSize:"cover",
        backgroundPosition:"center 55%", backgroundRepeat:"no-repeat",
        filter:"saturate(115%) brightness(0.95)", pointerEvents:"none"
      }}/>
      <div className="swap-vfx" aria-hidden />

      <div className="mx-auto max-w-3xl p-4">
        <div className="glass swapCard relative">
          <div className="flex items-center justify-between mb-1">
            <div className="hidden text-[11px] opacity-80">
              Network: <span className="font-mono">{EVM_CHAINS.find(c=>c.id===chainId)?.name || `chainId ${chainId}`}</span>
            </div>
            <div className="flex items-center gap-2"></div>
          </div>

          {/* You pay */}
          <div className="flex items-center justify-between mb-1"><div className="flex items-center gap-2 -mt-1"><button className="token-chip-btn chip-icon-only" onClick={()=>setPicker("pay")} title="Choose Pay token">{solPay ? (
              <TokenChip family="sol" symbol={solPay.symbol} name={solPay.name} mint={solPay.mint} onClear={()=>setSolPay(null)} />
            ) : (
              <TokenChip family="evm" chainId={payToken.chainId} address={payToken.address} symbol={payToken.symbol} name={payToken.name} logoURI={payToken.logoURI} />
            )}</button><button onClick={()=>setPicker("pay")} className="text-xs px-2 py-1 rounded pay-token-crystal">Pay token</button></div></div>

          <div className="flip-wrap">
            <TokenRow
              title=""
              variant="pay"
              token={{ ...payToken, chainId: payToken.chainId, symbol: payToken.symbol ?? "SRC" } as any}
              amount={payAmount}
              onAmount={(v: string) => { setMode("pay"); setPayAmount(v); }}
              onComputedBalance={() => {}}
              showMax
            />

            <button onClick={flip} className="flip-center" title="Flip tokens and amounts">⇄</button>

            <div className="hidden flex items-center justify-end my-1">
              <button onClick={() => setMode((m) => (m === "pay" ? "receive" : "pay"))} className="text-xs px-2 py-1 rounded pay-token-crystal" title={mode === "pay" ? "Switch: set output" : "Switch: set input"}>{mode === "pay" ? "⇄ Set output" : "⇄ Set input"}</button>
            </div>

            {/* You receive */}
            <div className="flex items-center justify-between mb-1"><div className="flex items-center gap-2 -mt-1"><button className="token-chip-btn chip-icon-only" onClick={()=>setPicker("receive")} title="Choose Receive token">{solReceive ? (
                <TokenChip family="sol" symbol={solReceive.symbol} name={solReceive.name} mint={solReceive.mint} onClear={()=>setSolReceive(null)} />
              ) : (
                <TokenChip family="evm" chainId={receiveToken.chainId} address={receiveToken.address} symbol={receiveToken.symbol} name={receiveToken.name} logoURI={receiveToken.logoURI} />
              )}</button><button onClick={()=>setPicker("receive")} className="text-xs px-2 py-1 rounded pay-token-crystal">Receive token</button></div></div>

            <TokenRow
              title=""
              variant="receive"
              token={{ ...receiveToken, chainId: receiveToken.chainId, symbol: receiveToken.symbol ?? "DST" } as any}
              amount={receiveAmount}
              onAmount={(v: string) => { setMode("receive"); setReceiveAmount(v); }}
              onComputedBalance={() => {}}
              showMax
            />
          </div>

          {solNotice}

          {/* Collapsible quote details (EVM) */}
          <div className="mt-2 rounded-xl border border-white/10 bg-white/5 overflow-hidden">
            <div className="px-3 pt-6 pb-6">
              <QuotePanel
                chainId={chainId}
                src={payToken as any}
                dst={receiveToken as any}
                amount={payAmount}
                defaultSlippageBps={50}
              />
            </div>
          </div>

          {/* Picker Overlay + Centered Tray */}
          {picker && (
            <>
              {/* dim backdrop */}
              <div
                className="absolute inset-0 z-20 bg-black/40 rounded-2xl"
                onClick={()=>setPicker(null)}
                aria-hidden
              />
              {/* tray */}
              <div
                className="absolute left-1/2 top-3 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-xl rounded-2xl border border-white/15 bg-black/70 backdrop-blur p-3 shadow-2xl"
                role="dialog"
                aria-modal="true"
              >
                <div className="flex items-center gap-2">
                  <div className="flex gap-2">
                    <button onClick={()=>setFamily("evm")} onMouseEnter={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(200,240,255,1), inset 0 0 28px rgba(140,220,255,1), inset 0 0 52px rgba(180,120,255,0.9), 0 0 28px rgba(120,255,200,0.75), 0 0 54px rgba(160,120,255,0.55)"}} onMouseLeave={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(180,220,255,0.9), inset 0 0 22px rgba(120,200,255,0.9), inset 0 0 40px rgba(160,120,255,0.75), 0 0 18px rgba(120,255,200,0.45), 0 0 36px rgba(120,180,255,0.35)"}} style={{background:"linear-gradient(180deg, rgba(40,220,255,0.35), rgba(180,80,255,0.25), rgba(80,255,180,0.22))",color:"#f2ffff",boxShadow:"inset 0 0 0 1px rgba(180,220,255,0.9), inset 0 0 22px rgba(120,200,255,0.9), inset 0 0 40px rgba(160,120,255,0.75), 0 0 18px rgba(120,255,200,0.45), 0 0 36px rgba(120,180,255,0.35)"}} className="px-4 py-1.5 min-w-[120px] rounded-full text-sm font-semibold">EVM</button>
                    <button onClick={()=>setFamily("solana")} onMouseEnter={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(230,200,255,1), inset 0 0 28px rgba(200,140,255,1), inset 0 0 52px rgba(120,220,255,0.9), 0 0 28px rgba(140,255,200,0.75), 0 0 54px rgba(180,120,255,0.55)"}} onMouseLeave={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(220,200,255,0.9), inset 0 0 22px rgba(180,120,255,0.9), inset 0 0 40px rgba(120,220,255,0.75), 0 0 18px rgba(140,255,200,0.45), 0 0 36px rgba(160,120,255,0.35)"}} style={{background:"linear-gradient(180deg, rgba(40,220,255,0.35), rgba(180,80,255,0.25), rgba(80,255,180,0.22))",color:"#fff7ff",boxShadow:"inset 0 0 0 1px rgba(220,200,255,0.9), inset 0 0 22px rgba(180,120,255,0.9), inset 0 0 40px rgba(120,220,255,0.75), 0 0 18px rgba(140,255,200,0.45), 0 0 36px rgba(160,120,255,0.35)"}} className="px-4 py-1.5 min-w-[120px] rounded-full text-sm font-semibold">Solana</button>
                  </div>
                  {family==="evm" && (
                    <div className="flex items-center gap-2">
                      <div onMouseEnter={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(180,220,255,0.9), inset 0 0 22px rgba(120,200,255,0.9), inset 0 0 40px rgba(160,120,255,0.75), 0 0 18px rgba(120,255,200,0.45), 0 0 36px rgba(120,180,255,0.35)"}} onMouseLeave={(e)=>{e.currentTarget.style.boxShadow="inset 0 0 0 1px rgba(140,180,220,0.6), inset 0 0 12px rgba(120,200,255,0.5)"}} style={{borderRadius:"9999px",background:"linear-gradient(180deg, rgba(40,220,255,0.25), rgba(180,80,255,0.22), rgba(80,255,180,0.2))",boxShadow:"inset 0 0 0 1px rgba(140,180,220,0.6), inset 0 0 12px rgba(120,200,255,0.5)"}} className="p-0.5 rounded-full"><ChainSelect value={selectedChainId} onChange={setSelectedChainId} /></div>
                    </div>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                  </div>
                </div>

                <div className="mt-2 flex gap-2">
                  <input
                    ref={searchRef}
                    className="flex-1 chain-pill px-3 py-2"
                    placeholder={family==="evm"?"0x… or symbol/name":"mint or symbol/name"}
                    value={searchText}
                    onChange={(e)=>setSearchText(e.target.value)}
                    onKeyDown={(e)=>{ if(e.key==="Enter") doSearch(); }}
                  />
                  <button className="search-pill" onClick={doSearch} disabled={loading}>{loading?"Searching…":"Search"}</button>
                </div>

                <div className="mt-3 space-y-2 max-h-72 overflow-auto pr-1">
                  {/* EVM results (selectable) */}
                  {family==="evm" && results.map((t: any, i: number)=>(
                    <button
                      key={`${t.address||i}-${t.chainId??selectedChainId}`}
                      onClick={()=>applyEvmSelection(t)}
                      className="w-full text-left p-3 search-result-pill"
                      title={`Apply to ${picker==="pay"?"Pay":"Receive"}`}
                    >
                      <div className="flex items-center gap-3">
                        <InlineRowLogoInjector
                          address={t.address}
                          chainId={t.chainId ?? selectedChainId}
                          symbol={t.symbol}
                          name={t.name}
                          logoURI={t.logoURI}
                          size={28}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">
                            {t.symbol || "UNKNOWN"} <span className="text-xs text-white/60">— {t.name || "Token"}</span>
                          </div>
                          <div className="text-xs text-white/60">
                            ChainId: {t.chainId ?? selectedChainId} &nbsp;•&nbsp; Network: {(EVM_CHAINS.find(c=>c.id===(t.chainId ?? selectedChainId))?.name) || "EVM"}
                          </div>
                        </div>
                        <code className="text-xs truncate max-w-[36ch]">{t.address}</code>
                      </div>
                    </button>
                  ))}

                  {/* Solana results (UI-only selectable preview) */}
                  {family==="solana" && results.map((t: any, i: number)=>(
                    <button
                      key={`${t.mint||i}`}
                      onClick={()=>applySolPreview(t)}
                      className="w-full text-left p-3 search-result-pill"
                      title={`Preview on ${picker==="pay"?"Pay":"Receive"}`}
                    >
                      <div className="flex items-center gap-3">
                        <SolRowLogo mint={t.mint} size={28} />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">
                            {t.symbol || "UNKNOWN"} <span className="text-xs text-white/60">— {t.name || "Token"}</span>
                          </div>
                          <div className="text-xs text-white/60">Solana • mint: <code className="opacity-80">{t.mint}</code></div>
                        </div>
                      </div>
                    </button>
                  ))}

                  {!loading && results.length===0 && (
                    <div className="text-sm opacity-70"></div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

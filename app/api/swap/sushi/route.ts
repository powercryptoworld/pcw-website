import { NextRequest, NextResponse } from "next/server";
import {
  parseUnits,
  parseAbi,
  decodeFunctionData,
  decodeFunctionResult,
  createPublicClient,
  http,
  keccak256,
  erc20Abi,
  type Address,
  type Hex,
} from "viem";

import {
  fantom, celo, arbitrumNova, scroll, mantle, kava
} from "viem/chains";

const EXECUTION_CHAINS = [
  fantom, celo, arbitrumNova, scroll, mantle, kava
];

const ROUTER_HASH_A =
  "0x09a33bedcf9669b6acb4e832804cfd8457d73b96074af0868a0085657633ed49";

const ROUTER_HASH_B =
  "0x0f03d21210d372bcd652717df8057c8bf40d1b4fcc4db49614de1e56be80db51";

const EXECUTOR_HASH =
  "0x3b63d5c4ef22be9d1b47f4203a290463f13e6281880bece6544b3c2f62d893e4";


const SWAP_ABI = parseAbi([
  "function snwap(address tokenIn, uint256 amountIn, address recipient, address tokenOut, uint256 amountOutMin, address executor, bytes executorData) payable returns (uint256)",
  "function snwapMultiple((address token, uint256 amountIn, address transferTo)[] inputTokens, (address token, address recipient, uint256 amountOutMin)[] outputTokens, (address executor, uint256 value, bytes data)[] executors) payable returns (uint256[])"
]);

const SUPPORTED_CHAINS = new Set([
  250, 42220, 42170, 534352, 5000, 81457, 2222
]);

const EXPECTED_ROUTER =
  "0xac4c6e212a361c968f1725b4d055b47e63f80b75";

const EXPECTED_EXECUTOR =
  "0xc10ee9031f2a0b84766a86b55a8d90f357910fb4";

const TEST_SENDER =
  "0x0000000000000000000000000000000000001234";

export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;

    const sender = p.get("from") || TEST_SENDER;

    if (
      !/^0x[0-9a-fA-F]{40}$/.test(sender) ||
      sender.toLowerCase() ===
        "0x0000000000000000000000000000000000000000"
    ) {
      return NextResponse.json(
        { ok: false, error: "Invalid wallet address" },
        { status: 400 }
      );
    }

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
      sender: sender,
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
      j.tx?.from?.toLowerCase() !== sender.toLowerCase() ||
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
        tokenOut, minOut, executor, executorData
      ] = decoded.args;

      valid =
        matches(tokenIn, src) &&
        matches(tokenOut, dst) &&
        matches(recipient, sender) &&
        inputAmount === amountWei &&
        matches(executor, EXPECTED_EXECUTOR) &&
        executorData.toLowerCase().startsWith("0x6be92b89") &&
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
        matches(outputs[0].recipient, sender) &&
        outputs[0].amountOutMin > 0n &&
        outputs[0].amountOutMin >= minimumOutput &&
        executors.length === 1 &&
        executors.every(e =>
          e.value === 0n &&
          matches(e.executor, EXPECTED_EXECUTOR) &&
          e.data.toLowerCase().startsWith("0x6be92b89")
        );
    }

    if (!valid || BigInt(j.tx.value ?? "0") !== 0n) {
      return NextResponse.json(
        { ok: false, error: "Transaction details did not match request" },
        { status: 422 }
      );
    }

    if (p.get("prepare") === "1") {
      const chain = EXECUTION_CHAINS.find(c => c.id === chainId);
      const requestedMin = p.get("minimumReceivedWei") || "";

      if (
        !chain ||
        !p.get("from") ||
        matches(sender, TEST_SENDER) ||
        !/^[0-9]+$/.test(requestedMin) ||
        requestedMin.length > 78 ||
        BigInt(requestedMin) <= 0n ||
        bps > 1000
      ) {
        return NextResponse.json({
          ok: false,
          error: "Execution preparation requirements not met"
        }, { status: 400 });
      }

      const client = createPublicClient({
        chain,
        transport: http(undefined, {
          timeout: 15000,
          retryCount: 0
        })
      });

      if (await client.getChainId() !== chainId) {
        throw new Error("Wrong blockchain");
      }

      const [routerCode, executorCode] = await Promise.all([
        client.getBytecode({ address: EXPECTED_ROUTER }),
        client.getBytecode({ address: EXPECTED_EXECUTOR })
      ]);

      const expectedRouterHash =
        [250, 42220, 2222].includes(chainId)
          ? ROUTER_HASH_A
          : ROUTER_HASH_B;

      if (
        !routerCode ||
        !executorCode ||
        keccak256(routerCode) !== expectedRouterHash ||
        keccak256(executorCode) !== EXECUTOR_HASH
      ) {
        return NextResponse.json({
          ok: false,
          error: "Execution contract verification failed"
        }, { status: 422 });
      }

      const minOut = decoded.functionName === "snwap"
        ? decoded.args[4]
        : decoded.args[1][0].amountOutMin;

      if (minOut < BigInt(requestedMin)) {
        return NextResponse.json({
          ok: false,
          error: "Price changed. Request a new quote."
        }, { status: 422 });
      }

      if (decoded.functionName === "snwapMultiple") {
        const transferTo = decoded.args[0][0].transferTo;

        let destinationVerified =
          matches(transferTo, EXPECTED_EXECUTOR);

        if (!destinationVerified && chainId === 42220) {
          const factory =
            "0x62d5b84bE28a183aBB507E125B384122D2C25fAE";

          const poolAbi = parseAbi([
            "function token0() view returns (address)",
            "function token1() view returns (address)",
            "function factory() view returns (address)"
          ]);

          const factoryAbi = parseAbi([
            "function getPair(address, address) view returns (address)"
          ]);

          const [token0, token1, poolFactory] =
            await Promise.all([
              client.readContract({
                address: transferTo,
                abi: poolAbi,
                functionName: "token0"
              }),
              client.readContract({
                address: transferTo,
                abi: poolAbi,
                functionName: "token1"
              }),
              client.readContract({
                address: transferTo,
                abi: poolAbi,
                functionName: "factory"
              })
            ]);

          if (
            matches(poolFactory, factory) &&
            (matches(token0, src) || matches(token1, src))
          ) {
            const registeredPair = await client.readContract({
              address: factory,
              abi: factoryAbi,
              functionName: "getPair",
              args: [token0, token1]
            });

            destinationVerified =
              matches(registeredPair, transferTo);
          }
        }

        if (!destinationVerified) {
          return NextResponse.json({
            ok: false,
            error: "Transfer destination requires independent verification"
          }, { status: 422 });
        }
      }

      const [balance, allowance, tokenDecimals] = await Promise.all([
        client.readContract({
          address: src as Address,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [sender as Address]
        }),
        client.readContract({
          address: src as Address,
          abi: erc20Abi,
          functionName: "allowance",
          args: [sender as Address, EXPECTED_ROUTER]
        }),
        client.readContract({
          address: src as Address,
          abi: erc20Abi,
          functionName: "decimals"
        })
      ]);

      if (Number(tokenDecimals) !== decimals) {
        return NextResponse.json({
          ok: false,
          error: "Token decimals mismatch"
        }, { status: 422 });
      }

      if (balance < amountWei) {
        return NextResponse.json({
          ok: false,
          error: "Insufficient token balance"
        }, { status: 409 });
      }

      if (allowance < amountWei) {
        return NextResponse.json({
          ok: false,
          error: "Token approval required"
        }, { status: 409 });
      }

      const simulation = await client.call({
        account: sender as Address,
        to: EXPECTED_ROUTER,
        data: j.tx.data as Hex,
        value: 0n
      });

      if (!simulation.data) {
        throw new Error("Simulation returned no data");
      }

      const simulatedOutput = decodeFunctionResult({
        abi: SWAP_ABI,
        functionName: decoded.functionName,
        data: simulation.data
      });

      const received = typeof simulatedOutput === "bigint"
        ? simulatedOutput
        : simulatedOutput[0];

      if (received == null || received < minOut) {
        throw new Error("Simulated output below minimum");
      }

      return NextResponse.json({
        ok: true,
        provider: "sushi",
        chainId,
        sender,
        simulationPassed: true,
        readyToSign: true,
        executionEnabled: false,
        simulatedOutput: received.toString(),
        tx: {
          to: EXPECTED_ROUTER,
          data: j.tx.data,
          value: "0"
        }
      });
    }

    return NextResponse.json({
      ok: true,
      provider: "sushi",
      chainId,
      sender,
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

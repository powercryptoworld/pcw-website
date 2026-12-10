'use client';

import { http, createConfig } from 'wagmi';
import {
  mainnet, bsc, polygon, base, arbitrum, optimism,
  avalanche, fantom, gnosis, celo, aurora,
  arbitrumNova, zkSync, linea, scroll, mantle,
  blast, zora, kava, moonbeam
} from 'wagmi/chains';
import { injected, walletConnect } from 'wagmi/connectors';
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient();

const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID || '';

export const chains = [
  mainnet, bsc, polygon, base, arbitrum, optimism,
  avalanche, fantom, gnosis, celo, aurora,
  arbitrumNova, zkSync, linea, scroll, mantle,
  blast, zora, kava, moonbeam
] as const;

const transports = Object.fromEntries(
  chains.map(chain => [
    chain.id,
    chain.id === 81457
      ? http("https://81457.rpc.thirdweb.com")
      : http()
  ])
) as Record<
  (typeof chains)[number]["id"],
  ReturnType<typeof http>
>;

export const wagmiConfig = createConfig({
  chains,
  transports,
  connectors: [
    injected(),
    walletConnect({ projectId, showQrModal: false }),
  ],
});

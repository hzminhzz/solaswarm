"use client";

import {
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  type TransactionSendingSigner,
} from "@solana/kit";

const base64Encoder = getBase64Encoder();
const base58Decoder = getBase58Decoder();
const transactionDecoder = getTransactionDecoder();

export const SOLANA_MAINNET_CHAIN = "solana:mainnet" as const;

export interface SignAndSendResult {
  signature: string;
}

/**
 * Decodes a base64-encoded wire Solana transaction via @solana/kit and
 * delegates signing & broadcasting to a @wallet-ui/react TransactionSendingSigner.
 */
export async function signAndSendWithSigner(
  signer: TransactionSendingSigner,
  swapTransactionBase64: string,
): Promise<SignAndSendResult> {
  const trimmed = swapTransactionBase64?.trim() ?? "";
  if (trimmed.length === 0) {
    throw new Error("Missing serialized swap transaction payload.");
  }

  const encoded = base64Encoder.encode(trimmed);
  const bytes = new Uint8Array(encoded);
  const tx = transactionDecoder.decode(bytes);

  const [sigBytes] = await signer.signAndSendTransactions([tx]);
  if (!sigBytes || sigBytes.length === 0) {
    throw new Error("Wallet did not return a transaction signature.");
  }

  const signature = base58Decoder.decode(sigBytes);
  return { signature };
}

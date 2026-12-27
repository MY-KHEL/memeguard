import { verifySiws } from "@/lib/auth/siws";

/** Reuses the auth SIWS verifier for opt-in wallet↔X attribution challenges. */
export async function verifySiwsSignature(wallet: string, message: string, signature: string): Promise<boolean> {
  return verifySiws(wallet, message, signature);
}

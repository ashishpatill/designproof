import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { canonicalizeJcs, sha256Hex } from "@designproof/receipt";
import type { RulePackSignature } from "@designproof/schema";

/**
 * Ed25519 signing hooks for trusted replay / DesignBench reports.
 *
 * HONESTY: keys generated here are local test/operator keys. No signing key
 * ships inside the repository. In a trusted CI deployment the private key comes
 * from the CI secret store or a keyless OIDC/Sigstore flow, and the verifier
 * holds only the public key (or a configured external verifier hook).
 */

export interface Ed25519KeyPair {
  keyId: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

export function publicKeyDer(publicKeyPem: string): Buffer {
  const key = createPublicKey(publicKeyPem);
  return key.export({ type: "spki", format: "der" }) as Buffer;
}

/** Stable key id derived from the SPKI DER public key. */
export function keyIdFromPublicKey(publicKeyPem: string): string {
  return `ed25519:${sha256Hex(publicKeyDer(publicKeyPem).toString("base64url")).slice(0, 16)}`;
}

/** Derive the SPKI public key PEM from a private key PEM. */
export function publicKeyFromPrivate(privateKeyPem: string): string {
  return createPublicKey(privateKeyObject(privateKeyPem)).export({ type: "spki", format: "pem" }).toString();
}

export function generateEd25519KeyPair(): Ed25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return { keyId: keyIdFromPublicKey(publicKeyPem), publicKeyPem, privateKeyPem };
}

function privateKeyObject(privateKeyPem: string): KeyObject {
  return createPrivateKey(privateKeyPem);
}

export function privateKeyMatchesPublic(privateKeyPem: string, publicKeyPem: string): boolean {
  try {
    const derived = createPublicKey(privateKeyObject(privateKeyPem)).export({ type: "spki", format: "pem" }).toString();
    const expected = createPublicKey(publicKeyPem).export({ type: "spki", format: "pem" }).toString();
    return derived === expected;
  } catch {
    return false;
  }
}

/** Sign arbitrary bytes with Ed25519, returning base64url text. */
export function signBytesEd25519(payload: Buffer | string, privateKeyPem: string): string {
  const data = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  return cryptoSign(null, data, privateKeyObject(privateKeyPem)).toString("base64url");
}

export function verifyBytesEd25519(payload: Buffer | string, signatureB64: string, publicKeyPem: string): boolean {
  try {
    const data = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
    const sig = Buffer.from(signatureB64, "base64url");
    if (sig.length !== 64) return false;
    return cryptoVerify(null, data, createPublicKey(publicKeyPem), sig);
  } catch {
    return false;
  }
}

/** Sign the JCS-canonical JSON of `statement` (detached EdDSA signature). */
export function signCanonicalStatement(
  statement: unknown,
  privateKeyPem: string,
  keyId?: string,
): RulePackSignature {
  const payload = canonicalizeJcs(statement);
  const resolvedKeyId = keyId ?? keyIdFromPublicKey(
    createPublicKey(privateKeyObject(privateKeyPem)).export({ type: "spki", format: "pem" }).toString(),
  );
  return {
    algorithm: "EdDSA",
    keyId: resolvedKeyId,
    value: signBytesEd25519(payload, privateKeyPem),
  };
}

export function verifyCanonicalStatement(
  statement: unknown,
  signature: RulePackSignature,
  publicKeys: string | Record<string, string>,
): boolean {
  if (signature.algorithm !== "EdDSA") return false;
  const pem = typeof publicKeys === "string" ? publicKeys : publicKeys[signature.keyId];
  if (!pem) return false;
  const derivedId = keyIdFromPublicKey(pem);
  if (typeof publicKeys !== "string" && signature.keyId !== derivedId) return false;
  return verifyBytesEd25519(canonicalizeJcs(statement), signature.value, pem);
}

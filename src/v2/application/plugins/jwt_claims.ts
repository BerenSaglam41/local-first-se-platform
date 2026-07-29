import * as fs from 'fs';

/**
 * Decodes a JWT's payload segment only — never verifies the signature (no secret/public key
 * involved) and never touches the token's own secret material. This is exactly what a client
 * does to read its own already-issued token's public claims (e.g. "which email is this token
 * for") without a network round-trip; it's not an attempt to forge or bypass anything.
 */
export function decodeJwtPayload(token: string): Record<string, any> | undefined {
  const parts = token.split('.');
  if (parts.length < 2) return undefined;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Reads a real email claim out of a stored id_token, given the JSON file path and the dot-path
 *  to the id_token string within it (e.g. "tokens.id_token" for Codex, "id_token" for Antigravity). */
export function readEmailFromIdTokenFile(filePath: string, idTokenPath: string[]): string | undefined {
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return undefined;
  }
  let idToken: unknown = parsed;
  for (const key of idTokenPath) {
    if (!idToken || typeof idToken !== 'object') return undefined;
    idToken = (idToken as Record<string, unknown>)[key];
  }
  if (typeof idToken !== 'string') return undefined;
  const claims = decodeJwtPayload(idToken);
  return typeof claims?.email === 'string' ? claims.email : undefined;
}

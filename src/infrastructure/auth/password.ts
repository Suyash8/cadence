import { hash, verify, type Algorithm, type Options } from "@node-rs/argon2";

/**
 * OWASP-minimum Argon2id parameters: m=19456 KiB (19 MiB), t=2, p=1.
 * Algorithm value 2 corresponds to Algorithm.Argon2id (const enum safe under isolatedModules).
 */
export const ARGON2_OPTIONS: Options = {
  algorithm: 2 as Algorithm,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

// Static precomputed Argon2id hash (no cold-start hashing timing skew on unknown/duplicate email paths).
const STATIC_DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$nK8mh1TkHwclKE5IdVZ/8A$DcUQWrRXsoReCJdeW2zy4xm0oC/AcJP14c93zzven8s";

export async function hashPassword(plainPassword: string): Promise<string> {
  return hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, plainPassword, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  await verifyPassword(STATIC_DUMMY_HASH, plainPassword);
}

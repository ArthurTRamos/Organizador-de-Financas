import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { SignJWT, errors, jwtVerify } from 'jose';
import type { AccessTokens, Passwords } from './application.js';

export async function createPasswords(): Promise<Passwords> {
  const hashPassword = (password: string) => hash(password, {
    // The library defaults to Argon2id.
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  const dummyHash = await hashPassword(randomBytes(32).toString('base64url'));
  return {
    hash: hashPassword,
    async verify(passwordHash, password) {
      const matches = await verify(passwordHash ?? dummyHash, password);
      return Boolean(passwordHash) && matches;
    },
  };
}

export function createAccessTokens(secret: Uint8Array): AccessTokens {
  if (secret.length < 32) throw new Error('A chave JWT precisa ter pelo menos 32 bytes.');
  const issuer = 'clara-api';
  const audience = 'clara-web';
  const algorithm = 'HS256';

  return {
    sign: ({ id, userId, expiresAt }, now) => new SignJWT({})
      .setProtectedHeader({ alg: algorithm, typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(userId)
      .setJti(id)
      .setIssuedAt(now)
      .setExpirationTime(expiresAt)
      .sign(secret),
    async verify(token, now) {
      try {
        const { payload } = await jwtVerify(token, secret, {
          algorithms: [algorithm],
          issuer,
          audience,
          typ: 'JWT',
          requiredClaims: ['sub', 'jti', 'exp', 'iat'],
          currentDate: new Date(now * 1000),
        });
        if (!payload.sub || !payload.jti) return undefined;
        return { id: payload.jti, userId: payload.sub };
      } catch (error) {
        if (error instanceof errors.JOSEError) return undefined;
        throw error;
      }
    },
  };
}

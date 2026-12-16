/**
 * Propósito: Gera e verifica hashes de senha e tokens de sessão.
 * Fluxo: Nos adaptadores de autenticação, implementa as portas de senha e token usadas pelos casos de uso.
 */

import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { SignJWT, errors, jwtVerify } from 'jose';
import type { AccessTokens, Passwords } from './application.js';

/**
 * Configura a geração e a verificação de hashes com Argon2id.
 * @returns Porta de senhas que também realiza uma verificação quando a conta não existe.
 */
export async function createPasswords(): Promise<Passwords> {
  const hashPassword = (password: string) => hash(password, {
    // A biblioteca usa Argon2id por padrão.
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
  // O hash substituto evita que uma conta ausente pule o custo da verificação.
  const dummyHash = await hashPassword(randomBytes(32).toString('base64url'));
  return {
    hash: hashPassword,
    async verify(passwordHash, password) {
      const matches = await verify(passwordHash ?? dummyHash, password);
      return Boolean(passwordHash) && matches;
    },
  };
}

/**
 * Cria o adaptador que assina e valida JWTs de sessão.
 * @param secret Chave de assinatura com pelo menos 32 bytes.
 * @returns Porta de tokens que identifica a sessão e o usuário de um JWT válido.
 * @throws {Error} Se a chave não atingir o tamanho mínimo.
 */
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

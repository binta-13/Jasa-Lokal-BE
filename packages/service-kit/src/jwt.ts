import { createHmac, timingSafeEqual } from "node:crypto";

export type UserRole = "USER" | "ADMIN";

export type Claims = {
  sub: string;
  role: UserRole;
  exp: number;
  iat?: number;
};

type JwtHeader = {
  alg?: unknown;
  typ?: unknown;
};

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function decodeJson(value: string): unknown {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function isClaims(value: unknown): value is Claims {
  if (!value || typeof value !== "object") return false;
  const claims = value as Record<string, unknown>;
  return (
    typeof claims.sub === "string" &&
    claims.sub.length > 0 &&
    (claims.role === "USER" || claims.role === "ADMIN") &&
    typeof claims.exp === "number" &&
    Number.isInteger(claims.exp) &&
    (claims.iat === undefined || (typeof claims.iat === "number" && Number.isInteger(claims.iat)))
  );
}

/**
 * Sign an HS256 access token. The header is fixed to `alg=HS256, typ=JWT` and
 * is validated by consumers so that algorithms such as `none` or unexpected
 * token types can never be accepted.
 */
export function signAccessToken(claims: Claims, secret: string): string {
  const input = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}`;
  return `${input}.${createHmac("sha256", secret).update(input).digest("base64url")}`;
}

export function verifyAccessToken(token: string, secret: string): Claims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const decodedHeader = decodeJson(header) as JwtHeader | null;
  if (!decodedHeader || decodedHeader.alg !== "HS256" || decodedHeader.typ !== "JWT") {
    return null;
  }

  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  const claims = decodeJson(payload);
  if (!isClaims(claims)) return null;

  const now = Math.floor(Date.now() / 1000);
  if (claims.exp <= now) return null;

  // Reject tokens issued in the future (allow a small clock skew).
  if (claims.iat !== undefined && claims.iat > now + 60) return null;

  return claims;
}

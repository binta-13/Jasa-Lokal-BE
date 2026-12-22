import type { FastifyReply } from "fastify";
import type { CookieSerializeOptions } from "@fastify/cookie";

// Nama cookie juga dipakai service lain (provider-service) untuk membaca access token.
export const ACCESS_COOKIE = "jk_access_token";
export const REFRESH_COOKIE = "jk_refresh_token";

type SameSite = "lax" | "strict" | "none";
const sameSite = (process.env.COOKIE_SAMESITE || "lax").toLowerCase() as SameSite;
if (!["lax", "strict", "none"].includes(sameSite))
  throw new Error(`COOKIE_SAMESITE tidak valid: ${sameSite}`);

const secure = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === "true"
  : process.env.NODE_ENV === "production";
if (sameSite === "none" && !secure)
  throw new Error("COOKIE_SAMESITE=none wajib COOKIE_SECURE=true");

const base: CookieSerializeOptions = {
  httpOnly: true,
  secure,
  sameSite,
  domain: process.env.COOKIE_DOMAIN || undefined,
};
const accessOptions: CookieSerializeOptions = { ...base, path: "/" };
// Refresh token hanya dikirim browser ke endpoint auth (path publik lewat gateway).
const refreshOptions: CookieSerializeOptions = {
  ...base,
  path: process.env.REFRESH_COOKIE_PATH || "/api/v1/auth",
};

export function setAuthCookies(
  reply: FastifyReply,
  session: { accessToken: string; accessTtl: number; refreshToken: string; refreshTtl: number },
) {
  reply.setCookie(ACCESS_COOKIE, session.accessToken, {
    ...accessOptions,
    maxAge: session.accessTtl,
  });
  reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
    ...refreshOptions,
    maxAge: session.refreshTtl,
  });
}

export function clearAuthCookies(reply: FastifyReply) {
  reply.clearCookie(ACCESS_COOKIE, accessOptions);
  reply.clearCookie(REFRESH_COOKIE, refreshOptions);
}

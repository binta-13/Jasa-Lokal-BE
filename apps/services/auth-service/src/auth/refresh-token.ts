import { createHash, randomBytes } from "node:crypto";

// Refresh token berupa string acak (opaque); yang disimpan di database hanya hash SHA-256-nya.
export const generateRefreshToken = () => randomBytes(32).toString("base64url");
export const hashRefreshToken = (token: string) => createHash("sha256").update(token).digest("hex");

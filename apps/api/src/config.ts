const port = Number.parseInt(process.env.PORT || "4000", 10);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT harus berupa angka antara 1 dan 65535");
}

export const config = {
  nodeEnv: process.env.NODE_ENV || "development",
  port,
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3000",
} as const;

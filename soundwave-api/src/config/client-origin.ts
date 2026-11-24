export function normalizeOrigin(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedClientOrigins(rawOrigins?: string): string[] {
  const allowed = new Set<string>();
  const isProduction = process.env.NODE_ENV === "production";
  const configuredOriginList = rawOrigins?.trim();

  if (isProduction && !configuredOriginList) {
    throw new Error("CLIENT_ORIGIN or CLIENT_ORIGINS must be set in production");
  }

  const configuredOrigins = (configuredOriginList ?? "http://localhost:5173,http://localhost:5174")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  for (const configuredOrigin of configuredOrigins) {
    const normalized = normalizeOrigin(configuredOrigin);
    if (normalized && (!isProduction || !isLoopbackOrigin(normalized))) {
      allowed.add(normalized);
    }
  }

  if (!isProduction) {
    for (const fallbackOrigin of [
      "http://localhost:5173",
      "http://localhost:5174",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:5174",
    ]) {
      const normalized = normalizeOrigin(fallbackOrigin);
      if (normalized) {
        allowed.add(normalized);
      }
    }
  }

  if (isProduction && allowed.size === 0) {
    throw new Error("Production client origins must include at least one non-localhost origin");
  }

  return [...allowed];
}

export function getPrimaryClientOrigin(rawOrigins?: string): string {
  const primaryOrigin = getAllowedClientOrigins(rawOrigins)[0];
  if (primaryOrigin) {
    return primaryOrigin;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("A production client origin must be configured");
  }
  return "http://localhost:5173";
}

export function isAllowedClientOrigin(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) {
    return true;
  }

  return allowedOrigins.includes(origin);
}

function isLoopbackOrigin(origin: string) {
  const hostname = new URL(origin).hostname.toLowerCase();
  return hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "::1" ||
    hostname === "0.0.0.0" ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

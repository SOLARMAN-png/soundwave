export interface GoogleOAuthConfiguration {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

let cachedConfiguration: GoogleOAuthConfiguration | null | undefined;

export function getGoogleOAuthConfiguration(): GoogleOAuthConfiguration | null {
  if (cachedConfiguration !== undefined) return cachedConfiguration;

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!clientId && !clientSecret && !redirectUri) {
    cachedConfiguration = null;
    return cachedConfiguration;
  }
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI must all be set");
  }

  let parsedRedirectUri: URL;
  try {
    parsedRedirectUri = new URL(redirectUri);
  } catch {
    throw new Error("GOOGLE_REDIRECT_URI must be a valid URL");
  }
  if (
    (parsedRedirectUri.protocol !== "http:" && parsedRedirectUri.protocol !== "https:") ||
    parsedRedirectUri.pathname !== "/api/auth/google/callback" ||
    parsedRedirectUri.search ||
    parsedRedirectUri.hash ||
    (process.env.NODE_ENV === "production" && parsedRedirectUri.protocol !== "https:")
  ) {
    throw new Error(
      "GOOGLE_REDIRECT_URI must be the callback URL and use HTTPS in production",
    );
  }

  cachedConfiguration = { clientId, clientSecret, redirectUri: parsedRedirectUri.toString() };
  return cachedConfiguration;
}

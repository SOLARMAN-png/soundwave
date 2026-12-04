import type { RequestHandler } from "express";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { getPrimaryClientOrigin } from "../../config/client-origin.js";
import { getGoogleOAuthConfiguration } from "../../config/google-oauth.js";
import {
  loginSchema,
  onboardingPreferencesSchema,
  profileUpdateSchema,
  registerSchema,
  resendVerificationSchema,
  verifyEmailSchema,
} from "./auth.validation.js";
import {
  authenticateGoogleUser,
  authenticateUser,
  createVerificationForPendingUser,
  createTokenPair,
  discardPendingRegistration,
  getOnboardingPreferences,
  InvalidOnboardingSelectionError,
  revokeRefreshToken,
  rotateRefreshToken,
  registerUserForEmailVerification,
  saveOnboardingPreferences,
  updateUserAvatar,
  updateUserProfile,
  verifyEmailAddress,
} from "./auth.service.js";
import {
  ACCESS_COOKIE_NAME,
  getAuthCookieMaxAge,
  getAuthCookieOptions,
  LEGACY_SESSION_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from "./auth.middleware.js";
import { getAuthConfiguration } from "../../config/auth.js";
import { sendVerificationEmail } from "../../config/email.js";
import { createCsrfToken, CSRF_COOKIE_NAME } from "../../middleware/csrf.js";
import { uploadImage } from "../../config/cloudinary.js";

const GOOGLE_OAUTH_STATE_COOKIE = "soundwave_google_state";
const GOOGLE_OAUTH_VERIFIER_COOKIE = "soundwave_google_verifier";
const GOOGLE_OAUTH_TTL_MS = 10 * 60 * 1000;
const googleJwks = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);

function reportValidationError(
  error: z.ZodError,
  response: Parameters<RequestHandler>[1],
) {
  response.status(400).json({
    error: "Invalid request body",
    details: error.issues.map(({ path, message }) => ({ path, message })),
  });
}

function isDuplicateKeyError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function setAuthCookies(
  response: Parameters<RequestHandler>[1],
  tokens: {
    accessToken: string;
    refreshToken: string;
    accessExpiresAt: Date;
    refreshExpiresAt: Date;
  },
) {
  response.clearCookie(LEGACY_SESSION_COOKIE_NAME, getAuthCookieOptions());
  response.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
    ...getAuthCookieOptions(),
    maxAge: getAuthCookieMaxAge(tokens.accessExpiresAt),
    expires: tokens.accessExpiresAt,
  });
  response.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...getAuthCookieOptions(),
    maxAge: getAuthCookieMaxAge(tokens.refreshExpiresAt),
    expires: tokens.refreshExpiresAt,
  });
}

function clearAuthCookies(response: Parameters<RequestHandler>[1]) {
  response.clearCookie(ACCESS_COOKIE_NAME, getAuthCookieOptions());
  response.clearCookie(REFRESH_COOKIE_NAME, getAuthCookieOptions());
  response.clearCookie(LEGACY_SESSION_COOKIE_NAME, getAuthCookieOptions());
  response.clearCookie(CSRF_COOKIE_NAME, { ...getAuthCookieOptions(), httpOnly: false });
}

function googleOAuthCookieOptions() {
  return { ...getAuthCookieOptions(), sameSite: "lax" as const, maxAge: GOOGLE_OAUTH_TTL_MS };
}

function clearGoogleOAuthCookies(response: Parameters<RequestHandler>[1]) {
  response.clearCookie(GOOGLE_OAUTH_STATE_COOKIE, getAuthCookieOptions());
  response.clearCookie(GOOGLE_OAUTH_VERIFIER_COOKIE, getAuthCookieOptions());
}

function googleOAuthFailureUrl() {
  return new URL("/signup?google=failed", getPrimaryClientOrigin(
    process.env.CLIENT_ORIGINS ?? process.env.CLIENT_ORIGIN,
  )).toString();
}

function safeEqual(first: string, second: string) {
  const firstBuffer = Buffer.from(first);
  const secondBuffer = Buffer.from(second);
  return firstBuffer.length === secondBuffer.length && timingSafeEqual(firstBuffer, secondBuffer);
}

export const startGoogleOAuth: RequestHandler = (_request, response) => {
  const configuration = getGoogleOAuthConfiguration();
  if (!configuration) {
    response.status(503).json({ error: "Google sign-up is not configured" });
    return;
  }

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  response.cookie(GOOGLE_OAUTH_STATE_COOKIE, state, googleOAuthCookieOptions());
  response.cookie(GOOGLE_OAUTH_VERIFIER_COOKIE, verifier, googleOAuthCookieOptions());

  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.search = new URLSearchParams({
    client_id: configuration.clientId,
    redirect_uri: configuration.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  response.set("Cache-Control", "no-store");
  response.redirect(302, authorizationUrl.toString());
};

export const completeGoogleOAuth: RequestHandler = async (request, response) => {
  const configuration = getGoogleOAuthConfiguration();
  const state: unknown = request.query.state;
  const code: unknown = request.query.code;
  const stateCookie: unknown = request.cookies?.[GOOGLE_OAUTH_STATE_COOKIE];
  const verifier: unknown = request.cookies?.[GOOGLE_OAUTH_VERIFIER_COOKIE];

  clearGoogleOAuthCookies(response);
  if (
    !configuration ||
    typeof state !== "string" ||
    typeof stateCookie !== "string" ||
    !safeEqual(state, stateCookie) ||
    typeof code !== "string" ||
    !code ||
    typeof verifier !== "string"
  ) {
    response.redirect(302, googleOAuthFailureUrl());
    return;
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: configuration.clientId,
        client_secret: configuration.clientSecret,
        redirect_uri: configuration.redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    const tokenPayload: unknown = await tokenResponse.json();
    if (
      !tokenResponse.ok ||
      typeof tokenPayload !== "object" ||
      tokenPayload === null ||
      !("id_token" in tokenPayload) ||
      typeof tokenPayload.id_token !== "string"
    ) {
      throw new Error("Google authorization code exchange failed");
    }

    const { payload } = await jwtVerify(tokenPayload.id_token, googleJwks, {
      algorithms: ["RS256"],
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: configuration.clientId,
    });
    if (
      payload.email_verified !== true ||
      typeof payload.email !== "string" ||
      typeof payload.sub !== "string"
    ) {
      throw new Error("Google profile is missing verified account details");
    }

    const email = payload.email.trim().toLowerCase();
    if (!z.string().email().max(254).safeParse(email).success) {
      throw new Error("Google returned an invalid email address");
    }
    const displayName = (typeof payload.name === "string" ? payload.name.trim() : "")
      .slice(0, 80) || email.split("@")[0] || email;
    const avatarUrl = typeof payload.picture === "string" &&
      payload.picture.startsWith("https://")
      ? payload.picture
      : undefined;
    const authentication = await authenticateGoogleUser({
      email,
      displayName,
      ...(avatarUrl ? { avatarUrl } : {}),
    });
    if (!authentication) {
      response.redirect(302, googleOAuthFailureUrl());
      return;
    }

    const tokens = await createTokenPair(authentication.userId);
    setAuthCookies(response, tokens);
    const destination = authentication.user.onboardingCompleted ? "/home" : "/onboarding";
    response.redirect(302, new URL(destination, getPrimaryClientOrigin(
      process.env.CLIENT_ORIGINS ?? process.env.CLIENT_ORIGIN,
    )).toString());
  } catch (error: unknown) {
    console.error("Google OAuth callback failed", {
      message: error instanceof Error ? error.message : "Unknown error",
    });
    response.redirect(302, googleOAuthFailureUrl());
  }
};

export const getCsrfToken: RequestHandler = (_request, response) => {
  const csrfToken = createCsrfToken();
  const expiresAt = new Date(Date.now() + getAuthConfiguration().refreshTokenTtlSeconds * 1000);
  response.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...getAuthCookieOptions(),
    httpOnly: false,
    expires: expiresAt,
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
  response.set("Cache-Control", "no-store");
  response.status(200).json({ data: { csrfToken } });
};

export const register: RequestHandler = async (request, response) => {
  const parsed = registerSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  try {
    const { user, verificationToken } = await registerUserForEmailVerification(parsed.data);
    try {
      await sendVerificationEmail(user.email, user.displayName, verificationToken);
    } catch {
      await discardPendingRegistration(user.id);
      response.status(503).json({ error: "Verification email could not be sent. Please try again later." });
      return;
    }

    response.status(201).json({
      data: { email: user.email, verificationRequired: true },
    });
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      response.status(409).json({ error: "Email or username is already in use" });
      return;
    }

    throw error;
  }
};

export const resendVerification: RequestHandler = async (request, response) => {
  const parsed = resendVerificationSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  const verification = await createVerificationForPendingUser(parsed.data.email);
  if (verification) {
    try {
      await sendVerificationEmail(
        verification.email,
        verification.displayName,
        verification.verificationToken,
      );
    } catch (error: unknown) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : "UNKNOWN";
      console.error("Could not resend verification email", { code });
    }
  }

  response.status(202).json({
    data: { message: "If the account is awaiting verification, a new link will be sent." },
  });
};

export const verifyEmail: RequestHandler = async (request, response) => {
  const parsed = verifyEmailSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  const verification = await verifyEmailAddress(parsed.data.token);
  if (!verification) {
    response.status(400).json({ error: "Verification link is invalid, expired, or already used" });
    return;
  }

  setAuthCookies(response, verification.tokens);
  response.status(200).json({ data: verification.user });
};

export const login: RequestHandler = async (request, response) => {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  const authentication = await authenticateUser(parsed.data.email, parsed.data.password);
  if (authentication && "emailVerificationRequired" in authentication) {
    response.status(403).json({
      error: "Confirm your email using the link we sent before signing in.",
      code: "EMAIL_NOT_VERIFIED",
    });
    return;
  }
  if (!authentication) {
    response.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const tokens = await createTokenPair(authentication.userId);
  setAuthCookies(response, tokens);
  response.status(200).json({ data: authentication.user });
};

export const refresh: RequestHandler = async (request, response) => {
  const refreshToken: unknown = request.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof refreshToken !== "string" || !/^[a-f\d]{64}$/i.test(refreshToken)) {
    clearAuthCookies(response);
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  const tokens = await rotateRefreshToken(refreshToken);
  if (!tokens) {
    clearAuthCookies(response);
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  setAuthCookies(response, tokens);
  response.status(200).json({ data: tokens.user });
};

export const logout: RequestHandler = async (request, response) => {
  const token: unknown = request.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof token === "string" && /^[a-f\d]{64}$/i.test(token)) {
    await revokeRefreshToken(token);
  }

  clearAuthCookies(response);
  response.status(204).end();
};

export const getCurrentUser: RequestHandler = (request, response) => {
  response.status(200).json({ data: request.authenticatedUser });
};

export const updateCurrentUser: RequestHandler = async (request, response) => {
  const parsed = profileUpdateSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  const userId = request.authenticatedUser?.id;
  if (!userId) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const user = await updateUserProfile(userId, parsed.data);
    if (!user) {
      response.status(404).json({ error: "Active user not found" });
      return;
    }
    response.status(200).json({ data: user });
  } catch (error: unknown) {
    if (isDuplicateKeyError(error)) {
      response.status(409).json({ error: "Username is already in use" });
      return;
    }
    throw error;
  }
};

export const uploadCurrentUserAvatar: RequestHandler = async (request, response) => {
  if (!request.file) {
    response.status(400).json({ error: "Choose an image file" });
    return;
  }

  const userId = request.authenticatedUser?.id;
  if (!userId) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  const avatarUrl = await uploadImage(request.file.buffer, "soundwave/avatars");
  const user = await updateUserAvatar(userId, avatarUrl);
  if (!user) {
    response.status(404).json({ error: "Active user not found" });
    return;
  }

  response.status(201).json({ data: user });
};

export const getCurrentUserPreferences: RequestHandler = async (request, response) => {
  const userId = request.authenticatedUser?.id;
  if (!userId) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  const preferences = await getOnboardingPreferences(userId);
  if (!preferences) {
    response.status(404).json({ error: "Active user not found" });
    return;
  }

  response.status(200).json({ data: preferences });
};

export const saveCurrentUserPreferences: RequestHandler = async (request, response) => {
  const parsed = onboardingPreferencesSchema.safeParse(request.body);
  if (!parsed.success) {
    reportValidationError(parsed.error, response);
    return;
  }

  const userId = request.authenticatedUser?.id;
  if (!userId) {
    response.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const preferences = await saveOnboardingPreferences(userId, parsed.data);
    if (!preferences) {
      response.status(404).json({ error: "Active user not found" });
      return;
    }
    response.status(200).json({ data: preferences });
  } catch (error: unknown) {
    if (error instanceof InvalidOnboardingSelectionError) {
      response.status(422).json({ error: error.message });
      return;
    }
    throw error;
  }
};

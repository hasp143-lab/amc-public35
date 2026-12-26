import { onRequest } from "firebase-functions/v2/https";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import type { Request, Response } from "express";

if (getApps().length === 0) {
  initializeApp();
}

export const AUTHORIZED_ADMIN_UID = "VX25QiJsTyOdgqhjtdLeIlWQmDi2";
export const OFFICER_UID = "JSNHBxBRlxXWdQcdwYfctRF2du63";
export const OFFICER_EMAIL = "officer@amc-public35.local";

export interface SetOfficerPasswordRequestBody {
  password?: string;
}

/**
 * Core handler logic for setting/updating the shared Council Officer password.
 * Separated for direct unit testability and robust HTTP invocation.
 */
export async function handleSetOfficerPassword(
  req: Request,
  res: Response,
  authOverride?: {
    verifyIdToken: (token: string) => Promise<{ uid: string; email?: string }>;
    updateUser: (uid: string, properties: { password?: string }) => Promise<unknown>;
    getUser: (uid: string) => Promise<unknown>;
    createUser: (properties: { uid: string; email: string; password?: string }) => Promise<unknown>;
  }
): Promise<void> {
  // CORS preflight support
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed. Use POST." });
    return;
  }

  // 1. Extract Bearer token
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: Missing or malformed Bearer token" });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Unauthorized: Token string is empty" });
    return;
  }

  const authService = authOverride ?? getAuth();

  // 2. Verify token
  let decodedToken: { uid: string; email?: string };
  try {
    decodedToken = await authService.verifyIdToken(token);
  } catch (err: unknown) {
    res.status(401).json({
      error: "Unauthorized: Invalid or expired Firebase ID token",
      details: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  // 3. Verify exact Admin UID
  if (decodedToken.uid !== AUTHORIZED_ADMIN_UID) {
    res.status(403).json({
      error: "Forbidden: Only the Council Admin ('samantha') can manage the shared Officer account",
      callerUid: decodedToken.uid,
    });
    return;
  }

  // 4. Validate input password
  const { password } = (req.body || {}) as SetOfficerPasswordRequestBody;
  if (!password || typeof password !== "string" || password.length < 8) {
    res.status(400).json({
      error: "Bad Request: Password must be a string at least 8 characters long",
    });
    return;
  }

  // 5. Update or provision Officer password in Firebase Authentication
  try {
    try {
      await authService.getUser(OFFICER_UID);
      await authService.updateUser(OFFICER_UID, { password });
    } catch (notFoundError: unknown) {
      // If user does not exist yet, create with exact UID and email
      const isNotFound =
        (notFoundError as { code?: string })?.code === "auth/user-not-found";
      if (isNotFound) {
        await authService.createUser({
          uid: OFFICER_UID,
          email: OFFICER_EMAIL,
          password,
        });
      } else {
        throw notFoundError;
      }
    }

    res.status(200).json({
      success: true,
      message: "Council Officer password successfully updated.",
      officerUid: OFFICER_UID,
      officerEmail: OFFICER_EMAIL,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: "Internal Server Error: Failed to update Officer credentials",
      details: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * 2nd Generation Cloud Function: manageOfficerPassword
 * Region: us-central1 (or project default)
 */
export const manageOfficerPassword = onRequest(
  {
    cors: true,
    invoker: "public",
  },
  async (req, res) => {
    await handleSetOfficerPassword(req as unknown as Request, res as unknown as Response);
  }
);

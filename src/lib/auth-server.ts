import { and, eq, gt } from "drizzle-orm";
import { adminAuth } from "./firebase-admin.ts";
import { db } from "../db/index.ts";
import { getOrCreateUser } from "../db/readings.ts";
import { userSessions, users } from "../db/schema.ts";
import {
  hashSecretToken,
  isAllowedMutationOrigin,
  parseCookieHeader,
  verifySignedSessionToken,
} from "./security.ts";

export const SESSION_COOKIE_NAME = "mt_session";

export interface AuthenticatedContext {
  uid: string;
  email: string;
  userId: number;
  role: string;
  accountCode: string | null;
  fullName: string | null;
  emailVerified: boolean;
  sessionId?: number;
  authType: "session" | "firebase";
}

export async function verifyBearerRequest(req: Request): Promise<AuthenticatedContext | null> {
  if (!isAllowedMutationOrigin(req)) {
    return null;
  }

  const authHeader = req.headers.get("authorization");
  let token: string | null = null;
  let fromCookie = false;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.slice("Bearer ".length).trim();
  } else {
    token = parseCookieHeader(req.headers.get("cookie"), SESSION_COOKIE_NAME);
    fromCookie = Boolean(token);
  }

  if (!token) {
    return null;
  }

  // 1. Check MicroTrap signed session token
  const rawSessionToken = verifySignedSessionToken(token);
  if (rawSessionToken) {
    const tokenHash = hashSecretToken(rawSessionToken);
    const now = new Date();
    const rows = await db
      .select({
        sessionId: userSessions.id,
        userId: users.id,
        uid: users.uid,
        email: users.email,
        role: users.role,
        accountCode: users.accountCode,
        fullName: users.fullName,
        emailVerified: users.emailVerified,
        accountStatus: users.accountStatus,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(
        and(
          eq(userSessions.tokenHash, tokenHash),
          eq(userSessions.revoked, false),
          gt(userSessions.expiresAt, now),
        ),
      )
      .limit(1);

    const match = rows[0];
    if (!match || !match.emailVerified || match.accountStatus === "suspended") {
      return null;
    }

    // Update lastSeenAt asynchronously
    void db
      .update(userSessions)
      .set({ lastSeenAt: now })
      .where(eq(userSessions.id, match.sessionId))
      .catch(() => {});

    return {
      uid: match.uid,
      email: match.email,
      userId: match.userId,
      role: match.role,
      accountCode: match.accountCode,
      fullName: match.fullName,
      emailVerified: match.emailVerified,
      sessionId: match.sessionId,
      authType: "session",
    };
  }

  // If it came from our session cookie and wasn't a valid signed session token, reject
  if (fromCookie) {
    return null;
  }

  // 2. Otherwise verify Firebase ID Token (Google Sign-In)
  if (token.startsWith("mt.") || token.split(".").length !== 3) {
    return null;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const dbUser = await getOrCreateUser(decoded.uid, decoded.email ?? "", true);
    return {
      uid: dbUser.uid,
      email: dbUser.email,
      userId: dbUser.id,
      role: dbUser.role,
      accountCode: dbUser.accountCode,
      fullName: dbUser.fullName,
      emailVerified: dbUser.emailVerified,
      authType: "firebase",
    };
  } catch (error) {
    console.error("Error verifying authentication token:", error);
    return null;
  }
}

export function buildSessionCookie(token: string, maxAgeSeconds = 60 * 60 * 24 * 7): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
}

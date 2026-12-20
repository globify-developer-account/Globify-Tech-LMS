import "server-only";
import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Adapter } from "next-auth/adapters";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import Facebook from "next-auth/providers/facebook";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { cookies } from "next/headers";
import { prisma } from "@/server/db/prisma";
import { verifyPassword } from "./password";
import { authorizeOAuthSignIn, provenEmail } from "./oauth";
import { checkRateLimit } from "@/server/rate-limit";
import { createStudentAccount } from "@/server/services/users";
import { applyReferralAtSignup } from "@/server/services/referrals";
import { REFERRAL_COOKIE } from "@/lib/referrals";
import { audit } from "@/server/audit";
import { log } from "@/server/log";
import type { RoleKey } from "@/lib/rbac";

const ROLE_REFRESH_MS = 5 * 60 * 1000;
const MAX_FAILED_LOGINS = 10;
const LOCK_MINUTES = 15;

async function loadPrincipal(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
      sessionVersion: true,
      locale: true,
      avatar: { select: { url: true } },
      roles: { select: { role: { select: { key: true } }, campusId: true } },
    },
  });
  if (!user || user.status !== "ACTIVE") return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.avatar?.url ?? null,
    locale: user.locale,
    sessionVersion: user.sessionVersion,
    roles: user.roles.map((r) => r.role.key as RoleKey),
    campusId: user.roles.find((r) => r.campusId)?.campusId ?? null,
  };
}

const providers: NextAuthConfig["providers"] = [
  Credentials({
    name: "Email and password",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    async authorize(credentials, request) {
      const email = String(credentials?.email ?? "")
        .trim()
        .toLowerCase();
      const password = String(credentials?.password ?? "");
      if (!email || !password) return null;

      const ip = request?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
      const limit = await checkRateLimit(`signin:${ip}`, 10, 60);
      if (!limit.allowed) throw new Error("RATE_LIMITED");

      const user = await prisma.user.findUnique({
        where: { email },
        select: {
          id: true,
          passwordHash: true,
          status: true,
          failedLogins: true,
          lockedUntil: true,
        },
      });
      if (!user || !user.passwordHash) return null;
      if (user.status === "SUSPENDED") throw new Error("SUSPENDED");
      if (user.lockedUntil && user.lockedUntil > new Date()) throw new Error("LOCKED");

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        const failed = user.failedLogins + 1;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLogins: failed,
            lockedUntil: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
          },
        });
        return null;
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
      });
      const principal = await loadPrincipal(user.id);
      if (!principal) return null;
      return principal;
    },
  }),
];

/** OAuth providers with credentials configured, for the sign-in buttons. */
export const oauthProviders: Array<{ id: string; name: string }> = [];

if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  // Linking by email is on so that a student who already has an account can use Google for it.
  // The flag alone would link any matching address: authorizeOAuthSignIn (the signIn callback)
  // is what decides, and it must keep running before every Google sign-in.
  providers.push(Google({ allowDangerousEmailAccountLinking: true }));
  oauthProviders.push({ id: "google", name: "Google" });
}

if (process.env.AUTH_FACEBOOK_ID && process.env.AUTH_FACEBOOK_SECRET) {
  providers.push(Facebook({ allowDangerousEmailAccountLinking: false }));
  oauthProviders.push({ id: "facebook", name: "Facebook" });
}

/** Credits the friend whose /r/:code link brought this visitor here, as the email sign-up form does. */
async function applyReferralCookie(userId: string) {
  try {
    const store = await cookies();
    const code = store.get(REFERRAL_COOKIE)?.value;
    if (!code) return;
    await applyReferralAtSignup(userId, code);
    store.delete(REFERRAL_COOKIE);
  } catch (error) {
    log.warn("signup referral failed", { userId, error: (error as Error).message });
  }
}

const prismaAdapter = PrismaAdapter(prisma);
const adapter: Adapter = {
  ...prismaAdapter,
  // The stock adapter writes `image` and `emailVerified`, which our users table doesn't have.
  // Google and Facebook sign-ups get the same student setup as the email sign-up form. The
  // address starts unconfirmed; events.signIn confirms it when the provider proves it.
  async createUser(user) {
    const { user: created } = await createStudentAccount({ name: user.name?.trim() || user.email.split("@")[0]!, email: user.email });
    await applyReferralCookie(created.id);
    await audit({ actorId: created.id, actorRoles: ["STUDENT"], action: "auth.signup", entityType: "User", entityId: created.id });
    return { id: created.id, email: created.email, name: created.name, emailVerified: null };
  },
  // Signing in only needs to know which Google or Facebook identity belongs to which user,
  // so the provider's access and ID tokens are not kept.
  async linkAccount(account) {
    await prisma.account.create({ data: { userId: account.userId, type: account.type, provider: account.provider, providerAccountId: account.providerAccountId } });
  },
};

export const authConfig: NextAuthConfig = {
  adapter,
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: "/sign-in", error: "/sign-in", verifyRequest: "/verify-email" },
  trustHost: true,
  providers,
  callbacks: {
    async jwt({ token, user, account, trigger }) {
      if (user) {
        // Credentials sign-in hands over the principal from authorize(); OAuth hands over the bare adapter user.
        const p = account?.provider === "credentials" ? (user as unknown as Awaited<ReturnType<typeof loadPrincipal>>) : await loadPrincipal(user.id!);
        if (!p) return null;
        token.sub = p.id;
        token.roles = p.roles;
        token.campusId = p.campusId;
        token.sv = p.sessionVersion;
        token.locale = p.locale;
        token.rolesRefreshedAt = Date.now();
        token.picture = p.image;
        return token;
      }
      const stale = !token.rolesRefreshedAt || Date.now() - Number(token.rolesRefreshedAt) > ROLE_REFRESH_MS;
      if ((trigger === "update" || stale) && token.sub) {
        const fresh = await loadPrincipal(token.sub);
        if (!fresh || fresh.sessionVersion !== token.sv) {
          log.info("session invalidated", { userId: token.sub });
          return null;
        }
        token.roles = fresh.roles;
        token.campusId = fresh.campusId;
        token.locale = fresh.locale;
        token.name = fresh.name;
        token.picture = fresh.image;
        token.rolesRefreshedAt = Date.now();
      }
      return token;
    },
    async session({ session, token }) {
      if (token.sub) {
        session.user.id = token.sub;
        session.user.roles = (token.roles as RoleKey[]) ?? [];
        session.user.campusId = (token.campusId as string | null) ?? null;
        session.user.locale = (token.locale as string) ?? "en";
        session.user.image = (token.picture as string | null) ?? null;
      }
      return session;
    },
    async signIn({ user, account, profile }) {
      if (!account || account.provider === "credentials") return true;
      // A returning Google or Facebook user arrives as their database row; a first-time one as the provider's profile.
      return authorizeOAuthSignIn({ provider: account.provider, providerAccountId: account.providerAccountId, email: user.email, profile });
    },
  },
  events: {
    async signIn({ user, account, profile }) {
      log.info("auth.signIn", { userId: user.id, provider: account?.provider });
      if (!account || account.provider === "credentials" || !user.id) return;
      await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      // Google vouching for the account's own address counts as confirming it.
      if (user.email && provenEmail(account.provider, profile) === user.email.toLowerCase()) {
        await prisma.user.updateMany({ where: { id: user.id, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
      }
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);

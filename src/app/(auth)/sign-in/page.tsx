import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/auth-forms";
import { APP_SIGN_IN_COOKIE } from "@/server/auth/app-sign-in";
import { oauthProviders } from "@/server/auth/config";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  // A sign-in the mobile app started goes back to the app, also when it failed.
  if (error && (await cookies()).has(APP_SIGN_IN_COOKIE)) redirect(`/api/app-sign-in/complete?error=${encodeURIComponent(error)}`);
  const t = await getTranslations("auth");
  const labels = { signInTitle: t("signInTitle"), signInSubtitle: t("signInSubtitle"), email: t("email"), password: t("password"), rememberMe: t("rememberMe"), forgotPassword: t("forgotPassword"), signIn: t("signIn"), noAccount: t("noAccount"), signUp: t("signUp"), orDivider: t("orDivider"), termsNotice: t("termsNotice") };
  const oauth = oauthProviders.map((p) => ({ id: p.id, label: t("continueWith", { provider: p.name }) }));
  // Auth.js sends failed OAuth sign-ins back here with ?error=<type>.
  const oauthError = !error
    ? undefined
    : error === "OAuthAccountNotLinked"
      ? t("oauthAccountNotLinked")
      : error === "OAuthNoEmail"
        ? t("oauthNoEmail")
        : error === "AccessDenied"
          ? t("oauthDenied")
          : t("oauthFailed");
  return <SignInForm next={next} labels={labels} oauth={oauth} oauthError={oauthError} />;
}

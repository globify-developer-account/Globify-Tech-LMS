import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/auth-forms";
import { oauthProviders } from "@/server/auth/config";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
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

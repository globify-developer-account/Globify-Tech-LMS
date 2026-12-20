"use client";

import * as React from "react";
import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Eye, EyeOff, CheckCircle2 } from "lucide-react";
import { signInAction, signUpAction, requestPasswordResetAction, resetPasswordAction } from "@/server/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { Alert } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";

function PasswordInput(props: React.ComponentProps<typeof Input>) {
  const [show, setShow] = React.useState(false);
  return (
    <Input
      {...props}
      type={show ? "text" : "password"}
      trailing={
        <button type="button" onClick={() => setShow((s) => !s)} className="pointer-events-auto rounded p-0.5 text-fg-subtle hover:text-fg" aria-label={show ? "Hide password" : "Show password"}>
          {show ? <EyeOff /> : <Eye />}
        </button>
      }
    />
  );
}

export type OAuthOption = { id: string; label: string };

// Each provider's own mark, unaltered, as their sign-in branding rules ask.
const OAUTH_ICONS: Record<string, React.ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  ),
  facebook: (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <circle cx="12" cy="12" r="11" fill="#fff" />
      <path fill="#0866FF" d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z" />
    </svg>
  ),
};

/** The quick way in, above the form: one button per configured provider, then "or". */
function OAuthButtons({ options, next, labels }: { options: OAuthOption[]; next?: string; labels: Record<string, string> }) {
  const [pending, setPending] = React.useState<string | null>(null);
  if (!options.length) return null;
  // With no `next`, land on /sign-in: the proxy forwards signed-in users to their role's home.
  const redirectTo = next && next.startsWith("/") && !next.startsWith("//") ? next : "/sign-in";
  return (
    <div className="flex flex-col gap-3">
      {options.map((o) => (
        <Button
          key={o.id}
          type="button"
          variant="secondary"
          size="lg"
          loading={pending === o.id}
          disabled={!!pending}
          onClick={() => {
            setPending(o.id);
            signIn(o.id, { redirectTo }).catch(() => setPending(null));
          }}
        >
          {pending === o.id ? null : OAUTH_ICONS[o.id]}
          {o.label}
        </Button>
      ))}
      <p className="text-center text-caption text-fg-subtle">{labels.termsNotice}</p>
      <div className="flex items-center gap-3 pt-2 text-caption text-fg-subtle">
        <span className="h-px flex-1 bg-border" aria-hidden />
        {labels.orDivider}
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>
    </div>
  );
}

export function SignInForm({ next, labels, oauth = [], oauthError }: { next?: string; labels: Record<string, string>; oauth?: OAuthOption[]; oauthError?: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(signInAction, null);
  React.useEffect(() => {
    if (state?.ok) {
      router.replace(state.data.redirectTo);
      router.refresh();
    }
  }, [state, router]);
  const errors = state && !state.ok ? state.error.fields : undefined;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1">
        <h1 className="text-h2">{labels.signInTitle}</h1>
        <p className="text-body-sm text-fg-muted">{labels.signInSubtitle}</p>
      </div>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {state && !state.ok && !errors ? <Alert variant="danger">{state.error.message}</Alert> : null}
      {!state && oauthError ? <Alert variant="danger">{oauthError}</Alert> : null}
      <OAuthButtons options={oauth} next={next} labels={labels} />
      <Field label={labels.email} htmlFor="email" error={errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required invalid={!!errors?.email} />
      </Field>
      <Field label={labels.password} htmlFor="password" error={errors?.password}>
        <PasswordInput id="password" name="password" autoComplete="current-password" required invalid={!!errors?.password} />
      </Field>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-body-sm text-fg-muted">
          <Checkbox name="remember" defaultChecked /> {labels.rememberMe}
        </label>
        <Link href="/forgot-password" className="text-body-sm text-accent hover:underline">
          {labels.forgotPassword}
        </Link>
      </div>
      <Button type="submit" size="lg" loading={pending || !!state?.ok}>
        {labels.signIn}
      </Button>
      <p className="text-center text-body-sm text-fg-muted">
        {labels.noAccount}{" "}
        <Link href={`/sign-up${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-accent hover:underline">
          {labels.signUp}
        </Link>
      </p>
    </form>
  );
}

export function SignUpForm({ next, labels, oauth = [] }: { next?: string; labels: Record<string, string>; oauth?: OAuthOption[] }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(signUpAction, null);
  React.useEffect(() => {
    if (state?.ok) {
      router.replace(next && next.startsWith("/") ? next : state.data.redirectTo);
      router.refresh();
    }
  }, [state, router, next]);
  const errors = state && !state.ok ? state.error.fields : undefined;
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1">
        <h1 className="text-h2">{labels.signUpTitle}</h1>
        <p className="text-body-sm text-fg-muted">{labels.signUpSubtitle}</p>
      </div>
      {state && !state.ok && !errors ? <Alert variant="danger">{state.error.message}</Alert> : null}
      <OAuthButtons options={oauth} next={next} labels={labels} />
      <Field label={labels.fullName} htmlFor="name" error={errors?.name}>
        <Input id="name" name="name" autoComplete="name" required invalid={!!errors?.name} />
      </Field>
      <Field label={labels.email} htmlFor="email" error={errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required invalid={!!errors?.email} />
      </Field>
      <Field label={labels.phone} htmlFor="phone" error={errors?.phone}>
        <Input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="03xx xxxxxxx" invalid={!!errors?.phone} />
      </Field>
      <Field label={labels.password} htmlFor="password" error={errors?.password} hint={labels.passwordHint}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required invalid={!!errors?.password} />
      </Field>
      <Field label={labels.confirmPassword} htmlFor="confirmPassword" error={errors?.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required invalid={!!errors?.confirmPassword} />
      </Field>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-body-sm text-fg-muted">
          <Checkbox name="acceptTerms" className="mt-0.5" /> <span>{labels.termsNotice}</span>
        </label>
        {errors?.acceptTerms ? <p className="text-body-sm text-danger">{errors.acceptTerms[0]}</p> : null}
      </div>
      <Button type="submit" size="lg" loading={pending || !!state?.ok}>
        {labels.signUp}
      </Button>
      <p className="text-center text-body-sm text-fg-muted">
        {labels.haveAccount}{" "}
        <Link href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-medium text-accent hover:underline">
          {labels.signIn}
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm({ labels }: { labels: Record<string, string> }) {
  const [state, action, pending] = useActionState(requestPasswordResetAction, null);
  const errors = state && !state.ok ? state.error.fields : undefined;
  if (state?.ok) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <CheckCircle2 className="size-10 text-success" />
        <h1 className="text-h3">{labels.resetTitle}</h1>
        <p className="text-body-sm text-fg-muted">{labels.resetSent}</p>
        <Button asChild variant="secondary" className="mt-2">
          <Link href="/sign-in">{labels.signIn}</Link>
        </Button>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-1">
        <h1 className="text-h2">{labels.resetTitle}</h1>
        <p className="text-body-sm text-fg-muted">{labels.resetSubtitle}</p>
      </div>
      {state && !state.ok && !errors ? <Alert variant="danger">{state.error.message}</Alert> : null}
      <Field label={labels.email} htmlFor="email" error={errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required invalid={!!errors?.email} />
      </Field>
      <Button type="submit" size="lg" loading={pending}>
        {labels.resetSend}
      </Button>
      <Link href="/sign-in" className="text-center text-body-sm text-accent hover:underline">
        {labels.signIn}
      </Link>
    </form>
  );
}

export function ResetPasswordForm({ token, labels }: { token: string; labels: Record<string, string> }) {
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  const errors = state && !state.ok ? state.error.fields : undefined;
  if (state?.ok) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <CheckCircle2 className="size-10 text-success" />
        <h1 className="text-h3">Password updated.</h1>
        <p className="text-body-sm text-fg-muted">You can sign in with your new password now.</p>
        <Button asChild className="mt-2">
          <Link href="/sign-in">{labels.signIn}</Link>
        </Button>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="token" value={token} />
      <div className="flex flex-col gap-1">
        <h1 className="text-h2">{labels.newPasswordTitle}</h1>
        <p className="text-body-sm text-fg-muted">{labels.passwordHint}</p>
      </div>
      {state && !state.ok && !errors ? <Alert variant="danger">{state.error.message}</Alert> : null}
      <Field label={labels.password} htmlFor="password" error={errors?.password}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required invalid={!!errors?.password} />
      </Field>
      <Field label={labels.confirmPassword} htmlFor="confirmPassword" error={errors?.confirmPassword}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required invalid={!!errors?.confirmPassword} />
      </Field>
      <Button type="submit" size="lg" loading={pending}>
        {labels.newPasswordSubmit}
      </Button>
    </form>
  );
}

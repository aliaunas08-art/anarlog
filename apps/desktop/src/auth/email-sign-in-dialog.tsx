import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@anlg/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@anlg/ui/components/ui/dialog";
import { Input } from "@anlg/ui/components/ui/input";
import { cn } from "@anlg/utils";

import { supabase } from "./client";

export type EmailAuthMode = "sign-in" | "sign-up";

export type EmailAuthOutcome = "signed-in" | "check-email";

const MIN_PASSWORD_LENGTH = 8;

/**
 * Signs in or creates an account against our own Supabase project, inside
 * the app. A successful sign-in fires Supabase's SIGNED_IN event, which the
 * AuthProvider picks up like any other session change.
 *
 * An account is only needed for Timbre AI (the proxy). Recording,
 * transcription and notes never need one.
 */
export async function submitEmailAuth(
  mode: EmailAuthMode,
  email: string,
  password: string,
): Promise<EmailAuthOutcome> {
  if (!supabase) throw new Error("Sign-in isn't configured in this build.");
  if (mode === "sign-in") {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return "signed-in";
  }
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  // With email confirmation on, sign-up returns no session until the link
  // in the email is opened.
  return data.session ? "signed-in" : "check-email";
}

function friendlyError(error: unknown, t: (s: TemplateStringsArray) => string) {
  const message = error instanceof Error ? error.message : "";
  if (/invalid login credentials/i.test(message)) {
    return t`That email and password don't match an account.`;
  }
  if (/email not confirmed/i.test(message)) {
    return t`Confirm your email first: open the link we sent you, then sign in.`;
  }
  if (/already registered|already been registered/i.test(message)) {
    return t`An account with this email already exists. Sign in instead.`;
  }
  if (/rate limit|too many/i.test(message)) {
    return t`Too many attempts. Wait a minute and try again.`;
  }
  if (/not configured/i.test(message)) {
    return t`Sign-in isn't available in this build.`;
  }
  return t`Couldn't reach the sign-in service. Check your connection and try again.`;
}

export function EmailSignInDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLingui();
  const [mode, setMode] = useState<EmailAuthMode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () => submitEmailAuth(mode, email.trim(), password),
    onSuccess: (outcome) => {
      setPassword("");
      if (outcome === "check-email") {
        setNotice(
          t`Account created. Open the confirmation link we emailed you, then sign in here.`,
        );
        setMode("sign-in");
        return;
      }
      setNotice(null);
      onOpenChange(false);
    },
  });

  const canSubmit =
    /.+@.+\..+/.test(email.trim()) &&
    password.length >= MIN_PASSWORD_LENGTH &&
    !submit.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (submit.isPending) return;
        if (!next) {
          setPassword("");
          submit.reset();
        }
        onOpenChange(next);
      }}
    >
      {/* Solid surface: a form needs a calm, opaque backdrop so nothing
          behind it competes with the fields. */}
      <DialogContent
        data-email-sign-in
        overlayClassName="bg-black/30 backdrop-blur-[2px]"
        className={cn([
          "w-[calc(100vw-48px)] max-w-[380px] gap-0 rounded-[22px] p-7 sm:rounded-[22px]",
          "border-border/60 bg-background border",
          "shadow-[0_1px_0_rgba(255,255,255,0.5)_inset,0_24px_64px_rgba(0,0,0,0.22)]",
          "[&>button:last-child]:hidden",
        ])}
      >
        <DialogHeader className="items-center gap-1.5 text-center sm:text-center">
          <DialogTitle className="text-[19px] font-semibold tracking-[-0.01em]">
            {mode === "sign-in" ? (
              <Trans>Sign in to Timbre</Trans>
            ) : (
              <Trans>Create a Timbre account</Trans>
            )}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground max-w-[290px] text-[13px] leading-[1.45]">
            <Trans>
              Only needed for Timbre AI. Recording, transcripts and notes work
              without an account and stay on this Mac.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        <form
          className="mt-6 flex flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) submit.mutate();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[12px] font-medium">
              <Trans>Email</Trans>
            </span>
            <Input
              type="email"
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              className="bg-muted/40 h-10 rounded-[10px] text-[14px]"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="mt-3.5 flex flex-col gap-1.5">
            <span className="text-[12px] font-medium">
              <Trans>Password</Trans>
            </span>
            <Input
              type="password"
              autoComplete={
                mode === "sign-in" ? "current-password" : "new-password"
              }
              placeholder={t`At least 8 characters`}
              className="bg-muted/40 h-10 rounded-[10px] text-[14px]"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <div className="min-h-[20px] pt-2.5">
            {submit.isError ? (
              <p role="alert" className="text-destructive text-[12.5px]">
                {friendlyError(submit.error, t)}
              </p>
            ) : notice ? (
              <p role="status" className="text-muted-foreground text-[12.5px]">
                {notice}
              </p>
            ) : null}
          </div>
          <Button
            type="submit"
            disabled={!canSubmit}
            className="mt-3 h-10 w-full rounded-full text-[14px] font-medium"
          >
            {submit.isPending ? (
              <Trans>Working…</Trans>
            ) : mode === "sign-in" ? (
              <Trans>Sign in</Trans>
            ) : (
              <Trans>Create account</Trans>
            )}
          </Button>
          <div className="mt-4 flex items-center justify-between text-[12.5px]">
            <button
              type="button"
              className="text-foreground/80 hover:text-foreground font-medium"
              onClick={() => {
                submit.reset();
                setNotice(null);
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
              }}
            >
              {mode === "sign-in" ? (
                <Trans>Create an account</Trans>
              ) : (
                <Trans>I already have an account</Trans>
              )}
            </button>
            <button
              type="button"
              disabled={submit.isPending}
              className="text-muted-foreground hover:text-foreground"
              onClick={() => onOpenChange(false)}
            >
              <Trans>Not now</Trans>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

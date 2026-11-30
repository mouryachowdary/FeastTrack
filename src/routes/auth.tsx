import type React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Eye, EyeOff, Mail, UtensilsCrossed } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recordEmployeeLogin } from "@/lib/employee-auth.functions";
import { EMPLOYEE_ACTIVITY_SESSION_KEY } from "@/lib/employee-activity";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — FeastTrack" },
      {
        name: "description",
        content: "Sign in to manage the team's Thursday biryani orders and refunds.",
      },
      { property: "og:title", content: "Sign in — FeastTrack" },
      { property: "og:description", content: "Team sign-in for the Thursday biryani tracker." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setIsPasswordRecovery(true);
      if (event === "SIGNED_IN") nav({ to: "/" });
    });
    void supabase.auth.getSession().then(({ data: sessionData, error }) => {
      if (error) {
        console.error("Could not check the current sign-in session", error);
        return;
      }
      const recoveryLink =
        typeof window !== "undefined" && window.location.hash.includes("type=recovery");
      if (sessionData.session && !recoveryLink) nav({ to: "/" });
    });
    return () => data.subscription.unsubscribe();
  }, [nav]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isLoading) return;
    setIsLoading(true);
    try {
      if (isPasswordRecovery) {
        if (password.length < 8 || password.length > 14) {
          toast.error("Password must be between 8 and 14 characters.");
          return;
        }
        if (password !== confirmPassword) {
          toast.error("Passwords do not match.");
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) toast.error(error.message);
        else {
          toast.success("Password updated.");
          nav({ to: "/" });
        }
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        toast.error(error.message);
      } else {
        try {
          const activity = await recordEmployeeLogin();
          sessionStorage.setItem(EMPLOYEE_ACTIVITY_SESSION_KEY, activity.activityId);
        } catch (activityError) {
          console.error("Sign-in succeeded, but activity could not be recorded", activityError);
          toast.error("Signed in, but login activity could not be recorded.");
        }
      }
    } catch (error) {
      console.error(isPasswordRecovery ? "Password update failed" : "Email sign-in failed", error);
      toast.error(
        isPasswordRecovery
          ? "Unable to update your password right now. Please try again."
          : "Unable to sign in right now. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function sendPasswordRecovery() {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      toast.error("Enter your email address first.");
      return;
    }

    setIsLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: `${window.location.origin}/auth`,
      });
      if (error) toast.error(error.message);
      else toast.success("Password reset instructions have been sent.");
    } catch (error) {
      console.error("Password recovery request failed", error);
      toast.error("Unable to send a password reset email right now. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#fff8ed] text-[#30231c] lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative flex min-h-[34vh] items-end overflow-hidden bg-[#30231c] px-6 pb-8 pt-10 sm:px-10 lg:min-h-screen lg:px-12 lg:pb-16 xl:px-20">
        <img
          src="https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=1400&auto=format&fit=crop&q=85"
          alt="A generous plate of fragrant biryani served with fresh accompaniments"
          className="absolute inset-0 size-full object-cover object-center"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#1b130f]/95 via-[#30231c]/55 to-[#30231c]/40" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: "radial-gradient(#fff8ed 1px, transparent 1px)",
            backgroundSize: "30px 30px",
            maskImage: "linear-gradient(135deg, black, transparent 78%)",
          }}
        />
        <div className="relative z-10 max-w-2xl text-[#fff8ed]">
          <div className="mb-6 flex items-center gap-3 lg:mb-10">
            <span className="grid size-11 place-items-center rounded-2xl border border-[#e5b84b]/50 bg-[#e99a35]/20 text-[#e5b84b] shadow-lg backdrop-blur-sm">
              <UtensilsCrossed className="size-5" aria-hidden="true" />
            </span>
            <span className="text-xl font-semibold tracking-tight">FeastTrack</span>
          </div>
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-[#e5b84b] sm:text-xs sm:tracking-[0.24em]">
            Good food. Great company.
          </p>
          <h1 className="max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-5xl xl:text-6xl">
            Thursdays Taste Better Together.
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-6 text-[#fff8ed]/80 sm:text-base sm:leading-7">
            Your team&apos;s food orders, payments and refunds, all in one place.
          </p>
          <div className="mt-7 flex items-center gap-2 text-xs text-[#fff8ed]/65 lg:mt-10">
            <span className="h-px w-8 bg-[#e5b84b]/70" />
            Made for the Thursday tradition
          </div>
        </div>
      </section>

      <section className="flex min-h-[66vh] items-center justify-center px-5 py-10 sm:px-10 lg:min-h-screen lg:px-12 xl:px-20">
        <div className="w-full max-w-[420px]">
          <div className="mb-9 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-[#e99a35]/15 text-[#a75d1d]">
              <UtensilsCrossed className="size-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-bold tracking-tight text-[#30231c]">FeastTrack</span>
          </div>

          <div className="mb-8">
            <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.2em] text-[#806b59]">
              Your team&apos;s table
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-[#30231c] sm:text-4xl">
              {isPasswordRecovery ? "Reset your password" : "Welcome Back!"}
            </h2>
            <p className="mt-3 text-sm leading-6 text-[#806b59]">
              {isPasswordRecovery
                ? "Choose a new password for your FeastTrack account."
                : "Sign in to access your FeastTrack account."}
            </p>
          </div>

          <form onSubmit={submit} className="space-y-5" aria-busy={isLoading}>
            {!isPasswordRecovery && (
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-medium text-[#30231c]">
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-[#806b59]"
                    aria-hidden="true"
                  />
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@company.com"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={isLoading}
                    className="h-12 rounded-xl border-[#e7d8c6] bg-white/80 pl-11 text-[#30231c] shadow-sm placeholder:text-[#9b8876] focus-visible:ring-[#e99a35]"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="password" className="mb-2 block text-sm font-medium text-[#30231c]">
                {isPasswordRecovery ? "New password" : "Password"}
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder={
                    isPasswordRecovery ? "Enter your new password" : "Enter your password"
                  }
                  autoComplete={isPasswordRecovery ? "new-password" : "current-password"}
                  maxLength={14}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="h-12 rounded-xl border-[#e7d8c6] bg-white/80 pr-12 text-[#30231c] shadow-sm placeholder:text-[#9b8876] focus-visible:ring-[#e99a35]"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-[#806b59] transition-colors hover:bg-[#f4eadb] hover:text-[#30231c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e99a35]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  disabled={isLoading}
                >
                  {showPassword ? (
                    <EyeOff className="size-[18px]" aria-hidden="true" />
                  ) : (
                    <Eye className="size-[18px]" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {isPasswordRecovery && (
              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-2 block text-sm font-medium text-[#30231c]"
                >
                  Confirm new password
                </label>
                <Input
                  id="confirm-password"
                  type="password"
                  placeholder="Re-enter your new password"
                  autoComplete="new-password"
                  maxLength={14}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={isLoading}
                  className="h-12 rounded-xl border-[#e7d8c6] bg-white/80 text-[#30231c] shadow-sm placeholder:text-[#9b8876] focus-visible:ring-[#e99a35]"
                  required
                />
              </div>
            )}

            {!isPasswordRecovery && (
              <div className="-mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => void sendPasswordRecovery()}
                  disabled={isLoading}
                  className="text-sm font-semibold text-[#a75d1d] transition-colors hover:text-[#814516] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <Button
              type="submit"
              className="h-12 w-full rounded-xl bg-[#e99a35] text-[#30231c] shadow-lg shadow-[#e99a35]/20 transition-all hover:bg-[#d98a27] hover:shadow-xl focus-visible:ring-[#e99a35]"
              disabled={isLoading}
            >
              <span>
                {isLoading
                  ? isPasswordRecovery
                    ? "Updating password..."
                    : "Signing in..."
                  : isPasswordRecovery
                    ? "Update password"
                    : "Sign In"}
              </span>
              {!isLoading && <ArrowRight className="size-4" aria-hidden="true" />}
            </Button>
          </form>

          <div className="mt-8 border-t border-[#e7d8c6] pt-5 text-center">
            <p className="text-xs tracking-wide text-[#806b59]">
              Restricted access <span className="mx-1.5 text-[#e5b84b]">·</span> Team members only
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

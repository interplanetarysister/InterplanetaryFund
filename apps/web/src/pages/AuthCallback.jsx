import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { authClient } from "@/api/auth";
import { completeAuthCallback, verifiedAuthUser } from "@/lib/authFlow";
import { finalizeSignupAgreement } from "@/lib/legalAcceptance";
import { finalizeSignupAIChoices } from "@/lib/signupAIPreferences";
import { isFirstRunOnboarding, onboardingDestination } from "@/lib/onboardingProgress";

export default function AuthCallback() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [href] = useState(() => window.location.href);
  useEffect(() => {
    let active = true;
    // Strip credentials before loading any further pages or third-party assets.
    window.history.replaceState({}, "", "/auth/callback");
    Promise.resolve()
      .then(() => completeAuthCallback(authClient().auth, href))
      .then(async (result) => {
        let firstRun = false;
        if (!result.recovery) {
          // Save only a same-browser, explicitly selected signup agreement.
          // Missing or failed consent remains gated by MemberAccess.
          try {
            const user = await verifiedAuthUser(authClient().auth);
            const accepted = await finalizeSignupAgreement(authClient(), user, sessionStorage);
            if (accepted) await finalizeSignupAIChoices(authClient(), user, sessionStorage);
            // A fresh signup in this browser, or a verified account that has
            // never seen onboarding, lands on /onboarding instead of the
            // dashboard default. An explicit returnTo always wins, and a
            // failed marker read degrades to the requested destination.
            firstRun = accepted || (await isFirstRunOnboarding(authClient(), user.id));
          } catch { /* Preserve account access to the member consent screen. */ }
        }
        if (active)
          navigate(result.recovery ? "/reset-password" : onboardingDestination({ isFirstRun: firstRun, returnTo: result.returnTo }), {
            replace: true,
          });
      })
      .catch(() => {
        if (active)
          setError(
            "This sign-in link could not be verified. Request a new confirmation link, or sign in and use password recovery if you already have an account.",
          );
      });
    return () => {
      active = false;
    };
  }, [navigate, href]);
  return (
    <main className="ifund-public ifund-light-ink min-h-dvh p-8 text-white">
      <section className="mx-auto max-w-md space-y-5">
        <h1 className="text-2xl">Confirming your account</h1>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p role="status">Verifying your email…</p>
        )}
        <Link className="underline" to="/login">
          Return to sign in
        </Link>
      </section>
    </main>
  );
}

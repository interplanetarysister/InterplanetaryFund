import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import BrandLogo from "@/components/brand/BrandLogo";
import OAuthButtons from "@/components/auth/OAuthButtons";
import { authClient } from "@/api/auth";
import { safeReturnTo } from "@/lib/safeReturnTo";
import { verifiedAuthUser } from "@/lib/authFlow";
import { emailAuthRedirectUrl } from "@/lib/nativeEmailRedirect";
import { isNativeBundle } from "@/lib/nativeApi";
import { TERMS_VERSION } from "@/lib/legalPolicy";
import { rememberSignupAgreement, finalizeSignupAgreement, recordLegalAcceptance } from "@/lib/legalAcceptance";
import { enterGuestMode, payoutIdentity } from "@/lib/guestAccess";
import { rememberSignupAIChoices, finalizeSignupAIChoices } from "@/lib/signupAIPreferences";
import { isFirstRunOnboarding, onboardingDestination } from "@/lib/onboardingProgress";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import HubbleArt from "@/components/cosmic/HubbleArt";

export default function AuthPage({ mode = "login", embedded = false }) {
  const Wrapper = embedded ? "section" : "main";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const afterLogin = safeReturnTo(searchParams.get("returnTo"));
  const [legalReviewed, setLegalReviewed] = useState(false);
  const [signupAIChoices,setSignupAIChoices] = useState({allow_ai_campaign_drafts:true,allow_ai_outreach_drafts:true,allow_future_internal_ai_assistance:true,interested_in_future_automation:false});
  const [legalAgreed, setLegalAgreed] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);
  const [guestError, setGuestError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmationPending, setConfirmationPending] = useState(false);
  const [nativeEmailCode, setNativeEmailCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [recoveryCodeSent, setRecoveryCodeSent] = useState(false);
  const [resendHint, setResendHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(() =>
    searchParams.get("verification") === "failed"
      ? "This mobile confirmation could not be verified. Request a fresh link or enter a code from your email."
      : "");
  const isNativeApp = isNativeBundle();
  const isRegister = mode === "register";
  const isReset = mode === "forgot-password";
  const cosmicEvent = isRegister ? "nebula" : "lunar-eclipse";
  async function continueAsGuest() {
    // Store-review binaries use truly account-free public browsing. Never
    // create an anonymous Supabase Auth user when someone taps Explore.
    // The canonical website's existing guest flow remains unchanged.
    if (isNativeApp) {
      navigate("/discover", { replace: true });
      return;
    }
    if (!isRegister || !legalReviewed || !legalAgreed || busy || guestBusy) return;
    setGuestBusy(true); setGuestError("");
    try {
      const client = authClient();
      const result = await enterGuestMode({
        auth: client.auth, client, store: sessionStorage, version: TERMS_VERSION,
        record: recordLegalAcceptance,
      });
      // A local-only guest has no server ownership. Never route directly to
      // protected financial or private-data screens without an identity.
      const destination = result.mode === "account" && payoutIdentity(result.user)
        ? afterLogin : "/discover";
      navigate(destination, { replace: true });
    } catch (cause) {
      setGuestError(cause?.message || "We could not open guest access. Please retry.");
    } finally { setGuestBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if (busy || (isRegister && (!legalReviewed || !legalAgreed))) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const auth = authClient().auth;
      if (isReset && !recoveryCodeSent) {
        const { error: err } = await auth.resetPasswordForEmail(email.trim(), {
          redirectTo: emailAuthRedirectUrl(window.location.origin, afterLogin, true, isNativeApp),
        });
        if (err) throw err;
        setRecoveryCodeSent(true);
        setMessage(
          "If this address is registered, check your email for a recovery link or code. Open the link to choose a new password, or enter the code below.",
        );
      } else if (isReset) {
        const { error: verifyError } = await auth.verifyOtp({
          email: email.trim(),
          token: recoveryCode.trim(),
          type: "recovery",
        });
        if (verifyError) throw verifyError;
        await verifiedAuthUser(auth);
        const { error: updateError } = await auth.updateUser({
          password: newPassword,
        });
        if (updateError) throw updateError;
        const { error: signOutError } = await auth.signOut();
        if (signOutError) throw signOutError;
        setRecoveryCodeSent(false);
        setRecoveryCode("");
        setNewPassword("");
        setMessage(
          "Your password has been updated. Sign in with your new password.",
        );
        navigate("/login?returnTo=" + encodeURIComponent(afterLogin), { replace: true });
      } else if (isRegister) {
        if (confirmationPending) {
          // If the email template includes {{ .Token }}, verify the one-time
          // signup code directly in the initiating native PKCE storage context.
          // Do not invent a token or accept unverified account access.
          if (isNativeApp) {
            const code = nativeEmailCode.trim();
            if (!/^[0-9]{6,12}$/.test(code)) {
              throw new Error("Enter the verification code from your email, if one was provided. Otherwise open the latest confirmation link, or sign in after it is verified.");
            }
            const { error: otpError } = await auth.verifyOtp({
              email: email.trim(), token: code, type: "signup",
            });
            if (otpError) throw new Error("That confirmation code was invalid or expired. Request the latest email and try again.");
            const verified = await verifiedAuthUser(auth);
            try {
              const accepted = await finalizeSignupAgreement(authClient(), verified, sessionStorage);
              if (accepted) await finalizeSignupAIChoices(authClient(), verified, sessionStorage);
              // First-run members land on /onboarding instead of the default
              // dashboard destination; an explicit returnTo always wins.
              const firstRun = accepted || (await isFirstRunOnboarding(authClient(), verified.id));
              setNativeEmailCode("");
              navigate(onboardingDestination({ isFirstRun: firstRun, returnTo: afterLogin }), { replace: true });
              return;
            } catch {
              navigate("/onboarding", { replace: true });
              return;
            }
          }
          // Web link confirmations retain the existing same-browser flow.
          // This simply rechecks the authenticated session after the link was opened.
          const verified = await verifiedAuthUser(auth);
          if (password && verified.email_confirmed_at) {
            const { error: pwError } = await auth.updateUser({ password });
            if (pwError) throw pwError;
          }
          try {
            const accepted = await finalizeSignupAgreement(authClient(), verified, sessionStorage);
            if (accepted) await finalizeSignupAIChoices(authClient(), verified, sessionStorage);
            // First-run members land on /onboarding instead of the default
            // dashboard destination; an explicit returnTo always wins.
            const firstRun = accepted || (await isFirstRunOnboarding(authClient(), verified.id));
            navigate(onboardingDestination({ isFirstRun: firstRun, returnTo: afterLogin }), { replace: true });
          } catch { navigate("/onboarding", { replace: true }); return; }
          return;
        }
        const { data: current, error: currentError } = await auth.getUser();
        // A signed-in member must not submit a second signup request. Supabase
        // returns a generic repeated-signup response, which otherwise looks
        // like a new account was created but leaves the browser in limbo.
        if (!currentError && current?.user && !current.user.is_anonymous && current.user.email_confirmed_at) {
          if (current.user.email?.toLowerCase() !== email.trim().toLowerCase()) {
            throw new Error("You are already signed in with a different email. Sign out before creating another account.");
          }
          navigate(afterLogin, { replace: true });
          return;
        }
        if (password !== confirmPassword)
          throw new Error("Your passwords do not match.");
        if (current?.user?.is_anonymous) {
          const linked = await auth.updateUser({ email: email.trim() }, {
            emailRedirectTo: emailAuthRedirectUrl(window.location.origin, afterLogin, false, isNativeApp),
          });
          if (linked.error) throw linked.error;
          rememberSignupAgreement(sessionStorage, email.trim());
          try { rememberSignupAIChoices(sessionStorage, email, signupAIChoices); } catch { /* safe opt-out */ }
          setConfirmationPending(true);
          setMessage("Open the confirmation link in your email on the IFund website. Then return to the app and sign in. Your guest account becomes an email account. Two-factor setup is not required to post.");
          return;
        }
        // Explicit signup selections are stored only after matching legal acceptance and verified identity.
        try { rememberSignupAIChoices(sessionStorage, email, signupAIChoices); } catch { /* Onboarding safely defaults to no consent. */ }
        const { data, error: err } = await auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: emailAuthRedirectUrl(
              window.location.origin, afterLogin, false, isNativeApp,
            ),
          },
        });
        if (err) throw err;
        // Supabase intentionally returns an obfuscated user (with no identities)
        // for an already-registered email. In that case no new confirmation
        // email is sent, even though signUp itself reports no error.
        if (!data?.session && (!data?.user || (Array.isArray(data.user.identities) && data.user.identities.length === 0))) {
          setConfirmationPending(false);
          setMessage("No new registration was confirmed. If you've used this email before, sign in or reset your password. If you're registering for the first time, retry with your email address. For privacy, we cannot disclose whether an address has an existing account.");
          return;
        }
        rememberSignupAgreement(sessionStorage, email.trim());
        if (data.session) {
          const verified = await verifiedAuthUser(auth);
          try {
            const accepted = await finalizeSignupAgreement(authClient(), verified, sessionStorage);
            if (accepted) await finalizeSignupAIChoices(authClient(), verified, sessionStorage);
            // First-run members land on /onboarding instead of the default
            // dashboard destination; an explicit returnTo always wins.
            const firstRun = accepted || (await isFirstRunOnboarding(authClient(), verified.id));
            navigate(onboardingDestination({ isFirstRun: firstRun, returnTo: afterLogin }), { replace: true });
          } catch { navigate("/onboarding", { replace: true }); return; }
        } else {
          setConfirmationPending(true);
          setMessage(
            "If your account needs verification, follow the confirmation link in the email. If no email arrives, try signing in or resetting your password. No signup code or two-factor setup is required.",
          );
        }
      } else {
        const { error: err } = await auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        await verifiedAuthUser(auth);
        navigate(afterLogin, { replace: true });
      }
    } catch (err) {
      setError(err?.message || "Authentication could not be completed.");
    } finally {
      setBusy(false);
    }
  }
  async function resendConfirmation() {
    if (busy || !email.trim()) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error } = await authClient().auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: emailAuthRedirectUrl(window.location.origin, afterLogin, false, isNativeApp),
        },
      });
      if (error) throw error;
      setMessage(
        "If this account still needs confirmation, a new verification link may be sent. If no email arrives, try signing in or resetting your password.",
      );
    } catch {
      setError("We could not send another email. Wait a moment and try again.");
    } finally {
      setBusy(false);
    }
  }
  // Tie the announced form error to its field only where the message
  // unambiguously names one; generic credential failures stay form-level
  // (the form's aria-describedby) rather than blaming email or password.
  const errorFieldId =
    error === "Your passwords do not match." ? "auth-confirm-password"
    : error.startsWith("That confirmation code was invalid") || error.startsWith("Enter the verification code from your email") ? "auth-native-code"
    : error.startsWith("Review the signup agreement and enter the same email")
      || error.startsWith("You are already signed in with a different email")
      || error === "We could not send another email. Wait a moment and try again." ? "auth-email"
    : null;
  const fieldErrorProps = (id) => errorFieldId === id
    ? { "aria-invalid": true, "aria-errormessage": "auth-form-error", "aria-describedby": "auth-form-error" }
    : {};
  const heading = isReset
    ? "Reset your password"
    : isRegister
      ? "Create your account"
      : "Welcome back";
  // Public signup starts with the complete legal documents, not credential collection.
  // The signed-in receipt is persisted only after Supabase confirms identity.
  if (isRegister && !legalReviewed) {
    return (
      <Wrapper className="ifund-public ifund-auth min-h-dvh px-5 py-12 text-white">
        <CosmicEventBackground event={cosmicEvent} />
        <div className="mx-auto w-full max-w-xl">
          <Link to="/" className="inline-flex min-h-11 items-center"><BrandLogo size="sm" nameClassName="text-slate-100" /></Link>
          <section className="ifund-auth-card mt-7 rounded-3xl p-6 sm:p-10">
            <p className="text-sm font-medium uppercase tracking-widest text-cyan-300">Step 1 of 2 · Before registration</p>
            <h1 className="mt-3 text-3xl font-semibold">Review our Terms and Privacy Policy</h1>
            <p className="mt-3 text-sm leading-6 text-slate-300">
              Read the policies before you sign up.
              Creating an account is free. IFund is not a tax-deductible charity by default,
              and campaign payments and payouts depend on availability and applicable checks.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <Link className="min-h-20 rounded-2xl border border-cyan-400/50 bg-cyan-500/10 p-4 font-semibold text-cyan-100 hover:bg-cyan-500/20" to="/terms" target="_blank" rel="noopener noreferrer">
                Terms of Service <span className="mt-1 block text-xs font-normal">Read the full agreement ↗</span>
              </Link>
              <Link className="min-h-20 rounded-2xl border border-cyan-400/50 bg-cyan-500/10 p-4 font-semibold text-cyan-100 hover:bg-cyan-500/20" to="/privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy <span className="mt-1 block text-xs font-normal">Read how your data is used ↗</span>
              </Link>
            </div>
            <p className="mt-5 text-xs text-slate-300">Terms version {TERMS_VERSION}. Your privacy rights remain yours whether or not you register.</p>
            <p className="mt-3 text-sm text-slate-300">After sign-up, meet your AI helpers and take a one-time tour of each page. The floating account button signs you in or opens your profile. Ask IFund opens agent chat everywhere except the homepage.</p>
            <form className="mt-5 space-y-5" onSubmit={(event) => { event.preventDefault(); if (legalAgreed) setLegalReviewed(true); }}>
              <label className="flex items-start gap-3 rounded-2xl border border-slate-500/60 p-4 text-sm leading-6">
                <input type="checkbox" required className="mt-1 h-5 w-5 shrink-0 accent-cyan-400" checked={legalAgreed} onChange={(event) => setLegalAgreed(event.target.checked)} />
                <span>I am at least 18 years old, agree to the <Link target="_blank" rel="noopener noreferrer" className="underline text-cyan-200" to="/terms">Terms of Service</Link>, and acknowledge the <Link target="_blank" rel="noopener noreferrer" className="underline text-cyan-200" to="/privacy">Privacy Policy</Link>. These terms include withdrawal fees of 7% Free / 3% Premium / 1% Unlimited, deducted once at withdrawal.</span>
              </label>
              <button disabled={!legalAgreed} type="submit" className="min-h-12 w-full rounded-xl bg-cyan-400 px-4 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">Agree and continue to registration</button>
            </form>
            <p className="mt-5 text-sm text-slate-300">Have an account already? <Link className="text-cyan-200 underline" to={"/login?returnTo=" + encodeURIComponent(afterLogin)}>Sign in</Link></p>
          </section>
        </div>
      </Wrapper>
    );
  }
  return (
    <Wrapper className="ifund-public ifund-auth min-h-dvh px-5 py-12 text-white">
      <div className="mx-auto w-full max-w-md">
        <Link to="/" className="inline-flex min-h-11 items-center">
          <BrandLogo size="sm" nameClassName="text-slate-100" />
        </Link>
        <div className="ifund-art-integrated mt-7"><HubbleArt surface="authSide" decorative creditClassName="ifund-hubble-credit-on-art"><div className="ifund-art-overlay ifund-art-overlay-dark"><h1 className="text-3xl font-semibold">{heading}</h1><p className="mt-3 text-sm text-slate-300">{isRegister ? "Step 2 of 2 · Email signup is required to create content. Two-factor authentication is only needed at your first withdrawal." : "Sign in securely to Interplanetary Fund."}</p></div></HubbleArt></div>
        <section className="ifund-auth-card mt-5 rounded-3xl p-7 sm:p-10">
          <div className="mt-3 rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3">
            <p className="text-sm text-slate-200">IFund helps people reach goals with donations, grants, work, donated essentials, equipment, volunteers, and trusted connections — not fundraising alone.</p>
            <button type="button" className="mt-2 min-h-11 rounded-lg border border-cyan-400/50 px-4 text-sm font-semibold text-cyan-100"
              onClick={()=>window.dispatchEvent(new CustomEvent("ifund-open-agent",{detail:{agent:"nexus"}}))}>
              Use ZENITH voice navigation
            </button>
            <p className="mt-2 text-xs text-slate-300">ZENITH can guide you by voice. Verify your email and enter passwords on screen. Never speak passwords or codes.</p>
          </div>
          {isRegister && !confirmationPending && (
            <button type="button" onClick={() => { setLegalReviewed(false); setLegalAgreed(false); }} className="mt-3 inline-flex min-h-11 items-center text-sm text-cyan-200 underline">Review the policies again</button>
          )}
          {isRegister && !confirmationPending && <section className="mt-6 rounded-2xl border border-cyan-400/40 bg-cyan-500/10 p-4">
            <h2 className="text-lg font-semibold">Browse IFund as a guest</h2>
            <p className="mt-2 text-sm text-slate-300">Browse campaigns without an email. To write, save, or publish content, create an email account below. A second factor is only needed at your first withdrawal.</p>
            <button type="button" onClick={continueAsGuest} disabled={guestBusy || busy} aria-describedby={guestError ? "auth-guest-error" : undefined} className="mt-4 min-h-12 w-full rounded-xl bg-cyan-400 px-4 font-semibold text-slate-950 disabled:opacity-60">{guestBusy ? "Opening IFund…" : "Browse without an account"}</button>
            {guestError && <p id="auth-guest-error" role="alert" className="mt-3 text-sm text-red-200">{guestError}</p>}
          </section>}
          {isRegister && !confirmationPending && <p className="mt-6 text-sm font-semibold text-slate-200">Create your email account to post or fundraise</p>}
          <form onSubmit={submit} className="mt-4 space-y-4" aria-describedby={error ? "auth-form-error" : undefined}>
            <label className="block text-sm font-medium">
              Email address
              <input
                id="auth-email"
                {...fieldErrorProps("auth-email")}
                required
                type="email"
                autoComplete="email"
                inputMode="email"
                maxLength={254}
                value={email}
                disabled={busy}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setRecoveryCodeSent(false);
                  setRecoveryCode("");
                  setConfirmationPending(false);
                }}
                className="mt-2 min-h-12 w-full rounded-xl border border-slate-500 bg-white px-4 text-slate-950"
              />
            </label>
            {!isReset && !confirmationPending && (
              <label className="block text-sm font-medium">
                Password
                <input
                  id="auth-password"
                  {...fieldErrorProps("auth-password")}
                  required
                  minLength={isRegister ? 8 : 1}
                  disabled={busy}
                  type="password"
                  autoComplete={
                    isRegister ? "new-password" : "current-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-2 min-h-12 w-full rounded-xl border border-slate-500 bg-white px-4 text-slate-950"
                />
              </label>
            )}
            {isRegister && !confirmationPending && (
              <label className="block text-sm font-medium">
                Confirm password
                <input
                  id="auth-confirm-password"
                  {...fieldErrorProps("auth-confirm-password")}
                  required
                  disabled={busy}
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-2 min-h-12 w-full rounded-xl bg-white px-4 text-slate-950"
                />
              </label>
            )}
            {isRegister && !confirmationPending && <fieldset className="space-y-3 rounded-2xl border border-cyan-400/30 p-4">
              <legend className="px-1 font-semibold">AI Assistance</legend>
              <label className="flex min-h-24 cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/15 bg-white/5 p-4">
                <span className="space-y-1">
                  <strong className="block text-base text-white">Let IFund AI help me</strong>
                  <span className="block text-xs text-slate-300">Get help with campaigns, ideas, and planning. Change this anytime.</span>
                </span>
                <span className="relative shrink-0">
                  <input type="checkbox" role="switch" aria-label="AI Assistance" className="peer sr-only"
                    checked={signupAIChoices.allow_ai_campaign_drafts === true &&
                      signupAIChoices.allow_ai_outreach_drafts === true &&
                      signupAIChoices.allow_future_internal_ai_assistance === true}
                    onChange={event=>setSignupAIChoices(current=>({...current,
                      allow_ai_campaign_drafts:event.target.checked,
                      allow_ai_outreach_drafts:event.target.checked,
                      allow_future_internal_ai_assistance:event.target.checked}))}/>
                  <span aria-hidden="true" className="relative block h-9 w-16 rounded-full border-2 border-white/30 bg-slate-600 transition-colors peer-checked:border-cyan-400 peer-checked:bg-cyan-500 peer-focus-visible:outline peer-focus-visible:outline-4 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-cyan-400">
                    <span className={"absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform "+(signupAIChoices.allow_ai_campaign_drafts?"translate-x-7":"")}/>
                  </span>
                </span>
              </label>
              <details className="rounded-xl border border-white/15 p-3 text-xs text-slate-300">
                <summary className="flex min-h-11 cursor-pointer items-center font-medium text-slate-100">What does AI Assistance include?</summary>
                <p className="mt-2">AI can help with private writing, outreach drafts, suggestions, and planning. It cannot post, contact people, access connected accounts, or move money without separate approval.</p>
                <p className="mt-2">Your choice is saved once signup completes.</p>
              </details>
            </fieldset>}
            {isRegister && confirmationPending && (
              <section role="status" className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-4 text-sm text-slate-100">
                <h2 className="font-semibold">Confirm your email</h2>
                {isNativeApp ? (
                   <p className="mt-2">Open the latest confirmation link for {email}. With verified app links the confirmation returns to this app. If it opens in a browser instead, come back here and sign in once the email is confirmed. If your email also has a one-time code, enter it below.</p>
                 ) : (
                   <p className="mt-2">Open the latest message sent to {email} and click <strong>Confirm email address</strong>. The link returns you to IFund and completes verification. No code is required.</p>
                 )}
                {isNativeApp ? (
                   <Link to={"/login?returnTo=" + encodeURIComponent(afterLogin)} className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline">Sign in after email verification</Link>
                 ) : (
                   <p className="mt-2">If you already clicked the link in another tab, use the button below to check this browser's session.</p>
                 )}
              </section>
            )}
            {isNativeApp && isRegister && confirmationPending && (
              <label className="block text-sm font-medium">
                Email confirmation code (only if included in your message)
                <input id="auth-native-code" type="text" inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9]{6,12}" maxLength={12}
                  value={nativeEmailCode} onChange={event => setNativeEmailCode(event.target.value)}
                  className="mt-2 min-h-12 w-full rounded-xl border border-slate-500 bg-white px-4 text-slate-950"
                  aria-invalid={errorFieldId === "auth-native-code" || undefined}
                  aria-errormessage={errorFieldId === "auth-native-code" ? "auth-form-error" : undefined}
                  aria-describedby={errorFieldId === "auth-native-code" ? "native-confirmation-hint auth-form-error" : "native-confirmation-hint"} />
                <span id="native-confirmation-hint" className="mt-1 block text-xs text-slate-300">
                  Some emails only contain a link; no code is required in that case.
                </span>
              </label>
            )}
            {isReset && recoveryCodeSent && (
              <>
                <label className="block text-sm font-medium">
                  Email recovery code
                  <input
                    id="auth-recovery-code"
                    {...fieldErrorProps("auth-recovery-code")}
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    className="mt-2 min-h-12 w-full rounded-xl border border-slate-500 bg-white px-4 text-slate-950"
                  />
                </label>
                <label className="block text-sm font-medium">
                  New password
                  <input
                    id="auth-new-password"
                    {...fieldErrorProps("auth-new-password")}
                    required
                    minLength={8}
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="mt-2 min-h-12 w-full rounded-xl border border-slate-500 bg-white px-4 text-slate-950"
                  />
                </label>
              </>
            )}
            {error && (
              <p id="auth-form-error" role="alert" className="text-sm text-red-200">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="text-sm text-cyan-200">
                {message}
              </p>
            )}
            {(!isNativeApp || !isRegister || !confirmationPending || nativeEmailCode.trim()) && <button
              disabled={busy}
              type="submit"
              className="min-h-12 w-full rounded-xl bg-cyan-400 px-4 font-semibold text-slate-950 disabled:opacity-60"
            >
              {busy
                ? "Please wait…"
                : isReset
                  ? recoveryCodeSent
                    ? "Verify code and update password"
                    : "Send recovery email"
                  : isRegister
                    ? confirmationPending
                      ? isNativeApp ? "Verify email code" : "I clicked the email link — continue"
                      : "Create account"
                    : "Sign in"}
            </button>}
          </form>
          {isRegister && confirmationPending && <Link to="/discover" className="mt-4 inline-flex min-h-11 items-center text-cyan-200 underline">Browse campaigns while your email is being confirmed</Link>}
          {isRegister && <p className="mt-3 text-sm text-slate-300">Already registered? <Link className="text-cyan-200 underline" to={"/login?returnTo=" + encodeURIComponent(afterLogin)}>Sign in</Link> or <Link className="text-cyan-200 underline" to={"/forgot-password?returnTo=" + encodeURIComponent(afterLogin)}>reset your password</Link>.</p>}
          {!isReset && (
            <>
              {/* Never dimmed or disabled-looking: with no email entered a
                  tap unfolds the inline hint instead of doing nothing. */}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!email.trim()) { setResendHint(true); return; }
                  setResendHint(false);
                  resendConfirmation();
                }}
                className="mt-4 min-h-11 text-sm font-semibold text-cyan-200 underline underline-offset-4"
              >
                Resend confirmation link
              </button>
              {resendHint && !email.trim() && (
                <p role="status" className="mt-1 text-sm text-slate-200">Enter your email first</p>
              )}
            </>
          )}
          {/* Reset mode is email-only: a provider round-trip cannot set a new password. */}
          {!isReset && (
            <OAuthButtons
              returnTo={afterLogin}
              onError={setError}
              onBeforeStart={isRegister ? () => {
                const address = email.trim();
                if (!legalReviewed || !legalAgreed || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(address)) {
                  throw new Error("Review the signup agreement and enter the same email address you use with the social sign-in provider.");
                }
                // Match both the legal decision and each AI preference to the
                // verified provider email after the callback. Never infer consent
                // for an unrelated existing account.
                rememberSignupAgreement(sessionStorage, address);
                rememberSignupAIChoices(sessionStorage, address, signupAIChoices);
              } : undefined}
              disabled={busy}
            />
          )}
          <nav aria-label="Account options" className="mt-5 flex flex-wrap gap-4 text-sm text-cyan-200">
            {!isRegister && (
              <Link
                to={"/register?returnTo=" + encodeURIComponent(afterLogin)}
                className="underline"
              >
                Create an account
              </Link>
            )}
            {mode !== "login" && (
              <Link
                to={"/login?returnTo=" + encodeURIComponent(afterLogin)}
                className="underline"
              >
                Sign in
              </Link>
            )}
            {!isReset && (
              <Link to={"/forgot-password?returnTo=" + encodeURIComponent(afterLogin)} className="underline">
                Forgot password?
              </Link>
            )}
          </nav>
        </section>
      </div>
    </Wrapper>
  );
}

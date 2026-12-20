import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { authClient } from "@/api/auth";
import { isNativeBundle } from "@/lib/nativeApi";
import { plural } from "@/lib/plural.mjs";
import {
  capturePlanetOrder, createPlanetOrder, getPlanetBuyingReadiness,
  getPlanetPaymentsConfig, getPlanetPurchaseStatus, isPlanetBuyingReady,
  isValidPlanetCaptureResponse, isValidPlanetCreateOrderResponse,
  planetPurchaseStatusState,
} from "@/lib/planetApi";

// Planet buying on the web: $1 per planet, total exactly the pack price.
// No fee cover and no auto-renewal. Mechanics cloned from
// PremiumOneTimeCheckout: readiness gate, dedicated PayPal SDK namespace,
// cached order intent, exact response validation, and no auto-retry after
// a capture error (status check + reconcile instead).

// A dedicated SDK namespace prevents this checkout from reusing another
// widget's SDK instance, which may have different components or intent.
const PLANET_SDK_NAMESPACE = "ifundPlanetPayPal";
let scriptPromise, scriptClient;
function loadPayPal(clientId) {
  if (scriptPromise) return scriptClient === clientId
    ? scriptPromise : Promise.reject(Error("PayPal merchant changed. Reload checkout."));
  scriptClient = clientId;
  scriptPromise = new Promise((resolve, reject) => {
    if (window[PLANET_SDK_NAMESPACE]?.Buttons && window[PLANET_SDK_NAMESPACE]?.CardFields) {
      resolve(window[PLANET_SDK_NAMESPACE]); return;
    }
    const script = document.createElement("script");
    script.setAttribute("data-namespace", PLANET_SDK_NAMESPACE);
    script.src = "https://www.paypal.com/sdk/js?client-id=" + encodeURIComponent(clientId)
      + "&components=buttons,card-fields&currency=USD&intent=capture";
    script.async = true;
    script.onload = () => window[PLANET_SDK_NAMESPACE]?.CardFields && window[PLANET_SDK_NAMESPACE]?.Buttons
      ? resolve(window[PLANET_SDK_NAMESPACE]) : reject(Error("PayPal Card Fields SDK unavailable"));
    script.onerror = () => reject(Error("PayPal Card Fields SDK unavailable"));
    document.head.appendChild(script);
  }).catch(error => { scriptPromise = null; scriptClient = null; throw error; });
  return scriptPromise;
}
async function memberToken() {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token) throw Error("Sign in to buy planets.");
  return data.session.access_token;
}

export default function PlanetCheckout({ pack, onPurchased, onReadinessChange, onBusyChange }) {
  const [readiness, setReadiness] = useState("checking"); // checking|ready|unavailable|signed-out
  const [readinessRetry, setReadinessRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(null);
  const [statusChecking, setStatusChecking] = useState(false);
  const [phase, setPhase] = useState("idle");
  const [fieldErrors, setFieldErrors] = useState({ number: false, expiry: false, cvv: false });
  const [walletNotice, setWalletNotice] = useState("");
  const numberHost = useRef(null), expiryHost = useRef(null), cvvHost = useRef(null);
  const paypalHost = useRef(null), cardSession = useRef(null);
  const intent = useRef(null);       // { orderId, token, pack } once created
  const pendingIntent = useRef(null); // { key, requestKey, checkoutToken } pre-create, reused on retry
  const submitting = useRef(false);
  const purchasedNotified = useRef(false);
  const callbacks = useRef({});
  callbacks.current = { onPurchased, onReadinessChange, onBusyChange };
  const native = isNativeBundle();
  const ready = readiness === "ready";

  // Lock the pack selector once an order exists or payment is in flight, so
  // the displayed pack can never diverge from the order being approved.
  // After success the selector unlocks so another pack can be bought.
  const locked = busy || ["order-created", "submitting", "review"].includes(phase);
  useEffect(() => { callbacks.current.onBusyChange?.(locked); }, [locked]);
  useEffect(() => { callbacks.current.onReadinessChange?.(ready); }, [ready]);
  useEffect(() => () => {
    callbacks.current.onBusyChange?.(false);
    callbacks.current.onReadinessChange?.(false);
  }, []);

  function finish(planets, balance) {
    setComplete({ planets, balance });
    setPhase("completed");
    intent.current = null;
    pendingIntent.current = null;
    if (!purchasedNotified.current) {
      purchasedNotified.current = true;
      callbacks.current.onPurchased?.({ planets, balance });
    }
  }

  async function checkPurchaseStatus() {
    setStatusChecking(true);
    try {
      const response = await getPlanetPurchaseStatus(await memberToken());
      const { state, planets, balance } = planetPurchaseStatusState(response);
      if (state === "captured" && (planets === undefined || planets === pack)) {
        finish(planets ?? pack, Number.isSafeInteger(balance) ? balance : undefined);
      } else if (state === "pending" || state === "captured") {
        setPhase("review");
        setError("Your planet purchase has not been confirmed yet. Do not submit another payment. "
          + "Check again in a moment, or contact support with your PayPal receipt to reconcile it.");
      } else if (state === "reversed") {
        setPhase("review");
        setError("The most recent planet payment was reversed or refunded. No planets were credited for that purchase.");
      } else if (state === "none") {
        setPhase("review");
        setError("No completed planet purchase is recorded for this account. If PayPal showed a charge, "
          + "contact support with the PayPal receipt before paying again.");
      } else {
        setPhase("review");
        setError("Purchase status could not be verified right now. If PayPal may have charged you, "
          + "do not submit another payment until the status can be checked.");
      }
      return state;
    } catch {
      setPhase("review");
      setError("Purchase status could not be verified right now. If PayPal may have charged you, "
        + "do not submit another payment until the status can be checked.");
      return "unknown";
    } finally { setStatusChecking(false); }
  }

  useEffect(() => {
    let mounted = true;
    if (native) { setReadiness("unavailable"); return; }
    setReadiness("checking");
    memberToken()
      .then(token => getPlanetBuyingReadiness(token))
      .then(v => { if (mounted) setReadiness(isPlanetBuyingReady(v) ? "ready" : "unavailable"); })
      .catch(cause => {
        if (mounted) setReadiness(/sign in/i.test(cause?.message || "") ? "signed-out" : "unavailable");
      });
    return () => { mounted = false; };
  }, [native, readinessRetry]);

  useEffect(() => {
    if (!ready || native || complete) return;
    let disposed = false, buttons = null, card = null;
    setSdkReady(false); setCardReady(false); setError("");
    setFieldErrors({ number: false, expiry: false, cvv: false }); setWalletNotice("");
    (async () => {
      try {
        const cfg = await getPlanetPaymentsConfig();
        if (cfg.environment !== "live" || !cfg.client_id) throw Error("Live checkout unavailable");
        const paypal = await loadPayPal(cfg.client_id);
        if (disposed) return;
        async function createOrder(channel) {
          if (intent.current?.orderId && intent.current.pack === pack) return intent.current.orderId;
          // Reuse the same request_key/checkout_token when retrying a failed
          // create for the same pack+channel, so the server can dedupe.
          const pendingKey = `${channel}:${pack}`;
          if (pendingIntent.current?.key !== pendingKey) {
            pendingIntent.current = {
              key: pendingKey,
              // 64 hex chars: two UUIDs with dashes stripped.
              checkoutToken: crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""),
              requestKey: crypto.randomUUID(),
            };
          }
          const { checkoutToken, requestKey } = pendingIntent.current;
          let response;
          try {
            response = await createPlanetOrder(await memberToken(), {
              requestKey, checkoutToken, paymentChannel: channel, pack,
            });
          } catch (cause) {
            if (!disposed) {
              setPhase("create-error");
              setError("Planet checkout could not start. No payment was taken. Please try again.");
            }
            throw cause;
          }
          if (!isValidPlanetCreateOrderResponse(response, pack))
            throw Error("PayPal order does not match the selected planet pack.");
          intent.current = { orderId: response.id, token: checkoutToken, pack };
          if (!disposed) setPhase("order-created");
          return response.id;
        }
        async function onApprove(data) {
          if (disposed) return;
          if (!intent.current || data?.orderID !== intent.current.orderId) {
            setPhase("review");
            setError("PayPal returned an unexpected order reference. No planets were credited. "
              + "Check your purchase status before trying again.");
            return;
          }
          setBusy(true);
          try {
            const result = await capturePlanetOrder(await memberToken(), {
              orderId: intent.current.orderId, checkoutToken: intent.current.token,
            });
            if (!isValidPlanetCaptureResponse(result, pack))
              throw Error("Payment receipt was not verified. Check purchase status before retrying.");
            finish(result.planets, result.balance);
          } catch {
            if (!disposed) {
              setPhase("review");
              setError("Your payment could not be confirmed. Do not submit another payment — "
                + "we are checking your purchase status to reconcile it.");
            }
            // Do not re-capture or start a second order if PayPal may have charged.
            if (!disposed) void checkPurchaseStatus();
          } finally { if (!disposed) setBusy(false); }
        }
        // PayPal wallet renders in its own visible host below the card form;
        // a wallet failure is a non-fatal notice and must never block card checkout.
        try {
          buttons = paypal.Buttons({
            createOrder: () => createOrder("paypal"), onApprove,
            onCancel: () => { if (!disposed) setBusy(false); },
            onError: () => {
              if (!disposed) {
                setPhase("review");
                setError(intent.current?.orderId
                  ? "PayPal checkout hit an error after an order was created. Check your purchase status before paying again."
                  : "PayPal checkout hit an error. No payment was taken. Please try again.");
              }
            },
            style: { layout: "vertical", label: "paypal", shape: "rect" },
          });
          if (paypalHost.current) await buttons.render(paypalHost.current);
        } catch {
          if (!disposed) setWalletNotice("PayPal wallet checkout is unavailable. Direct card checkout above may still be available.");
        }
        if (disposed) return;
        let cardBecameReady = false;
        if (typeof paypal.CardFields === "function") {
          card = paypal.CardFields({
            createOrder: () => createOrder("card"), onApprove,
            onError: () => {
              if (!disposed) {
                setPhase("card-error");
                setError(current => current || (intent.current?.orderId
                  ? "Card checkout hit an error after an order was created. Check your purchase status before paying again."
                  : "Card checkout hit an error. No payment was taken. Please check the card details and try again."));
              }
            },
            onCancel: () => {
              if (!disposed) {
                setPhase("review");
                setError("Card authentication was canceled. Check your purchase status before submitting another payment.");
              }
            },
          });
          if (card.isEligible()) {
            cardSession.current = card;
            const hosted = [card.NumberField(), card.ExpiryField(), card.CVVField()];
            const hosts = [numberHost.current, expiryHost.current, cvvHost.current];
            const renderField = (field, host) => {
              try { return field.render(host); } catch (e) { return Promise.reject(e); }
            };
            const results = await Promise.allSettled(hosted.map((field, index) => renderField(field, hosts[index])));
            if (disposed) return;
            setFieldErrors({
              number: results[0].status === "rejected",
              expiry: results[1].status === "rejected",
              cvv: results[2].status === "rejected",
            });
            if (!results.every(result => result.status === "rejected")) {
              cardBecameReady = true;
              setCardReady(true);
            }
          }
        }
        if (!disposed) {
          if (!cardBecameReady)
            setWalletNotice(current => current
              || "Direct card fields are not enabled for this merchant or browser. PayPal checkout below remains available.");
          setSdkReady(true);
        }
      } catch {
        if (!disposed) {
          setPhase("initialization-error");
          setError("Secure checkout did not initialize. No payment has been started. Please refresh and try again.");
        }
      }
    })();
    return () => {
      disposed = true;
      try { buttons?.close?.(); } catch { /* already closed */ }
      cardSession.current = null;
      for (const node of [paypalHost.current, numberHost.current, expiryHost.current, cvvHost.current]) {
        try { node?.replaceChildren(); } catch { /* host already gone */ }
      }
    };
    // checkPurchaseStatus/finish read current pack via closure; pack is a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, native, complete, pack]);

  if (native) return <p className="text-sm text-muted-foreground">
    Planet purchases are not available in the app yet — use the website when buying is shown as available.</p>;
  if (complete) return <div role="status" className="rounded-xl border border-emerald-500/30 p-4">
    <strong>+{plural(complete.planets, "planet")}</strong>
    {complete.balance !== undefined
      && <p className="mt-1 text-sm">Balance: {plural(complete.balance, "planet")}</p>}
  </div>;
  if (readiness === "signed-out") return <p className="text-sm">
    <Link className="text-primary underline" to="/login?returnTo=%2Fsocial">Sign in</Link> to buy planets.</p>;
  if (!ready) return <div className="space-y-3">
    <button type="button" disabled aria-disabled="true"
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 font-semibold text-primary-foreground opacity-50">
      <CreditCard className="h-4 w-4" /> Buy {pack} planets · ${pack}
    </button>
    <p role="status" className="text-sm text-muted-foreground">
      {readiness === "checking" ? "Verifying secure checkout…" : "Buying opens soon. No payment was started."}
    </p>
    {readiness === "unavailable" && <button type="button"
      className="ifund-interactive min-h-11 rounded-xl border border-border px-4 py-2 text-sm font-semibold"
      onClick={() => setReadinessRetry(n => n + 1)}>Retry secure checkout</button>}
  </div>;

  const field = "min-h-11 w-full rounded-lg border border-border bg-background px-2 py-2";
  return <div className="space-y-3">
    <section aria-label="Secure card fields" className="space-y-2">
      <label className="block text-xs">Card number<div className={field} ref={numberHost} /></label>
      {fieldErrors.number && <p role="alert" className="text-xs text-destructive">Card number field could not load. PayPal checkout below remains available.</p>}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">Expiry<div className={field} ref={expiryHost} /></label>
        <label className="text-xs">Security code<div className={field} ref={cvvHost} /></label>
      </div>
      {fieldErrors.expiry && <p role="alert" className="text-xs text-destructive">Expiry field could not load. PayPal checkout below remains available.</p>}
      {fieldErrors.cvv && <p role="alert" className="text-xs text-destructive">Security code field could not load. PayPal checkout below remains available.</p>}
      <button type="button" disabled={!cardReady || busy || statusChecking || phase === "review"}
        onClick={async () => {
          if (submitting.current || !cardSession.current || intent.current?.orderId) return;
          setError("");
          try {
            // PayPal CardFields checks the hosted, PCI-scoped inputs;
            // incomplete fields have not created an order or charge.
            const state = await cardSession.current.getState();
            if (!state?.isFormValid) {
              setPhase("invalid");
              setError("Please complete the card number, expiry and security code, then try again. No payment was taken.");
              return;
            }
            submitting.current = true;
            setBusy(true); setPhase("submitting");
            await cardSession.current.submit();
          } catch {
            const hasOrder = Boolean(intent.current?.orderId);
            setPhase(hasOrder ? "review" : "invalid");
            setError(current => current || (hasOrder
              ? "Card payment could not be confirmed. Do not submit another payment — check your purchase status to reconcile it."
              : "Card payment could not start. No payment was taken. Please check the card details and try again."));
          } finally {
            submitting.current = false; setBusy(false);
          }
        }}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
        {busy ? "Processing secure payment…" : `Pay $${pack} by card`}
      </button>
      {!cardReady && <p role="status" className="text-xs text-muted-foreground">
        {sdkReady
          ? "Direct card fields are not enabled for this merchant or browser. PayPal checkout below remains available."
          : "Secure card form is loading."}
      </p>}
    </section>
    <section aria-label="PayPal checkout" className="space-y-2">
      <p className="text-sm font-semibold">Or pay with PayPal · ${pack} USD</p>
      {!sdkReady && <button type="button" disabled aria-disabled="true"
        className="min-h-11 w-full rounded-xl bg-primary px-3 font-semibold text-primary-foreground opacity-50">
        Continue with PayPal — pay ${pack}
      </button>}
      <div ref={paypalHost} aria-label="PayPal payment" className="min-h-11" />
      {!sdkReady && <p role="status" className="text-xs text-muted-foreground">
        The secure PayPal payment button is loading.</p>}
      {walletNotice && <p role="status" className="text-xs text-muted-foreground">{walletNotice}</p>}
    </section>
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <ShieldCheck className="h-4 w-4 shrink-0" />
      Card details are hosted securely by PayPal. Total is exactly ${pack} USD, one time — no automatic renewal.
    </p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {(phase === "review" || phase === "card-error") && <div className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-xs text-muted-foreground">
        If PayPal may have charged you, do not pay again until the purchase status is reconciled.</p>
      <button type="button" disabled={statusChecking || busy} onClick={checkPurchaseStatus}
        className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold disabled:opacity-50">
        {statusChecking ? "Checking purchase status…" : "Check my planet purchase status"}
      </button>
    </div>}
  </div>;
}

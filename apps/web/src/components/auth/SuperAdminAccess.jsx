import { Link, useLocation } from "react-router-dom";
import { safeReturnTo } from "@/lib/safeReturnTo";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useSuperAdminAccess } from "@/hooks/useSuperAdminAccess";

export default function SuperAdminAccess({ children }) {
  const location = useLocation();
  const { status: sessionStatus, user } = useAuthSession();
  const accessStatus = useSuperAdminAccess(user);
  if (sessionStatus === "loading" || accessStatus === "loading") {
    return <main className="mx-auto max-w-3xl p-8"><h1 role="status" className="font-display text-3xl font-bold">Checking super-administrator access…</h1></main>;
  }
  if (!user) {
    return <main className="mx-auto max-w-3xl space-y-3 p-8"><h1 className="text-2xl font-semibold">Sign in required</h1><Link className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground underline-offset-4 hover:underline" to={"/login?returnTo=" + encodeURIComponent(safeReturnTo(location.pathname + location.search + location.hash))}>Sign in to continue</Link></main>;
  }
  if (accessStatus !== "super-admin") {
    return <main role="alert" className="mx-auto max-w-3xl space-y-3 p-8"><h1 className="text-2xl font-semibold">Super-administrator access unavailable</h1><p>{accessStatus === "unavailable" ? "We could not verify super-administrator permissions. No access was granted." : "Website Studio is restricted to the verified IFund super-administrator."}</p><Link className="underline" to="/help">Get help</Link></main>;
  }
  return children;
}

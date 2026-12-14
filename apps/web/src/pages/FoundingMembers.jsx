import { Navigate, useLocation } from "react-router-dom";
import { useAuthSession } from "@/hooks/useAuthSession";
import { safeReturnTo } from "@/lib/safeReturnTo";

// Retain legacy links without maintaining a second registration or waitlist.
// Guests hand off to registration; signed-in members already have an account,
// so they go to their requested destination (or the dashboard) instead of
// being shown the registration agreement again.
export default function FoundingMembers() {
  const location = useLocation();
  const { status } = useAuthSession();
  const returnTo = new URLSearchParams(location.search).get("returnTo");

  if (status === "loading") {
    return (
      <main aria-busy="true">
        <p role="status">Checking your account…</p>
      </main>
    );
  }

  if (status === "signed-in") {
    const destination = safeReturnTo(returnTo);
    const target =
      destination.split(/[?#]/)[0] === "/founding-members"
        ? "/dashboard"
        : destination;
    return <Navigate to={target} replace />;
  }

  const query = returnTo ? "?returnTo=" + encodeURIComponent(returnTo) : "";
  return <Navigate to={"/register" + query} replace />;
}

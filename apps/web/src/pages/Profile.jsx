import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { UserRound } from "lucide-react";
import DriveImageButton from "@/components/DriveImageButton";
import MediaLibraryLink, { MediaKindIcon } from "@/components/media/MediaLibraryLink";
import ReferralRewards from "@/components/referrals/ReferralRewards";
import { authClient } from "@/api/auth";
import { avatarUrl, loadMyProfile, profilePhotoRequest, saveMyProfile } from "@/lib/memberProfile";
import { friendAction, friendRequests, myFriends } from "@/lib/socialCommunity";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";

const panel = "space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6";
const input = "mt-1 min-h-11 w-full rounded-xl border border-input bg-background px-3";
const action = "inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold";

export default function Profile() {
  const navigate = useNavigate();
  // Sprint 7 (2026-11-25, owner decision 5): dedicated Referrals tab.
  // The Dashboard referral summary links here (/profile?tab=referrals).
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "referrals" ? "referrals" : "profile";
  function setTab(next) {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next === "referrals" ? "referrals" : "profile");
    setParams(nextParams, { replace: true });
  }
  const [profile, setProfile] = useState(null);
  const [photo, setPhoto] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [requests, setRequests] = useState([]);
  const [friends, setFriends] = useState([]);
  const [friendBusy, setFriendBusy] = useState("");
  const [friendError, setFriendError] = useState("");
  useEffect(() => {
    let active = true;
    friendRequests().then(rows => { if (active) setRequests(rows); }).catch(() => {});
    myFriends().then(rows => { if (active) setFriends(rows); }).catch(() => {});
    return () => { active = false; };
  }, []);
  async function decideFriend(id, action) {
    setFriendBusy(id); setFriendError("");
    try {
      await friendAction(id, action);
      setRequests(current => current.filter(item => item.member_id !== id));
      if (action === "accept") setFriends(await myFriends());
    }
    catch (cause) { setFriendError(cause.message); }
    finally { setFriendBusy(""); }
  }
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await loadMyProfile();
      const available = new Set(data.campaigns.map(campaign => campaign.id));
      setProfile({
        ...data,
        display_name: data.display_name || "",
        handle: data.handle || "",
        featured_campaign_ids: data.featured_campaign_ids.filter(id => available.has(id)),
      });
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const profileId = profile?.id;
  const photoKey = profile?.avatar_key;
  useEffect(() => {
    setPhoto("");
    setPhotoError("");
    if (!profileId || !photoKey) return;
    let active = true;
    let objectUrl;
    profilePhotoRequest(avatarUrl(profileId, photoKey))
      .then(result => result.blob())
      .then(blob => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPhoto(objectUrl);
      })
      .catch(() => { if (active) setPhotoError("Your saved photo could not be displayed."); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [profileId, photoKey]);

  function change(field, value) {
    setProfile(current => ({ ...current, [field]: value }));
    setNotice("");
  }

  async function act(label, operation) {
    if (busy) return;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      setError(cause.message || "The change could not be saved.");
    } finally {
      setBusy("");
    }
  }

  async function updatePhoto(file) {
    if (file && file.size > 2 * 1024 * 1024) {
      setError("Choose an image under 2 MB.");
      return;
    }
    await act("photo", async () => {
      const result = await profilePhotoRequest("/api/profile/avatar", {
        method: file ? "PUT" : "DELETE",
        ...(file && { body: file }),
      });
      const key = file ? (await result.json()).key : null;
      setProfile(current => ({ ...current, avatar_key: key }));
      setNotice(file ? "Profile photo saved." : "Profile photo removed.");
    });
  }

  if (loading) return <div className="mx-auto max-w-3xl p-8"><h1 role="status" className="text-3xl font-semibold">Loading your profile…</h1></div>;
  if (!profile) return <div className="mx-auto max-w-3xl space-y-3 p-8">
    <h1 className="text-3xl font-semibold">My Profile</h1>
    <p role="alert">{error}</p>
    <button type="button" className={action} onClick={load}>Retry</button>
  </div>;

  // Only the unambiguous oversize message marks the photo input
  // invalid; generic save failures stay form-level (the form's
  // aria-describedby) rather than blaming a profile field.
  const photoSizeError = error === "Choose an image under 2 MB.";

  return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="font-display text-3xl font-bold">My Profile</h1>
      <Link to={`/u/${profile.id}`} className={action}>View public profile</Link>
    </header>
    <div role="tablist" aria-label="Profile sections" className="flex flex-wrap gap-2" onKeyDown={(e) => handleTablistKeyDown(e, setTab)}>
      {[["profile", "1. Profile"], ["referrals", "2. Referrals"]].map(([id, label]) => <button key={id} type="button" role="tab"
        id={`profile-tab-${id}`} data-tab-id={id} tabIndex={tab === id ? 0 : -1}
        aria-selected={tab === id} aria-controls={`profile-panel-${id}`}
        onClick={() => setTab(id)}
        className={"min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold " + (tab === id
          ? "border-primary bg-primary/10 text-primary"
          : "border-border bg-card hover:border-primary/50")}>{label}</button>)}
    </div>
    {tab === "profile" && <div role="tabpanel" id="profile-panel-profile"
      aria-labelledby="profile-tab-profile" className="space-y-6">
    <section className={panel} aria-label="Permissions and connected accounts"><h2 className="text-xl font-semibold">1. IFund AI & account permissions</h2><p className="text-sm text-muted-foreground">Control AI assistance, platform connections, and optional communications from one place.</p><Link to="/permissions" className={action}>Manage IFund Permissions</Link></section>
    <section className={panel} aria-label="Your media library"><details className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">2. Your media library</summary>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="flex gap-1.5" aria-hidden="true">
          <MediaKindIcon kind="video" className="size-8 [&>svg]:size-4" />
          <MediaKindIcon kind="image" className="size-8 [&>svg]:size-4" />
          <MediaKindIcon kind="audio" className="size-8 [&>svg]:size-4" />
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Generated videos, artwork, and audio auto-save here — private until you publish.</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <MediaLibraryLink />
        <Link to="/media-studio?tab=generator" className={action}>Make media in the Studio</Link>
      </div>
    </details></section>
    <section className={panel} aria-label="Optional campaign email"><details className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">3. Campaign email address</summary><p className="mt-2 text-sm text-muted-foreground">Paid IFund subscribers can request a personal @interplanetaryfund.com campaign email address. Premium plans require an optional additional $1 per month. The address stays inactive until separate recurring payment and mail routing are verified.</p><Link to="/subscriptions#campaign-email" className={action + " mt-3"}>Manage campaign email add-on</Link></details></section>
    <section className={panel} aria-labelledby="profile-account">
      <h2 id="profile-account" className="text-xl font-semibold">4. Account</h2>
      <p className="break-all text-sm text-muted-foreground">{profile.email}</p>
      <div className="flex flex-wrap items-center gap-4">
        {photo ? <img src={photo} alt="Your profile photo" className="size-16 rounded-full object-cover object-[50%_20%]" /> :
          <UserRound aria-hidden="true" className="size-16 rounded-full border border-border p-3" />}
        <label className="min-w-0 flex-1 text-sm font-medium">
          Profile photo
          <input id="profile-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)}
            aria-invalid={photoSizeError || undefined}
            aria-errormessage={photoSizeError ? "profile-form-error" : undefined}
            aria-describedby={photoSizeError ? "profile-photo-help profile-form-error" : "profile-photo-help"}
            className="mt-2 block max-w-full file:mr-2 file:min-h-11 file:rounded-xl file:border-0 file:px-3"
            onChange={event => {
              const file = event.currentTarget.files[0];
              event.currentTarget.value = "";
              if (file) updatePhoto(file);
            }} />
          <span id="profile-photo-help" className="text-xs text-muted-foreground">JPEG, PNG, or WebP. Up to 2 MB.</span>
        </label>
        <DriveImageButton onFile={updatePhoto} disabled={Boolean(busy)} maxBytes={2 * 1024 * 1024} className={action} />
        {photoKey && <button type="button" className={action} disabled={Boolean(busy)} onClick={() => updatePhoto(null)}>Remove photo</button>}
      </div>
      {photoError && <p role="alert" className="text-sm">{photoError}</p>}
    </section>
    <form className={panel} aria-describedby={error && !photoSizeError ? "profile-form-error" : undefined} onSubmit={event => {
      event.preventDefault();
      act("profile", async () => {
        const saved = await saveMyProfile(profile);
        setProfile({ ...saved, display_name: saved.display_name || "", handle: saved.handle || "" });
        setNotice("Profile saved.");
      });
    }}>
      <h2 className="text-xl font-semibold">5. Public profile</h2>
      <fieldset disabled={Boolean(busy)} className="space-y-4 disabled:opacity-75">
        <legend className="sr-only">Profile details</legend>
        <label className="block font-medium">Display name
          <input required={profile.public_profile_enabled} maxLength={100} className={input} value={profile.display_name} onChange={e => change("display_name", e.target.value)} />
        </label>
        <label className="block font-medium">Handle
          <input maxLength={32} pattern="[A-Za-z0-9_\\-]{3,32}" aria-describedby="handle-help" className={input} value={profile.handle} onChange={e => change("handle", e.target.value)} />
          <span id="handle-help" className="mt-1 block text-xs text-muted-foreground">3–32 letters, numbers, underscores, or hyphens.</span>
        </label>
        <label className="block font-medium">Bio
          <textarea maxLength={900} rows={4} className={`${input} py-2`} value={profile.bio} onChange={e => change("bio", e.target.value)} />
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={profile.public_profile_enabled} onChange={e => change("public_profile_enabled", e.target.checked)} />
          Publish my public profile
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={profile.show_posts} onChange={e => change("show_posts", e.target.checked)} />
          Show my posts on my profile
        </label>
        <details className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">Featured campaigns</summary><fieldset className="mt-2 space-y-1">
          <legend className="sr-only">Featured campaigns</legend>
          <p className="text-sm text-muted-foreground">Choose up to six active campaigns you own or follow. Your first selection appears first.</p>
          {profile.campaigns.length === 0 ? <Link to="/discover" className="inline-flex min-h-11 items-center text-primary underline">Discover campaigns</Link> :
            <div className="max-h-56 overflow-y-auto rounded-xl border border-border px-3">
              {profile.campaigns.map(campaign => {
                const selected = profile.featured_campaign_ids;
                const checked = selected.includes(campaign.id);
                return <label key={campaign.id} className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={checked} disabled={!checked && selected.length === 6}
                    onChange={() => change("featured_campaign_ids", checked ? selected.filter(id => id !== campaign.id) : [...selected, campaign.id])} />
                  {campaign.title}
                </label>;
              })}
            </div>}
        </fieldset></details>
        <button type="submit" className="min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground">{busy === "profile" ? "Saving…" : "Save profile"}</button>
      </fieldset>
    </form>
    {error && <p id="profile-form-error" role="alert" className="rounded-xl border border-destructive p-3">{error}</p>}
    {(notice || busy === "photo") && <p role="status" className="text-primary">{notice || "Updating your photo…"}</p>}
    <section className={panel} aria-label="Friends and friend requests"><details open={requests.length > 0} className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">6. Friends &amp; requests{requests.length > 0 ? ` (${requests.length} pending)` : ""}</summary><h2 className="mt-3 text-xl font-semibold">Friends</h2>
      {friends.length === 0 && <p className="text-sm text-muted-foreground">Your accepted friends appear here.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {friends.map(friend => <Link key={friend.member_id} to={`/u/${friend.member_id}`}
          className="inline-flex min-h-11 items-center rounded-xl border border-border bg-background p-3 text-primary underline">
          {friend.display_name}{friend.handle ? ` · @${friend.handle}` : ""}
        </Link>)}
      </div>
    <section aria-label="Friend requests" className="mt-4">
      <h2 className="text-xl font-semibold">Friend requests</h2>
      {requests.length === 0 && <p className="text-sm text-muted-foreground">No pending friend requests.</p>}
      {requests.map(item => <div className="flex flex-wrap items-center gap-3" key={item.member_id}>
        <Link to={`/u/${item.member_id}`} className="inline-flex min-h-11 flex-1 items-center text-primary underline">{item.display_name}</Link>
        <button disabled={!!friendBusy} className={action} onClick={() => decideFriend(item.member_id, "accept")}>Accept</button>
        <button disabled={!!friendBusy} className={action} onClick={() => decideFriend(item.member_id, "decline")}>Decline</button>
      </div>)}
      {friendError && <p role="alert" className="text-sm text-destructive">{friendError}</p>}</section></details></section>
    <section className={panel} aria-label="Account deletion">
      <h2 className="text-xl font-semibold">Close or delete your account</h2>
      <details className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">What deletion does</summary><p className="mt-2 text-sm text-muted-foreground">
        You can initiate an account deletion request here. IFund will verify ownership,
        review active campaigns and payouts, and explain any records that must be
        retained for legal or financial obligations. Requesting deletion does not
        immediately erase confirmed financial records.
      </p></details>
      <Link to="/delete-account"
        className="inline-flex min-h-11 items-center rounded-xl border border-red-600/50 px-4 py-2 text-sm font-semibold text-red-700 dark:text-red-300">
        Request account deletion
      </Link>
    </section>
    <section className={panel}><details className="ifund-stage-card rounded-xl border border-border p-4"><summary className="font-semibold">7. Your workspace</summary>
      <div className="mt-3 flex flex-wrap gap-2">
        {[
          ["/campaigns", "My Campaigns"], ["/following", "Following"], ["/my-blog", "My Blog"],
          ["/permissions", "Manage IFund Permissions"], ["/delete-account", "Delete account & data"], ["/notifications", "Notifications"], ["/help", "Help Center"],
        ].map(([to, label]) => <Link key={to} to={to} className={action}>{label}</Link>)}
      </div></details></section>
    <section className={panel} aria-label="Session">
      <h2 className="text-xl font-semibold">8. Session</h2>
      <p className="text-sm text-muted-foreground">You are signed in as {profile.email}. Signing out ends your session on this browser.</p>
      <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-primary text-primary-foreground px-5 font-semibold shadow hover:bg-primary/90 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => act("sign-out", async () => {
        const { error: signOutError } = await authClient().auth.signOut();
        if (signOutError) throw new Error("Sign-out failed. Try again.");
        navigate("/login", { replace: true });
      })}>{busy === "sign-out" ? "Signing out…" : "Sign out"}</button>
    </section>
    </div>}
    {tab === "referrals" && <div role="tabpanel" id="profile-panel-referrals"
      aria-labelledby="profile-tab-referrals" className="space-y-6">
      <ReferralRewards ownerId={profile.id} />
    </div>}
  </main>;
}

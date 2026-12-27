// Function security guard.
//
// SECURITY DEFINER functions must pin search_path. Stateful definer functions
// are permitted only through a narrow, explicit allowlist and remain subject to
// the pinned-path and explicit-revoke checks below.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));

function walkSql(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkSql(full, out);
    else if (entry.name.endsWith(".sql")) out.push(full);
  }
  return out;
}

const SQL_FILES = walkSql(join(repoRoot, "supabase"));

// Hosted-only functions used by migrations but not defined in this migration
// set. Each must be documented in docs/migration/BLOCKERS.md; the cap prevents
// silent growth of undocumented production dependencies.
const MAX_DOCUMENTED_EXTERNAL_FUNCTIONS = 3;

// Capture guarded function calls in FROM/JOIN and expression positions. Browser
// RLS policies commonly use SELECT/WHERE/AND/OR rather than a FROM clause.
export function calledIfundFunctions(text) {
  const called = new Set();
  for (const match of text.matchAll(
    /(?:from|join|select|where|and|or)\s+(?:public\.)?(ifund_[a-z_]+)\s*\(/gi,
  )) {
    called.add(match[1].toLowerCase());
  }
  return called;
}

// These reviewed functions may be volatile or mutate state. Keep this list
// narrow and explicit: it never exempts a migration, schema, pinned search path
// or PUBLIC-execute revocation. Source review is not production acceptance.
const MUTATING_DEFINER_FUNCTIONS = new Set([
  // Executive-agent credentials (2026-12-15, migration 20261215010000):
  // service-role-only execute (revoked from public/anon/authenticated in
  // the same migration), pinned search_path. authorize checks hash/expiry/
  // revocation/scope/rate-limit and writes only its audit row + last_used;
  // exec_submit_post_draft mirrors ifund_submit_post_draft and only queues
  // a human-review draft. Neither grants admin, payout, or financial
  // authority; scopes are allowlist-constrained in the table CHECK.
  "public.ifund_exec_credential_authorize",
  "public.ifund_exec_submit_post_draft",
  // Owner JWT plus private Worker key; no direct table or financial authority.
  "ifund_workforce_runtime.begin_story",
  "ifund_workforce_runtime.started",
  "ifund_workforce_runtime.finish",
  "ifund_workforce_runtime.cancel_queued",
  "public.ifund_studio_consume_ai_quota",
  "ifund_private.ifund_studio_capture_page_version",
  // Story contracts reviewed independently in PR #210. These private functions
  // enforce confirmed identity, current membership/consent, owner scope and
  // leases or revisions. Executable Postgres tests cover their denial paths;
  // none grants publication, campaign mutation or financial authority.
  "ifund_story_runtime.begin_request",
  "ifund_story_runtime.finish_request",
  "ifund_story_runtime.cancel_draft",
  "ifund_story_runtime.select_suggestion",
  "ifund_story_runtime.revise_wording",
  "ifund_story_runtime.save_preferences",
  "ifund_story_runtime.clear_preferences",
  // Private trigger for existing verified-donation rollups.
  "private.ifund_sync_funding_totals",
  "private.ifund_finalize_paypal_capture",
  "private.ifund_record_verified_paypal_refund",
  "private.ifund_register_paypal_order",
  // R2 private-storage reserve trigger (PR #389, migration
  // 20261126073000): BEFORE INSERT trigger only — reads the two private
  // tables' size sums, takes a transaction-scoped advisory lock, raises
  // when the 4 GiB shared reserve is reached, returns NEW. It writes no
  // table data, pins search_path, and execute is revoked from
  // public/anon/authenticated in the same migration.
  "ifund_private.ifund_r2_private_global_reserve",
  // The member functions derive the caller from auth.uid() and require current
  // terms plus an active, verified account. Editorial writes also check the
  // owning blog and verified publisher role or member entitlement.
  "public.ifund_save_my_profile",
  "public.ifund_set_my_avatar",
  "public.ifund_create_member_blog",
  "public.ifund_save_blog_story",
  // OAuth token writes are service-role-only and persist ciphertext, never
  // browser-supplied connection claims. The member disconnect routine derives
  // auth.uid(), checks active membership and serializes owner/provider changes.
  // provider-connection-lifecycle.test.js executes the grants, owner isolation,
  // disconnect barrier and stale-refresh denial against PostgreSQL.
  "public.ifund_store_provider_connection",
  "public.ifund_store_provider_connection_v2",
  "public.ifund_store_provider_connection_v3",
  "public.ifund_disconnect_provider",
  // Publish receipts + agent post drafts (migration 20261128180000):
  // claim/complete are service-role-only and record only the caller's own
  // publish attempts (owner-scoped by operation_id, no financial authority);
  // submit_post_draft derives the caller from auth.uid(), requires an active
  // account and an owned campaign, and enforces the member's share choice
  // server-side. Posting itself happens only through the worker, never here.
  "public.ifund_publish_claim",
  "public.ifund_publish_complete",
  "public.ifund_submit_post_draft",
  // Inbox/scheduling (migrations 20261217030000/121000/122000, reviewed
  // 2026-12-17): schedule/cancel derive the owner from auth.uid() and
  // check entitlement; claim/complete are owner-session dispatch with
  // receipt boundary; member-mail claim/complete are service-role-only.
  // Public execute revoked in each migration; no financial authority.
  "public.ifund_schedule_post",
  "public.ifund_cancel_scheduled_post",
  "public.ifund_claim_due_scheduled_posts",
  "public.ifund_complete_scheduled_post",
  "public.ifund_member_mail_cancel",
  "public.ifund_member_mail_claim",
  "public.ifund_member_mail_complete",
  // Agent MCP tool permissions (migration 20261218201000, reviewed
  // 2026-12-18): set_tool_permission derives owner from auth.uid() and
  // requires member connection; authorize/complete are service-role-only
  // and write only the tool audit row. Destructive toggles are exact-only
  // in SQL; no financial authority. agent-tool-permissions-db.test.js
  // executes grants, owner isolation, and deny-path audit in PostgreSQL.
  "public.ifund_set_tool_permission",
  "public.ifund_agent_tool_authorize",
  "public.ifund_agent_tool_complete",
  // Atomic, authenticated and rate-capped free image quota from the separately tested pending migration.
  "public.ifund_ai_image_consume_free_quota",
  // Cover-object registration (migration 20261218220000, artwork repair
  // 2026-12-20): derives owner from auth.uid(), requires confirmed active
  // account, exact key/content/byte/sha shape, owner+global 24h ceilings
  // under advisory lock; writes only the caller's own ledger row. Public
  // execute revoked, authenticated only; no financial authority.
  "public.ifund_register_public_cover_object",
  // Existing privileged mutations discovered by the repository-wide definer scan.
  // Each is an exact function name, never a wildcard migration exemption.
  // The separate test below must independently prove explicit PUBLIC revocation;
  // owner/member, admin, or service-role checks remain enforced in the function.
  // Financial RPCs require verified provider/ledger evidence before payout release.
  "private.ifund_apply_verified_paypal_reversal",
  "public.ifund_request_withdrawal",
  "public.ifund_cancel_withdrawal_request",
  "public.ifund_connect_paypal_payout_to_verified_email",
  "public.ifund_disconnect_paypal_payout_destination",
  "public.ifund_internal_prepare_paypal_payout",
  "public.ifund_internal_record_payout_submission",
  "public.ifund_internal_record_payout_submission_outcome",
  "public.ifund_internal_record_payout_state",
  "public.ifund_social_like",
  "public.ifund_social_report",
  "public.ifund_social_review",
  "public.ifund_social_friend",
  "public.ifund_social_reply",
  "public.ifund_social_archive_like",
  "public.ifund_social_archive_report",
  "public.ifund_social_archive_review",
  "public.ifund_social_archive_reply",
  "public.ifund_save_my_social_draft",
  "public.ifund_clear_my_social_draft",
  "public.ifund_echo_send_opted_in_update",
  "public.ifund_save_message_template",
  "public.ifund_delete_message_template",
  "public.ifund_queue_editorial_agent_review",
  "public.ifund_add_editorial_review_comment",
  "public.ifund_record_editorial_worker_turn",
  "public.ifund_claim_editorial_agent_reviews",
  "public.ifund_set_marketing_consent",
  "public.ifund_create_growth_experiment",
  "public.ifund_close_growth_experiment",
  "public.ifund_audit_marketing_consent_change",
  "public.ifund_create_support_ticket",
  "public.ifund_super_admin_close_support_ticket",
  // Private business email mark-read: caller is auth.uid(), authorized
  // against ifund_admin_mail_access; updates only the selected read flag.
  // Direct table grants remain revoked; owner/stranger tests exercise the RPC.
  "public.ifund_admin_mail_set_read",
  "public.ifund_set_nexus_brief_preferences",
  "public.ifund_dispatch_nexus_briefs",
  "public.ifund_acknowledge_editorial_review",
  "public.ifund_set_opportunity_watch",
  "public.ifund_opportunity_watch_source_update",
  "public.ifund_set_story_voice_preferences",
  "public.ifund_add_support_reply",
  // Confirmed active owner only; public links are not OAuth grants. Executable
  // owner/stranger/anonymous cases live in connections-security.test.js.
  "public.ifund_save_public_link",
  "public.ifund_remove_public_link",
  "public.ifund_set_share_choice",
  "public.ifund_set_connection_assistance",
  // Owner-derived conversation state. Writes attesting an agent require the
  // private Worker credential; corrections/deletions cannot affect strangers.
  // team-context-db.test.js executes those boundaries and replay denials.
  "public.ifund_team_record_user",
  "public.ifund_team_record_agent",
  "public.ifund_team_erase",
  "public.ifund_team_correct",
  // Trigger-only functions: no browser EXECUTE grant. Quota, receipt, owner,
  // revocation and orphan guards execute in campaign-documents-db.test.js.
  "public.ifund_campaign_documents_guard",
  "public.ifund_campaign_document_deletion_guard",
  "public.ifund_campaign_document_metadata_delete_guard",
  "public.ifund_campaign_documents_prevent_orphans",
  // Review is a separate super-admin operation bound to an active session.
  // Inventory and preflight are read-only PL/pgSQL routines whose default
  // volatility also requires review here. No function erases an account or
  // marks deletion complete; private-document-erasure.test.js covers gates.
  "public.ifund_super_admin_review_private_document_cleanup",
  "public.ifund_super_admin_private_document_inventory",
  "public.ifund_admin_account_erasure_preflight",
  // Deletion initiation is owner-derived and idempotent, including an
  // authenticated anonymous guest; it grants no direct erasure authority.
  // The queue checks the verified super-admin role before any cross-user read.
  "public.ifund_request_account_deletion",
  "public.ifund_super_admin_account_deletion_queue",
  // Owner-derived, bounded content-block preferences; no financial effect.
  // Blocking needs an active confirmed account and a published organizer;
  // unblocking remains available without an active membership requirement.
  // Owner-only verified signup trial/code issuance, one-time referral claim,
  // and trigger-only published-campaign qualification. No paid-plan grant.
  // Fifteen-item trial AI content counter is owner scoped; manual tools are not charged.
  "public.ifund_trial_ai_generation_reserve",
  "public.ifund_trial_ai_generation_complete",
  "public.ifund_trial_ai_generation_release",
  "public.ifund_trial_ai_generation_status",
  // Verified-paid monthly counterpart of the reviewed trial counter above.
  // Reviewed 2026-11-22 against migration 20261122150000: owner is derived
  // from auth.uid() (anonymous and inactive accounts rejected), entitlement
  // requires current terms plus a provider-verified paid payment or admin
  // grant, rows are owner-scoped and idempotent under an advisory lock, and
  // usage is capped at 50 per verified payment. EXECUTE is revoked from
  // public/anon/authenticated and granted to authenticated only. No ledger,
  // payout, refund or cross-user authority.
  "public.ifund_ai_content_reserve",
  "public.ifund_ai_content_complete",
  "public.ifund_ai_content_status",
  // Trusted service-role counterpart of ifund_ai_content_complete for the
  // concierge video return (migration 20261128010000, reviewed 2026-11-28).
  // The completion logic is identical and owner-scoped, but the owner is a
  // parameter because the secret-authenticated return path holds no member
  // JWT. EXECUTE is revoked from public/anon/authenticated and granted to
  // service_role ONLY; the sole caller is the Worker, after the pickup
  // secret verified the returning agent and the service-role job row proved
  // which owner the request reference belongs to. It can only transition
  // that owner's own reserved generation rows to completed — no reserve, no
  // cross-user, ledger, payout or refund authority.
  "public.ifund_ai_content_complete_for_owner",
  // Provider-confirmed Premium entitlement trigger (migration 20261122152000).
  // Fires only after signed service-role intent updates, requires verified
  // merchant control and an unrefunded live $4.99 ledger receipt for the exact
  // owner-authorized plan, writes only that member's entitlement row, and is
  // revoked from public/anon/authenticated with no EXECUTE grant at all.
  "ifund_subscription_runtime.sync_verified_premium_entitlement",
  // Weekly agent training control plane. Job start/claim/finish and agent
  // claims revoke public/anon/authenticated EXECUTE and grant only service_role;
  // review_candidate requires the verified super-admin RPC plus an independent
  // passing evaluation. Report and routing functions are trigger-only with no
  // browser EXECUTE grant. See WEEKLY_TRAINING_RUNTIME_20261122.md and the
  // 2026112210*_ifund_training_* migrations. No payment or publication effect.
  "public.ifund_training_start",
  "public.ifund_training_claim",
  "public.ifund_training_finish",
  "public.ifund_training_claim_agent",
  "public.ifund_training_review_candidate",
  "ifund_training.build_weekly_report",
  "ifund_training.route_new_skill_candidate",
  "public.ifund_agent_referral_status",
  "public.ifund_claim_campaign_referral",
  "public.ifund_credit_published_referral",
  "public.ifund_mobile_block_organizer",
  "public.ifund_mobile_unblock_organizer",
  // Restored specialist contracts were matched against all 55 hosted function
  // bodies before source integration. Their executable *-agent-db tests cover
  // owner/lifecycle/entitlement denial, leases, receipt replay and atomic bulk
  // changes. Delivery also rechecks the reviewed audience and current opt-out;
  // provider connection requests cannot execute OAuth, publishing or payments.
  "ifund_strategy_runtime.begin_request",
  "ifund_strategy_runtime.finish_request",
  "ifund_strategy_runtime.bulk_update",
  "ifund_growth_runtime.begin_request",
  "ifund_growth_runtime.finish_request",
  "ifund_growth_runtime.bulk_update",
  "ifund_communications_runtime.save_draft",
  "ifund_communications_runtime.save_owner",
  "ifund_communications_runtime.begin_request",
  "ifund_communications_runtime.finish_request",
  "ifund_communications_runtime.cancel",
  "ifund_communications_runtime.prepare_send",
  "ifund_communications_runtime.send",
  "ifund_connections_runtime.grant_help",
  "ifund_connections_runtime.request_action",
  "ifund_connections_runtime.change_selected",
  "ifund_connections_runtime.campaign_deleted",
  // Operations-room and recent tooling definers, each reviewed with its
  // migration authors. These are admin/owner/worker-scoped: verified
  // identities, active accounts and confirmed terms or super-admin checks.
  // None grants publication, campaign mutation or financial authority, and
  // PUBLIC execute is revoked or granted to `authenticated` only where the
  // migration audit guard convention requires it.
  "public.ifund_guard_managed_campaign_content",
  "public.ifund_creator_mandate_sync_campaign_draft",
  "public.ifund_reserve_agent_question",
  "public.ifund_complete_agent_question",
  "public.ifund_release_agent_question",
  "public.ifund_notification_delivery_selfcheck",
  "public.ifund_schedule_inapp_reminder",
  "public.ifund_cancel_inapp_reminder",
  "public.ifund_dispatch_inapp_reminders",
  "public.ifund_set_campaign_email_option",
  "public.ifund_receive_paid_campaign_email",
  "public.ifund_set_campaign_email_campaign",
  "public.ifund_begin_campaign_email_checkout",
  "public.ifund_admin_review_outreach_candidate",
  "public.ifund_cancel_account_deletion",
  // What-If Mission definers (Nov 20, upstream migrations): owner-scoped
  // reviewed-plan writes with optimistic-revision guards, owner-verified
  // campaign bridges, owner-scoped audit triggers and tentative resource
  // bookmarks; none is financial, cross-owner or publication-authorizing, and
  // the upstream migrations revoke PUBLIC execute for these definers.
  "public.ifund_mission_save_reviewed_plan",
  "public.ifund_mission_link_owned_campaign",
  "public.ifund_mission_audit_change",
  "public.ifund_mission_bookmark_verified_resource",
  // Operations-room background runtime (Nov 20, upstream migrations):
  // token-gated bot claims against the private room, with a hard daily
  // claim cap, plus run completion and failure. Revoked from public.
  "public.ifund_ops_bot_claim",
  "public.ifund_ops_bot_complete",
  "public.ifund_ops_bot_fail",
  // Disaster-response Phase 1 (migration 20261126190000). The answer RPC
  // derives the caller from auth.uid(), only touches the caller's own
  // pending check-in, and on 'yes' sets the campaign's disaster_relief flag
  // plus one promotion-draft review row; re-answering is a no-op. The
  // authorize function is volatile plpgsql only because the vault lookup
  // must be dynamic SQL so the migration applies where vault is absent
  // (PGlite); it reads one vault secret, writes nothing, and executes for
  // service_role only. The revoke RPC is verified-super-admin only: it
  // clears the flag and deletes not-yet-posted disaster promotion drafts.
  // disaster-response-db.test.js covers all three.
  "public.ifund_disaster_authorize",
  "public.ifund_disaster_checkin_answer",
  "public.ifund_disaster_revoke_relief",
  // Live-RPC reconciliation (migration 20261202010000, 2026-12-02): both
  // functions are live-verified production definitions, not new behaviour.
  // ifund_device_rate_limit is the atomic fixed-window limiter for the
  // geocode/media/document workers: it writes only its own rate-limit
  // bucket row (key/window_start/count), rejects non-SHA-256 bucket hashes
  // and out-of-range limits/windows, pins search_path, and EXECUTE is
  // revoked from public/anon/authenticated and granted to service_role
  // ONLY. tests/live-rpc-reconciliation-db.test.js covers the limit,
  // rejection and window-reset paths.
  // ifund_create_auth_profile is the AFTER INSERT trigger function on
  // auth.users: it inserts only the new user's own profile row
  // (ON CONFLICT DO NOTHING, lifecycle_provenance 'supabase_auth_signup')
  // and EXECUTE is granted to supabase_auth_admin only. The trigger wiring
  // is covered by the same test.
  "public.ifund_device_rate_limit",
  "public.ifund_create_auth_profile",
  // Planets (migration 20261213010000, reviewed 2026-12-14): wallet/upvote/
  // feature derive the caller from auth.uid(), require an active verified
  // member (ifund_social_member_ok), validate amount/target/idempotency-key
  // bounds, serialize per user with an advisory lock, check balance under
  // FOR UPDATE, and write only the caller's own wallet/ledger rows (feature
  // additionally requires owning the target). Planets are lifetime
  // points/status only, never cash. credit_purchase is revoked from
  // public/anon/authenticated and granted to service_role only (migration
  // 20261214000000); provider_ref uniqueness makes crediting idempotent.
  // tests/planets-db.test.js covers denial, idempotency and balance paths.
  "public.ifund_planet_wallet",
  "public.ifund_planet_upvote",
  "public.ifund_planet_feature",
  "public.ifund_planet_credit_purchase",
  // Training control plane (migration 20261213220000, reviewed 2026-12-14):
  // live definitions recorded verbatim; they mutate only ifund_training
  // cycle/session/briefing state, validate payload shape/size, and grant no
  // campaign, publication or financial authority. The sole caller is the
  // ifund-weekly-agent-training edge function using the service role key;
  // migration 20261214000000 revokes public/anon/authenticated and grants
  // service_role only (the reconciliation file carried no grants at all).
  "public.ifund_training_optimized_claim",
  "public.ifund_training_optimized_finish",
  "public.ifund_training_optimized_plan_claim",
  "public.ifund_training_optimized_plan_finish",
  "public.ifund_training_optimized_release",
  "public.ifund_training_optimized_start",
  "public.ifund_training_optimized_sync",
  "public.ifund_training_peer_claim",
  "public.ifund_training_peer_finish",
  // Post accessibility metadata (migration 20261214010000, reviewed
  // 2026-12-14 during queue integration): set derives the caller from
  // auth.uid(), requires an allowed member with current terms and explicit
  // publish consent, and writes only metadata for the caller's own visible
  // video post with an exact media hash and bounded caption cues; remove
  // deletes only the caller's own post metadata; clear is trigger-only
  // (EXECUTE revoked from public/anon/authenticated, no grant) and deletes
  // metadata when a post's media or author changes. No financial,
  // cross-owner or publication authority beyond the owner's own metadata.
  "public.ifund_set_post_accessibility",
  "public.ifund_remove_post_accessibility",
  "public.ifund_clear_changed_post_accessibility",
  // Editorial featuring (owner decision 2026-12-14, migration
  // 20261214230000): submit derives the caller from auth.uid(), requires an
  // active verified account, own active campaign, and paid Premium via
  // resolve_access; pick requires a verified admin and a paid-Premium (or
  // explicitly grandfathered) campaign owner; end is owner-or-admin scoped.
  // Writes touch only ifund_editorial_features; no financial, external
  // publication, or cross-owner campaign authority. Covered by
  // tests/tier-access-db.test.js denial paths.
  "public.ifund_editorial_feature_submit",
  "public.ifund_editorial_feature_pick",
  "public.ifund_editorial_feature_end",
  // Member mailbox (tier-final 2026-12-15, migration 20261215010000):
  // caller derived from auth.uid(); both require an ACTIVE mailbox
  // (Premium + verified $1 add-on, or Unlimited included) via
  // ifund_member_mail_access; set_read updates only the caller's own
  // iFund Email inbox rows; compose inserts only into the caller's own
  // queued outbox with idempotency -- it sends nothing externally and
  // grants no financial or cross-owner authority. Covered by
  // tests/tier-access-db.test.js denial paths.
  "public.ifund_member_mail_set_read",
  "public.ifund_member_mail_compose",
]);

// Dec 18–19 source review: unlike older historical entries, these are
// pinned to the exact migration + function pair, so a later CREATE OR
// REPLACE does not silently inherit this exception. Review authorizes
// the scoped definer mutation, not deployed runtime behavior. The
// independent role assertions below check the actual local grants.
const REVIEWED_DEC1819_DEFINERS = new Map([
  // Private checkpoints/reports: owner_id is always auth.uid(), active
  // verified member guard, payload constraints, checkpoint idempotency
  // unique owner + workflow_ref. Only the member's own private rows
  // may be read/written; campaign_id is metadata, not a verified grant
  // to access a campaign. Neither function changes campaign content or
  // finances. Unvalidated campaign_id and durable quota are hardening
  // follow-ups, not proof of campaign authority.
  ["supabase/migrations/20261218210000_ifund_agent_checklist_workflows.sql: public.ifund_save_checklist_workflow", "member"],
  ["supabase/migrations/20261218210000_ifund_agent_checklist_workflows.sql: public.ifund_save_analysis_report", "member"],
  // Notification fan-out helper is internal, not a client-callable RPC.
  // Trigger-only mutations write notification rows from existing inbound
  // mail, moderation/support, inbox and terminal outbox events; canonical
  // keys deduplicate. Audience is the stored owner, explicitly granted
  // business-mail readers, or confirmed non-anonymous super-admins
  // (server app_metadata, not email or client metadata). Source grants
  // revoke all client roles; no dispatch/payment/campaign permission.
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_notify_super_admins", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_admin_mail_arrival_notice", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_inbox_arrival_notice", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_moderation_report_notice", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_support_request_notice", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_support_member_reply_notice", "internal"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_outbox_terminal_notice", "internal"],
  ["supabase/migrations/20261219260000_ifund_internal_mail_completion.sql: public.ifund_outbox_terminal_notice", "internal"],
  // Issue reports derive reporter from confirmed non-anonymous auth.uid();
  // length/proof constraints, 10/hr count, writes only own issue and
  // internal admin notice. Count check is not atomic under parallel
  // submissions and source does not require active lifecycle; hardening
  // follow-up is recorded, not an assertion of rate-limit completeness.
  // Transitions require verified super-admin or service role, lock the
  // issue row, prevent verified rollback and require proof+note before
  // the deduplicated notice. The replacement additionally allowlists
  // internal proof routes and excludes the reporter from admin fan-out.
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_issue_report", "member"],
  ["supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql: public.ifund_issue_transition", "member"],
  ["supabase/migrations/20261219240000_ifund_issue_confirmation_dedupe_proof_allowlist.sql: public.ifund_issue_report", "member"],
  ["supabase/migrations/20261219240000_ifund_issue_confirmation_dedupe_proof_allowlist.sql: public.ifund_issue_transition", "member"],
  // Incoming mail mirror: trigger only on the service-role business
  // messages table; derive owner exclusively from persisted mailbox ID
  // and known auth.users UUID; fail closed if no valid mailbox owner.
  ["supabase/migrations/20261219250000_ifund_business_mail_schema_commit.sql: business_mail.sync_message_to_inbox", "internal"],
  // Business reply: checks auth.uid() using explicit private ACL or
  // verified server app_metadata super-admin; derives selected original
  // sender, recipient and subject server-side; validates body and key,
  // queues idempotently, marks read/audits; never dispatches. Existing
  // ACL gate lacks active-lifecycle check (hardening follow-up).
  // Route attestation: verified super-admin/service role, bounded evidence,
  // entitlement + exact opted-in alias candidate; audit + update routing
  // timestamp only, never creating entitlement/payment evidence.
  ["supabase/migrations/20261219260000_ifund_internal_mail_completion.sql: public.ifund_admin_mail_reply", "member"],
  ["supabase/migrations/20261219260000_ifund_internal_mail_completion.sql: public.ifund_attest_email_routing", "member"],
]);

/** Every create [or replace] function header, with its body terminator. */
function functionHeaders(
  files = SQL_FILES,
  readSql = (file) => readFileSync(file, "utf8"),
) {
  const found = [];
  for (const file of files) {
    const text = readSql(file);
    const pattern =
      /create\s+(?:or\s+replace\s+)?function\s+([a-zA-Z0-9_.]+)\s*\([^)]*\)/gi;
    for (const match of text.matchAll(pattern)) {
      const after = text.slice(match.index + match[0].length);
      // Migrations also use $fn$, $ifund$ and other named dollar quotes.
      // Never let a body's SQL or comments masquerade as header attributes.
      const terminator = after.search(/\bas\s+\$(?:[a-z_][a-z0-9_]*)?\$/i);
      const header =
        terminator === -1 ? after.slice(0, 800) : after.slice(0, terminator);
      found.push({
        name: match[1],
        file: file.slice(repoRoot.length),
        header,
        definer: /security\s+definer/i.test(header),
        pinned: /set\s+search_path/i.test(header),
        source: text,
        offset: match.index,
      });
    }
  }
  return found;
}

test("named dollar quotes cannot hide an unpinned volatile definer behind body text", () => {
  for (const quote of ["$$", "$fn$", "$ifund$", "$team_correct$"]) {
    const [fn] = functionHeaders(
      [join(repoRoot, "fixture.sql")],
      () => `
      create function public.unreviewed() returns void
      language plpgsql security definer as ${quote}
      begin
        -- stable; set search_path = ''; these are not header attributes.
        null;
      end ${quote};
    `,
    );
    assert.equal(fn.definer, true);
    assert.equal(fn.pinned, false);
    assert.doesNotMatch(fn.header, /\bstable\b/i);
    assert.equal(MUTATING_DEFINER_FUNCTIONS.has(fn.name), false);
  }
});

test("the migration set defines functions at all", () => {
  const functions = functionHeaders();
  assert.ok(
    functions.length >= 3,
    "expected to find functions, found " + functions.length,
  );
});

test("every SECURITY DEFINER function pins its search_path", () => {
  const offenders = functionHeaders()
    .filter((f) => f.definer && !f.pinned)
    .map((f) => f.file + ": " + f.name);
  assert.deepEqual(
    offenders,
    [],
    "these SECURITY DEFINER functions resolve names through the caller's search_path:\n  " +
      offenders.join("\n  "),
  );
});

test("SECURITY DEFINER functions are read-only unless explicitly allowlisted", () => {
  const offenders = functionHeaders()
    .filter(
      (fn) =>
        fn.definer &&
        !/language\s+sql|\bstable\b/i.test(fn.header) &&
        !MUTATING_DEFINER_FUNCTIONS.has(fn.name) &&
        !REVIEWED_DEC1819_DEFINERS.has(fn.file + ": " + fn.name),
    )
    .map((fn) => fn.file + ": " + fn.name);
  assert.deepEqual(
    offenders,
    [],
    "Mutating SECURITY DEFINER functions require explicit review",
  );
});

test("reviewed Dec 18–19 definer exceptions require exact definitions and scoped client grants", () => {
  const functions = functionHeaders();
  for (const [reference, access] of REVIEWED_DEC1819_DEFINERS) {
    const matching = functions.filter(fn => fn.file + ": " + fn.name === reference);
    assert.equal(matching.length, 1, reference + " exact reviewed definition");
    const [fn] = matching;
    assert.ok(fn.definer && fn.pinned, reference + " pinned definer");
    const escaped = fn.name.replaceAll(".", "\\.");
    // Each of these migration definitions declares its own explicit
    // signature revoke and (when authorized) authenticated grant.
    const revoke = new RegExp("revoke\\s+all\\s+on\\s+function\\s+" + escaped +
      "\\s*\\([^)]*\\)\\s+from\\s+([^;]+);", "i").exec(fn.source);
    assert.ok(revoke, reference + " explicit revoke");
    const revoked = revoke[1].toLowerCase().split(/\s*,\s*/).map(role => role.trim());
    assert.ok(revoked.includes("public") && revoked.includes("anon"), reference + " public/anon revoked");
    const grantPattern = new RegExp("grant\\s+execute\\s+on\\s+function\\s+" + escaped +
      "\\s*\\([^)]*\\)\\s+to\\s+([^;]+);", "gi");
    const granted = [...fn.source.matchAll(grantPattern)].flatMap(match =>
      match[1].toLowerCase().split(/\s*,\s*/).map(role => role.trim()));
    if (access === "internal") {
      assert.ok(revoked.includes("authenticated"), reference + " authenticated explicitly revoked");
      assert.deepEqual(granted, [], reference + " no client or service direct grant");
    } else {
      assert.deepEqual(granted, ["authenticated"], reference + " authenticated RPC grant only");
    }
  }
});

test("execute on a definer function is revoked from public before being granted", () => {
  const grants = SQL_FILES.map((f) => readFileSync(f, "utf8")).join("\n");
  for (const fn of functionHeaders().filter((f) => f.definer)) {
    const bare = fn.name.replace(/^[a-zA-Z0-9_]+\./, "");
    const explicitRevoke = new RegExp(
      "revoke\\s+all\\s+on\\s+function\\s+(?:[a-zA-Z0-9_]+\\.)?" +
        bare +
        "\\s*\\(",
      "i",
    ).test(grants);
    const schema = fn.name.includes(".") ? fn.name.split(".")[0] : "public";
    // A schema-wide revoke must follow this definition in the same migration.
    // A revoke in an earlier migration cannot protect a future new function.
    const schemaRevoke = new RegExp(
      "revoke\\s+all\\s+on\\s+all\\s+functions\\s+in\\s+schema\\s+" +
        schema +
        "\\s+from\\s+[^;]*\\bpublic\\b",
      "i",
    ).test(fn.source.slice(fn.offset));
    // Some established social RPCs are revoked through a bounded dynamic
    // list in one DO block. Accept it only when the exact signature occurs
    // in that list and the block executes revoke before grant.
    const groupedRevoke = [
      ...grants.matchAll(
        /revoke\s+all\s+on\s+function\s+([^;]+?)\s+from\s+[^;]+;/gi,
      ),
    ].some((match) => new RegExp("\\b" + bare + "\\s*\\(", "i").test(match[1]));
    const dynamicRevoke =
      fn.source.includes("'" + bare + "(") &&
      /foreach f in array array\[/i.test(fn.source) &&
      /execute\s+'revoke all on function public\.'\s*\|\|\s*f\s*\|\|\s*' from public,anon,authenticated'/i.test(
        fn.source,
      );
    assert.ok(
      explicitRevoke || groupedRevoke || schemaRevoke || dynamicRevoke,
      fn.name +
        " is SECURITY DEFINER but never has execute revoked from public",
    );
  }
});

test("function dependency scanning covers expression-call contexts", () => {
  const sample = [
    "select * from public.ifund_from_function();",
    "join ifund_join_function() on true",
    "select public.ifund_select_function()",
    "where ifund_where_function() = true",
    "and public.ifund_and_function()",
    "or ifund_or_function()",
  ].join("\n");

  assert.deepEqual([...calledIfundFunctions(sample)], [
    "ifund_from_function",
    "ifund_join_function",
    "ifund_select_function",
    "ifund_where_function",
    "ifund_and_function",
    "ifund_or_function",
  ]);
});

test("functions this repository calls but does not define are recorded", () => {
  const defined = new Set(
    functionHeaders().map((f) => f.name.split(".").pop().toLowerCase()),
  );
  const called = new Set();
  for (const file of SQL_FILES) {
    for (const name of calledIfundFunctions(readFileSync(file, "utf8"))) {
      called.add(name);
    }
  }
  const undocumented = [...called].filter((c) => !defined.has(c));
  const doc = readFileSync(
    join(repoRoot, "docs/migration/BLOCKERS.md"),
    "utf8",
  );
  for (const name of undocumented) {
    assert.ok(
      doc.includes(name),
      name +
        " is called but not defined in any migration, and is not recorded in BLOCKERS.md",
    );
  }
  assert.ok(
    undocumented.length <= MAX_DOCUMENTED_EXTERNAL_FUNCTIONS,
    "expected at most " +
      MAX_DOCUMENTED_EXTERNAL_FUNCTIONS +
      " documented externally-defined function dependencies, found " +
      undocumented.length +
      ": " +
      undocumented.join(", "),
  );
});

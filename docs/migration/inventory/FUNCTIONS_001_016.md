> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Functions 1–16: source static inventory
Derived from interplanetarysister/interplanetary-fund2@main. Caller relationships beyond inline function invokes are not verified; no secrets or live calls inspected.

## acknowledgeConnectionIssue
Source: [base44/functions/acknowledgeConnectionIssue/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/acknowledgeConnectionIssue/entry.ts). Purpose (name-based, confirm behavior): acknowledge Connection Issue.
Entities: PlatformConnection. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## activateSubscriptionCheckout
Source: [base44/functions/activateSubscriptionCheckout/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/activateSubscriptionCheckout/entry.ts). Purpose (name-based, confirm behavior): activate Subscription Checkout.
Entities: PayPalBillingWebhook, FeatureFlag. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## adminApiConnectionIntake
Source: [base44/functions/adminApiConnectionIntake/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/adminApiConnectionIntake/entry.ts). Purpose (name-based, confirm behavior): admin Api Connection Intake.
Entities: AdminApiConnectionIntake. Function invocations: none detected. Built-ins: InvokeLLM. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## adminCampaignControl
Source: [base44/functions/adminCampaignControl/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/adminCampaignControl/entry.ts). Purpose (name-based, confirm behavior): admin Campaign Control.
Entities: Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## adminOAuthProviderReadiness
Source: [base44/functions/adminOAuthProviderReadiness/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/adminOAuthProviderReadiness/entry.ts). Purpose (name-based, confirm behavior): admin OAuth Provider Readiness.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## adminUpdateUserRole
Source: [base44/functions/adminUpdateUserRole/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/adminUpdateUserRole/entry.ts). Purpose (name-based, confirm behavior): admin Update User Role.
Entities: User. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## analyzeGrantApplication
Source: [base44/functions/analyzeGrantApplication/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/analyzeGrantApplication/entry.ts). Purpose (name-based, confirm behavior): analyze Grant Application.
Entities: GrantApplication, Institution, InstitutionOpportunity, Campaign, Recommendation, Notification. Function invocations: none detected. Built-ins: InvokeLLM. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## applyAgentContentDraft
Source: [base44/functions/applyAgentContentDraft/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/applyAgentContentDraft/entry.ts). Purpose (name-based, confirm behavior): apply Agent Content Draft.
Entities: AgentContentDraft, Campaign, PlatformConnection, UserBlog, DiscussionPost, CommunityMember, BlogEntry, PublicProfile. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## applyInstitutionOpportunity
Source: [base44/functions/applyInstitutionOpportunity/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/applyInstitutionOpportunity/entry.ts). Purpose (name-based, confirm behavior): apply Institution Opportunity.
Entities: InstitutionOpportunity, Institution, Campaign, GrantApplication, Notification. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## auditAdminAgentGateway
Source: [base44/functions/auditAdminAgentGateway/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/auditAdminAgentGateway/entry.ts). Purpose (name-based, confirm behavior): audit Admin Agent Gateway.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## authorizeCollectAndWithdraw
Source: [base44/functions/authorizeCollectAndWithdraw/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/authorizeCollectAndWithdraw/entry.ts). Purpose (name-based, confirm behavior): authorize Collect And Withdraw.
Entities: ExternalCollectionAuthorization. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## authorizeConnectionAi
Source: [base44/functions/authorizeConnectionAi/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/authorizeConnectionAi/entry.ts). Purpose (name-based, confirm behavior): authorize Connection Ai.
Entities: PlatformConnection. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## broadcastPosts
Source: [base44/functions/broadcastPosts/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/broadcastPosts/entry.ts). Purpose (name-based, confirm behavior): broadcast Posts.
Entities: Campaign, DistributedPost, PlatformConnection. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: APP_USER_CONNECTOR_LINKEDIN_ID. Other callers: UNKNOWN pending frontend search.

## cancelPayPalSubscription
Source: [base44/functions/cancelPayPalSubscription/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/cancelPayPalSubscription/entry.ts). Purpose (name-based, confirm behavior): cancel Pay Pal Subscription.
Entities: PayPalSubscriptionIntent. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## capturePayPalOrder
Source: [base44/functions/capturePayPalOrder/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/capturePayPalOrder/entry.ts). Purpose (name-based, confirm behavior): capture Pay Pal Order.
Entities: Campaign, FinancialOperation, HoldingLedgerEntry. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: PAYPAL_MODE. Other callers: UNKNOWN pending frontend search.

## checkUsernameAvailability
Source: [base44/functions/checkUsernameAvailability/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/checkUsernameAvailability/entry.ts). Purpose (name-based, confirm behavior): check Username Availability.
Entities: User. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

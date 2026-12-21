> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Functions 145–160: source static inventory
Derived from interplanetarysister/interplanetary-fund2@main. Caller relationships beyond inline function invokes are not verified.

## runSocialAutopilot
Source: [base44/functions/runSocialAutopilot/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/runSocialAutopilot/entry.ts). Purpose (name-based, confirm behavior): run Social Autopilot.
Entities: WritingResearchBrief, User, DistributedPost, Campaign, ScheduledAutoPostPermit, AgentActivity. Function invocations: none detected. Built-ins: InvokeLLM. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## saveCampaign
Source: [base44/functions/saveCampaign/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/saveCampaign/entry.ts). Purpose (name-based, confirm behavior): save Campaign.
Entities: Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## saveConnectionCredentials
Source: [base44/functions/saveConnectionCredentials/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/saveConnectionCredentials/entry.ts). Purpose (name-based, confirm behavior): save Connection Credentials.
Entities: PlatformConnection, User, Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## sendCommunication
Source: [base44/functions/sendCommunication/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/sendCommunication/entry.ts). Purpose (name-based, confirm behavior): send Communication.
Entities: Campaign, Donation, User, Notification, Message. Function invocations: none detected. Built-ins: SendEmail. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## sendPublicContactMessage
Source: [base44/functions/sendPublicContactMessage/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/sendPublicContactMessage/entry.ts). Purpose (name-based, confirm behavior): send Public Contact Message.
Entities: NONE detected. Function invocations: none detected. Built-ins: SendEmail. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## setConnectionAiToggle
Source: [base44/functions/setConnectionAiToggle/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/setConnectionAiToggle/entry.ts). Purpose (name-based, confirm behavior): set Connection Ai Toggle.
Entities: PlatformConnection. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## setUnifiedOboConsent
Source: [base44/functions/setUnifiedOboConsent/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/setUnifiedOboConsent/entry.ts). Purpose (name-based, confirm behavior): set Unified Obo Consent.
Entities: PlatformConnection, AgentDelegation. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## setUsername
Source: [base44/functions/setUsername/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/setUsername/entry.ts). Purpose (name-based, confirm behavior): set Username.
Entities: User. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## setupPayPalSubscriptionWebhook
Source: [base44/functions/setupPayPalSubscriptionWebhook/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/setupPayPalSubscriptionWebhook/entry.ts). Purpose (name-based, confirm behavior): setup Pay Pal Subscription Webhook.
Entities: PayPalBillingWebhook. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## startPremiumTrial
Source: [base44/functions/startPremiumTrial/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/startPremiumTrial/entry.ts). Purpose (name-based, confirm behavior): start Premium Trial.
Entities: User. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## startStripeConnectOnboarding
Source: [base44/functions/startStripeConnectOnboarding/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/startStripeConnectOnboarding/entry.ts). Purpose (name-based, confirm behavior): start Stripe Connect Onboarding.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## stripeWebhook
Source: [base44/functions/stripeWebhook/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/stripeWebhook/entry.ts). Purpose (name-based, confirm behavior): stripe Webhook.
Entities: WebhookEvent, Campaign, StripeReversalHold, FinancialOperation, User, Donation, Notification. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. Other callers: UNKNOWN pending frontend search.

## syncConnections
Source: [base44/functions/syncConnections/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncConnections/entry.ts). Purpose (name-based, confirm behavior): sync Connections.
Entities: DistributedPost, ScheduledAutoPostPermit, Campaign, PlatformConnection, User, Notification. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncExternalFunds
Source: [base44/functions/syncExternalFunds/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncExternalFunds/entry.ts). Purpose (name-based, confirm behavior): sync External Funds.
Entities: Campaign, PlatformConnection, ExternalFundObservation. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncFromConvex
Source: [base44/functions/syncFromConvex/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncFromConvex/entry.ts). Purpose (name-based, confirm behavior): sync From Convex.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncGitHub
Source: [base44/functions/syncGitHub/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncGitHub/entry.ts). Purpose (name-based, confirm behavior): sync Git Hub.
Entities: GitHubSyncCheckpoint, PlatformAccessRegistry, User, Notification. Function invocations: none detected. Built-ins: none detected. External hosts in source: api.github.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

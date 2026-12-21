> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Functions 65–80: source static inventory
Derived from interplanetarysister/interplanetary-fund2@main. Caller relationships beyond inline function invokes are not verified.

## getFundraisingMode
Source: [base44/functions/getFundraisingMode/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getFundraisingMode/entry.ts). Purpose (name-based, confirm behavior): get Fundraising Mode.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getLiveProviderStatus
Source: [base44/functions/getLiveProviderStatus/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getLiveProviderStatus/entry.ts). Purpose (name-based, confirm behavior): get Live Provider Status.
Entities: FeatureFlag, PlatformAccessRegistry. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getMyGiving
Source: [base44/functions/getMyGiving/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getMyGiving/entry.ts). Purpose (name-based, confirm behavior): get My Giving.
Entities: Donation. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getOwnerDonorDirectory
Source: [base44/functions/getOwnerDonorDirectory/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getOwnerDonorDirectory/entry.ts). Purpose (name-based, confirm behavior): get Owner Donor Directory.
Entities: Campaign, Donation. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getOwnerFinancialLedger
Source: [base44/functions/getOwnerFinancialLedger/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getOwnerFinancialLedger/entry.ts). Purpose (name-based, confirm behavior): get Owner Financial Ledger.
Entities: FinancialOperation, HoldingLedgerEntry, Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getPayPalConfig
Source: [base44/functions/getPayPalConfig/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getPayPalConfig/entry.ts). Purpose (name-based, confirm behavior): get Pay Pal Config.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_MODE. Other callers: UNKNOWN pending frontend search.

## getPayPalPayoutReadiness
Source: [base44/functions/getPayPalPayoutReadiness/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getPayPalPayoutReadiness/entry.ts). Purpose (name-based, confirm behavior): get Pay Pal Payout Readiness.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: api-m.paypal.com. Secret **names only**: PAYPAL_MODE, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET. Other callers: UNKNOWN pending frontend search.

## getPayPalSubscriptionOptions
Source: [base44/functions/getPayPalSubscriptionOptions/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getPayPalSubscriptionOptions/entry.ts). Purpose (name-based, confirm behavior): get Pay Pal Subscription Options.
Entities: NonprofitSubscriptionApproval, PayPalBillingWebhook, SubscriptionPlanMapping. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getPaymentCapabilities
Source: [base44/functions/getPaymentCapabilities/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getPaymentCapabilities/entry.ts). Purpose (name-based, confirm behavior): get Payment Capabilities.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_MODE. Other callers: UNKNOWN pending frontend search.

## getSharedConnectorStatus
Source: [base44/functions/getSharedConnectorStatus/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getSharedConnectorStatus/entry.ts). Purpose (name-based, confirm behavior): get Shared Connector Status.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: slack.com, www.wixapis.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getStripeIntegrationAudit
Source: [base44/functions/getStripeIntegrationAudit/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getStripeIntegrationAudit/entry.ts). Purpose (name-based, confirm behavior): get Stripe Integration Audit.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: interplanetaryfund.com, www.interplanetaryfund.com, dashboard.stripe.com. Secret **names only**: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. Other callers: UNKNOWN pending frontend search.

## getStripeReadiness
Source: [base44/functions/getStripeReadiness/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getStripeReadiness/entry.ts). Purpose (name-based, confirm behavior): get Stripe Readiness.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. Other callers: UNKNOWN pending frontend search.

## getStripeSubscriptionOptions
Source: [base44/functions/getStripeSubscriptionOptions/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getStripeSubscriptionOptions/entry.ts). Purpose (name-based, confirm behavior): get Stripe Subscription Options.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getUnifiedInbox
Source: [base44/functions/getUnifiedInbox/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getUnifiedInbox/entry.ts). Purpose (name-based, confirm behavior): get Unified Inbox.
Entities: ExternalConversation, ExternalConversationMessage, InboxItem. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getVerifiedIFundIntegrationContext
Source: [base44/functions/getVerifiedIFundIntegrationContext/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getVerifiedIFundIntegrationContext/entry.ts). Purpose (name-based, confirm behavior): get Verified IFund Integration Context.
Entities: PlatformConnectionRecipe. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## getWritingResearchBrief
Source: [base44/functions/getWritingResearchBrief/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/getWritingResearchBrief/entry.ts). Purpose (name-based, confirm behavior): get Writing Research Brief.
Entities: WritingResearchBrief. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

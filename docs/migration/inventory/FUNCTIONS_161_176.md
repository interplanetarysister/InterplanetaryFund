> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Functions 161–176: source static inventory
Derived from interplanetarysister/interplanetary-fund2@main. Caller relationships beyond inline function invokes are not verified.

## syncImportedCampaign
Source: [base44/functions/syncImportedCampaign/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncImportedCampaign/entry.ts). Purpose (name-based, confirm behavior): sync Imported Campaign.
Entities: ExternalCampaignImport, Campaign, PlatformConnection. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncPayPalSubscriptionCatalog
Source: [base44/functions/syncPayPalSubscriptionCatalog/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncPayPalSubscriptionCatalog/entry.ts). Purpose (name-based, confirm behavior): sync Pay Pal Subscription Catalog.
Entities: SubscriptionPlanMapping. Function invocations: none detected. Built-ins: none detected. External hosts in source: interplanetaryfund.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncStripeSubscriptionCatalog
Source: [base44/functions/syncStripeSubscriptionCatalog/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncStripeSubscriptionCatalog/entry.ts). Purpose (name-based, confirm behavior): sync Stripe Subscription Catalog.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncWixAnalytics
Source: [base44/functions/syncWixAnalytics/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncWixAnalytics/entry.ts). Purpose (name-based, confirm behavior): sync Wix Analytics.
Entities: ExternalPlatformRecord. Function invocations: none detected. Built-ins: none detected. External hosts in source: www.wixapis.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncWixBusinessData
Source: [base44/functions/syncWixBusinessData/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncWixBusinessData/entry.ts). Purpose (name-based, confirm behavior): sync Wix Business Data.
Entities: ExternalPlatformRecord. Function invocations: none detected. Built-ins: none detected. External hosts in source: www.wixapis.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncWixCampaigns
Source: [base44/functions/syncWixCampaigns/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncWixCampaigns/entry.ts). Purpose (name-based, confirm behavior): sync Wix Campaigns.
Entities: Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: www.wixapis.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## syncWixContent
Source: [base44/functions/syncWixContent/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/syncWixContent/entry.ts). Purpose (name-based, confirm behavior): sync Wix Content.
Entities: SocialPost, CampaignUpdate. Function invocations: none detected. Built-ins: none detected. External hosts in source: www.wixapis.com. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## toggleCampaignFollow
Source: [base44/functions/toggleCampaignFollow/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/toggleCampaignFollow/entry.ts). Purpose (name-based, confirm behavior): toggle Campaign Follow.
Entities: FollowedCampaign, Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## trackAgentConversation
Source: [base44/functions/trackAgentConversation/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/trackAgentConversation/entry.ts). Purpose (name-based, confirm behavior): track Agent Conversation.
Entities: AgentConversationRun. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## translateCampaign
Source: [base44/functions/translateCampaign/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/translateCampaign/entry.ts). Purpose (name-based, confirm behavior): translate Campaign.
Entities: Campaign, CampaignTranslation. Function invocations: none detected. Built-ins: InvokeLLM. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## updateCampaignSettings
Source: [base44/functions/updateCampaignSettings/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/updateCampaignSettings/entry.ts). Purpose (name-based, confirm behavior): update Campaign Settings.
Entities: Campaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## updateFollowPreferences
Source: [base44/functions/updateFollowPreferences/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/updateFollowPreferences/entry.ts). Purpose (name-based, confirm behavior): update Follow Preferences.
Entities: FollowedCampaign. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## updateInboxItem
Source: [base44/functions/updateInboxItem/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/updateInboxItem/entry.ts). Purpose (name-based, confirm behavior): update Inbox Item.
Entities: InboxItem. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## updateMissionItemStatus
Source: [base44/functions/updateMissionItemStatus/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/updateMissionItemStatus/entry.ts). Purpose (name-based, confirm behavior): update Mission Item Status.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

## validateIntegrationHealth
Source: [base44/functions/validateIntegrationHealth/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/validateIntegrationHealth/entry.ts). Purpose (name-based, confirm behavior): validate Integration Health.
Entities: PlatformAccessRegistry. Function invocations: none detected. Built-ins: none detected. External hosts in source: api.cloudflare.com. Secret **names only**: PAYPAL_MODE. Other callers: UNKNOWN pending frontend search.

## verifyAdminGateway
Source: [base44/functions/verifyAdminGateway/entry.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/functions/verifyAdminGateway/entry.ts). Purpose (name-based, confirm behavior): verify Admin Gateway.
Entities: NONE detected. Function invocations: none detected. Built-ins: none detected. External hosts in source: none detected. Secret **names only**: none detected. Other callers: UNKNOWN pending frontend search.

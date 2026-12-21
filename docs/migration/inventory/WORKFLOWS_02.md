> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Source workflows (part 2 of 2)

## Social Media Autopilot.jsonc
Source: [base44/workflows/Social Media Autopilot.jsonc](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/workflows/Social%20Media%20Autopilot.jsonc). Fields: name, description, trigger, definition. Trigger summary: {"condition":null,"config":{"trigger_type":"scheduled","events":[],"schedule_mode":"recurring","cron_expression":"0 14 * * *","one_time_date":null,"timezone":"UTC","interval_value":null,"interval_unit":null,"interval_anchor":null,"ends_type":"never","ends_on_date":null,"ends_after_count":null}}. Authorization and effect parity: UNKNOWN; no automated jobs recreated.

## Volunteer Welcome Follow-up.jsonc
Source: [base44/workflows/Volunteer Welcome Follow-up.jsonc](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/workflows/Volunteer%20Welcome%20Follow-up.jsonc). Fields: name, definition, description, trigger. Trigger summary: {"condition":null,"config":{"trigger_type":"entity","events":["create"],"entity_name":"VolunteerSignup"}}. Authorization and effect parity: UNKNOWN; no automated jobs recreated.

## Weekly Writing Psychology & Social Trends Training.jsonc
Source: [base44/workflows/Weekly Writing Psychology & Social Trends Training.jsonc](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/base44/workflows/Weekly%20Writing%20Psychology%20&%20Social%20Trends%20Training.jsonc). Fields: name, description, trigger, definition. Trigger summary: {"condition":null,"config":{"trigger_type":"scheduled","events":[],"schedule_mode":"recurring","cron_expression":"0 16 * * *","one_time_date":null,"timezone":"UTC","interval_value":null,"interval_unit":null,"interval_anchor":null,"ends_type":"never","ends_on_date":null,"ends_after_count":null}}. Authorization and effect parity: UNKNOWN; no automated jobs recreated.

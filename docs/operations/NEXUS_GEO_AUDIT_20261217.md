# Zenith geospatial audit — 2026-12-17 (Phase A + slice 1)
Repo interplanetarysister/InterplanetaryFund, base main 8bde61c7.
Existing reused: Atlas opt-in approximate columns (0.1°), CampaignLocationFields,
USCampaignMap schematic, gated city-only Nominatim geocode (auth, quotas 10/min
owner + 1/2s global, cache, attribution, IFUND_GEOCODE_ENABLED), tool-registry,
bounded executor, single Zenith chat.
MAP-001 agents differ → adapter registry added. MAP-002 provider dependency →
city-only gated, discovery/routing unavailable (no compliant $0 provider).
MAP-003 costs → fail-closed policy, no paid fallback. MAP-004 privacy →
approximate/hidden live, public/private migration. MAP-005 external actions →
draft/authorization separation, publish awaiting_authorization. MAP-006 mobile →
Map workspace tab, list status, existing chat. MAP-007 false verification →
legitimacyVerified:false. MAP-008 draft persistence → existing Atlas fields in
draft save; geo tables migration pending. MAP-009 MCP security → authenticated
gateway, server identity, ownership; no public MCP endpoint. MAP-010 activity →
events from execution. MAP-011 injection → external content untrusted (instructions).
MAP-012 regressions → tests, feature status honest, rollback = revert PR.
Outstanding: apply migration, compliant discovery/routing provider, MapLibre
tiles (no CDN tiles without policy), event/service-area persistence after
migration, signed-in live acceptance.

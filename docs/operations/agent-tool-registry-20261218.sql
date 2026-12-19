-- Static implementation metadata only. No member permissions, receipts,
-- campaign data or provider credentials are written to either catalog.
-- Supabase canonical operations catalog, already deployed and RLS-protected:
INSERT INTO ifund_ops.agent_capability_catalog(role_id,capability,source_path,state,effect,requirement)
VALUES
('nexus','campaign_creation_todo','worker/agents/campaignTodo.mjs','source_adapter','write','v2026-12-18-v3; shared authenticated member executor; campaign AI consent, agreement, verified owner draft and quota-limited symbolic cover; private receipt; publication separate.'),
('nexus','ifund_grounded_analysis','worker/agents/groundedAnalysisTool.mjs','source_adapter','read','v2026-12-18-v3; owner-scoped records, bounded sample, verified active-campaign gift aggregate, allowlisted live research and citation checks; no campaign/provider writes.'),
('nexus','campaign_cover_generation','worker/agents/campaignCoverTool.mjs','source_adapter','write','Existing member image and R2 upload routes; confirmed account, existing quota and consent checks, symbolic category-only prompt, upload digest and compare-and-set draft attachment.')
ON CONFLICT(role_id,capability) DO UPDATE SET
source_path=excluded.source_path,state=excluded.state,effect=excluded.effect,requirement=excluded.requirement;

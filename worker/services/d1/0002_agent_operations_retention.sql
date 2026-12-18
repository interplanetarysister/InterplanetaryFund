-- Cloudflare operational metadata expires after 30 days, bounded on the
-- first recorded call of each UTC day. Supabase private authoritative
-- receipts are unaffected. No external synchronization.
CREATE TRIGGER IF NOT EXISTS agent_call_retention
AFTER INSERT ON agent_call_daily_budget
BEGIN
 DELETE FROM agent_call_receipts
 WHERE call_id IN (SELECT call_id FROM agent_call_receipts
  WHERE started_at < datetime('now','-30 days') ORDER BY started_at LIMIT 5000);
 DELETE FROM agent_call_daily_budget
 WHERE day IN (SELECT day FROM agent_call_daily_budget
  WHERE day < date('now','-90 days') ORDER BY day LIMIT 90);
END;

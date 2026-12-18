// Only a dedicated server-side D1 binding. Neither this catalog nor an audit
// receipt authorizes a tool. Supabase remains the private owner/consent store.
export function agentOperationsD1(env) {
  if (env?.IFUND_AGENT_OPERATIONS_D1_ENABLED !== "enabled") return undefined;
  if (env.IFUND_AGENT_OPERATIONS_D1_COST_STATUS !== "verified_free" ||
      typeof env.IFUND_AGENT_OPERATIONS_DB?.prepare !== "function")
    throw Error("Agent operations storage is not verified.");
  const db=env.IFUND_AGENT_OPERATIONS_DB;
  return Object.freeze({
    async start({role,name,effect,revision}) {
      if (!/^[a-z_]{1,60}$/.test(role)||!/^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/.test(name)||
          !["read","write"].includes(effect)||!/^[A-Za-z0-9_.-]{1,80}$/.test(revision))
        throw Error("Unexpected capability metadata.");
      const id=crypto.randomUUID();
      const result=await db.prepare("INSERT INTO agent_call_receipts(call_id,role_id,capability,effect,implementation_revision,status) SELECT ?,role_id,capability,?,?,'started' FROM agent_capability_catalog WHERE role_id=? AND capability=? AND effect IN (?,'protected') AND state<>'planned'")
        .bind(id,effect,revision,role,name,effect).run();
      if (result?.success!==true||result?.meta?.changes!==1) throw Error("Tool audit start not recorded.");
      return id;
    },
    async finish(id,status) {
      if(!/^[0-9a-f-]{36}$/i.test(id)||!["read_verified","write_verified","not_confirmed"].includes(status))
        throw Error("Invalid execution metadata.");
      const result=await db.prepare("UPDATE agent_call_receipts SET status=?,finished_at=CURRENT_TIMESTAMP WHERE call_id=? AND status='started' AND (?='not_confirmed' OR (effect='read' AND ?='read_verified') OR (effect='write' AND ?='write_verified'))")
        .bind(status,id,status,status,status).run();
      if(result?.success!==true||result?.meta?.changes!==1)throw Error("Tool audit completion not recorded.");
    }
  });
}

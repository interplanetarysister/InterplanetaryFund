export async function onRequestPost({ request, env }) {
  return new Response(JSON.stringify({ error: "Agent chat backend is not implemented" }), { status: 501, headers: { "Content-Type": "application/json" } });
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    
    const payload = await request.json().catch(() => ({}));
    const conversationId = crypto.randomUUID();
    
    // TODO: Validate token with Supabase and insert into ifund_agent_conversation_run
    
    return new Response(JSON.stringify({ 
      id: conversationId,
      status: "created",
      agent_name: payload.agent_name || "Agent",
      created_date: new Date().toISOString()
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

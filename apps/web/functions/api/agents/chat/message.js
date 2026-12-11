export async function onRequestPost({ request, env }) {
  return new Response(JSON.stringify({ error: "Agent chat backend is not implemented" }), { status: 501, headers: { "Content-Type": "application/json" } });
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    
    const payload = await request.json().catch(() => ({}));
    
    // TODO: Insert message into ifund_agent_messages and trigger AI processing queue
    
    return new Response(JSON.stringify({ 
      success: true,
      message_id: crypto.randomUUID()
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

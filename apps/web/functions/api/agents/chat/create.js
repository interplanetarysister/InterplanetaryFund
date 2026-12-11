import { createClient } from '@supabase/supabase-js';

export async function onRequestPost({ request, env }) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    
    const supabaseUrl = env.VITE_SUPABASE_URL || 'https://ssibsfmtodgximseeqsv.supabase.co';
    const supabaseKey = env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
    
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return new Response(JSON.stringify({ error: 'Invalid session' }), { status: 401, headers: { 'Content-Type': 'application/json' } });

    const payload = await request.json().catch(() => ({}));
    const conversationId = crypto.randomUUID();
    
    const { error } = await supabase.from('ifund_agent_conversation_run').insert({
      id: conversationId,
      owner_user_id: user.id,
      agent_name: payload.agent_name || "Agent",
      status: "created",
      created_date: new Date().toISOString()
    });
    if (error) throw error;

    return new Response(JSON.stringify({ 
      id: conversationId,
      status: "created",
      agent_name: payload.agent_name || "Agent",
      created_date: new Date().toISOString()
    }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

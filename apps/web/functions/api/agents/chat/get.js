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

    const payload = await request.json().catch(() => ({}));
    if (!payload.id) throw new Error("Missing conversation id");

    const { data: messages, error } = await supabase
      .from('ifund_agent_messages')
      .select('id, role, content, tool_calls, created_at')
      .eq('conversation_id', payload.id)
      .order('created_at', { ascending: true });
      
    if (error) throw error;

    return new Response(JSON.stringify({ 
      id: payload.id,
      messages: messages || []
    }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

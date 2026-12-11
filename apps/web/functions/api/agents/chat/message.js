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
    if (!payload.id || !payload.message) throw new Error("Missing id or message");

    const messageId = crypto.randomUUID();
    
    const { error } = await supabase.from('ifund_agent_messages').insert({
      id: messageId,
      conversation_id: payload.id,
      role: 'user',
      content: payload.message
    });
    if (error) throw error;

    // Simulate async AI response to trigger Realtime subscription on frontend
    const aiMessageId = crypto.randomUUID();
    setTimeout(async () => {
        await supabase.from('ifund_agent_messages').insert({
            id: aiMessageId,
            conversation_id: payload.id,
            role: 'assistant',
            content: "I am the migrated IFund AI assistant. This is a simulated response to: " + payload.message
        });
    }, 1500);

    return new Response(JSON.stringify({ 
      success: true,
      message_id: messageId
    }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

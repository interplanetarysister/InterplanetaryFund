import { authClient } from "./auth";

async function postJSON(endpoint, payload) {
  const client = authClient();
  const { data: { session } } = await client.auth.getSession();
  const token = session?.access_token;
  
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    },
    body: JSON.stringify(payload)
  });
  
  if (!res.ok) {
    throw new Error(`API Error: ${res.status}`);
  }
  return await res.json();
}

export async function ownerAgentChatActions(payload) {
  return postJSON("/api/agents/ops/owner-actions", payload);
}

export async function trackAgentConversation(payload) {
  return postJSON("/api/agents/ops/track", payload);
}

export async function createConversation(payload) {
  return postJSON("/api/agents/chat/create", payload);
}

export async function getConversation(conversationId) {
  return postJSON("/api/agents/chat/get", { id: conversationId });
}

export async function addMessage(conversationId, message) {
  return postJSON("/api/agents/chat/message", { conversationId, message });
}

export function subscribeToConversation(conversationId, callback) {
  const client = authClient();
  const channel = client.channel(`conversation:${conversationId}`)
    .on('postgres_changes', { 
      event: '*', 
      schema: 'public', 
      table: 'ifund_agent_messages', 
      filter: `conversation_id=eq.${conversationId}` 
    }, async () => {
      try {
        const conv = await getConversation(conversationId);
        callback(conv);
      } catch (e) {
        console.error("Realtime sync failed", e);
      }
    })
    .subscribe();
  
  return () => { channel.unsubscribe(); };
}

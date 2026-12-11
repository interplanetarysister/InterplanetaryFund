import { authClient } from "./auth";

async function invoke(endpoint, payload) {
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
    throw new Error(`Agent API Error: ${res.status}`);
  }
  return await res.json();
}

export const agentClient = {
  functions: {
    invoke: async (functionName, payload) => {
      // MISSING BACKEND CAPABILITY: These specific Cloudflare Pages Functions routes need to be implemented
      const functionMap = {
        "ownerAgentChatActions": "/api/agents/ops/owner-actions",
        "trackAgentConversation": "/api/agents/ops/track",
        "manageAgentWork": "/api/agents/ops/manage-work",
        "manageAgentContentDraft": "/api/agents/ops/manage-drafts",
        "routeAgentTask": "/api/agents/ops/route-task"
      };
      const endpoint = functionMap[functionName] || `/api/agents/legacy/${functionName}`;
      return await invoke(endpoint, payload);
    }
  },
  agents: {
    createConversation: async (payload) => {
      // MISSING BACKEND CAPABILITY: POST /api/agents/chat/create
      return await invoke("/api/agents/chat/create", payload);
    },
    getConversation: async (id) => {
      // MISSING BACKEND CAPABILITY: POST /api/agents/chat/get
      return await invoke("/api/agents/chat/get", { id });
    },
    addMessage: async (conversation, message) => {
      // MISSING BACKEND CAPABILITY: POST /api/agents/chat/message
      return await invoke("/api/agents/chat/message", { conversationId: conversation.id, message });
    },
    subscribeToConversation: (id, callback) => {
      // MISSING BACKEND CAPABILITY: Supabase Realtime on `ifund_agent_messages` table
      const client = authClient();
      const channel = client.channel(`conversation:${id}`)
        .on('postgres_changes', { 
          event: '*', 
          schema: 'public', 
          table: 'ifund_agent_messages', 
          filter: `conversation_id=eq.${id}` 
        }, async () => {
          try {
            const conv = await invoke("/api/agents/chat/get", { id });
            callback(conv);
          } catch (e) {
            console.error("Realtime sync failed", e);
          }
        })
        .subscribe();
      
      return () => { channel.unsubscribe(); };
    }
  },
  entities: {
    AgentActivity: {
      filter: async (query, sort, limit) => {
         // MISSING BACKEND CAPABILITY: ifund_agent_activity table with RLS
         const client = authClient();
         let q = client.from('ifund_agent_activity').select('*');
         if (query.owner_user_id) q = q.eq('owner_user_id', query.owner_user_id);
         if (sort === '-created_date') q = q.order('created_date', { ascending: false });
         if (limit) q = q.limit(limit);
         const { data, error } = await q;
         if (error) throw error;
         return { data };
      }
    }
  }
};

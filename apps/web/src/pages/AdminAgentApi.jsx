import React, { useCallback, useEffect, useState } from 'react';
import { authClient } from '@/api/auth';
import { Link } from 'react-router-dom';
// Attempt to import AdminConnectionAssistant if migrated, else fallback gracefully
let AdminConnectionAssistant = () => null;
try {
  AdminConnectionAssistant = require('@/components/admin/AdminConnectionAssistant').default || (() => null);
} catch (e) {}

const endpoint = 'https://interplanetaryfund.com/api/v1/agent/campaigns';
const contentEndpoint = 'https://interplanetaryfund.com/api/v1/agent/content';
const makeRedirect = 'https://www.integromat.com/oauth/cb/oauth2';

const copyValue = async (value) => {
  if (!navigator.clipboard?.writeText) throw Error('Clipboard unavailable');
  await navigator.clipboard.writeText(value);
};

export default function AdminAgentApi() {
  const [mode, setMode] = useState(window.location.search.includes('oauth_authorize=') ? 'oauth' : 'rest');
  const [copyError, setCopyError] = useState('');
  
  const copy = async (value) => {
    try {
      await copyValue(value);
      setCopyError('');
    } catch {
      setCopyError('Copy was blocked by your browser. Select and copy the value manually.');
    }
  };

  // OAuth State (Stubbed for Cloudflare Workers migration)
  const [oauthClients, setOauthClients] = useState([]);
  const [oauthName, setOauthName] = useState('Make');
  const [oauthSecret, setOauthSecret] = useState(null);
  const [oauthError, setOauthError] = useState('');
  const [oauthReady, setOauthReady] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const request = new URLSearchParams(window.location.search).get('oauth_authorize');

  const loadOAuth = useCallback(async () => {
    setOauthReady(false);
    setOauthError('OAuth service unavailable. Backend migration to Cloudflare Workers is in progress.');
  }, []);

  useEffect(() => {
    if (mode === 'oauth') loadOAuth();
  }, [mode, loadOAuth]);

  const createOAuth = async () => {};
  const revokeOAuth = async (id) => {};
  const approveOAuth = async (decision) => {};

  // Agent Keys State
  const [keys, setKeys] = useState([]);
  const [scope, setScope] = useState('campaigns:read');
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (body) => {
    const client = authClient();
    const { data, error } = await client.rpc('ifund_admin_manage_agent_keys', {
      p_action: body.action,
      p_id: body.id,
      p_label: body.label,
      p_key_prefix: body.key_prefix,
      p_key_hash: body.key_hash,
      p_scope: body.scope
    });
    if (error) throw Error(error.message || 'The API returned an error.');
    return data;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await call({ action: 'list' });
      if (!Array.isArray(result)) throw Error('Invalid key list');
      setKeys(result);
      return true;
    } catch (e) {
      setError(e.message || 'Could not load API keys. Verify your administrator access.');
      return false;
    }
  }, [call]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const toHex = (bytes) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  const hash = async (value) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

  const create = async () => {
    setBusy(true);
    setError('');
    setSecret('');
    try {
      const safeLabel = String(label || '').trim();
      if (safeLabel.length < 2 || safeLabel.length > 80) throw Error('Agent name must have 2–80 characters');
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = 'ifund_ag_' + toHex(bytes);
      const safeScope = scope === 'campaigns:read,content:write' ? 'campaigns:read,content:write' : 'campaigns:read';
      
      const r = await call({
        action: 'create',
        label: safeLabel,
        key_prefix: token.slice(0, 18),
        key_hash: await hash(token),
        scope: safeScope
      });
      
      if (!r || !r.id) throw Error('Key generation failed in database');
      setSecret(token);
      setLabel('');
      await refresh();
    } catch (e) {
      setError(e.message || 'Could not create the API key.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id) => {
    if (!window.confirm('Revoke this agent key immediately?')) return;
    setBusy(true);
    try {
      await call({ action: 'revoke', id });
      await refresh();
    } catch (e) {
      setError(e.message || 'Could not revoke the API key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8 space-y-6 text-foreground">
      <div>
        <h1 className="text-2xl font-bold">External AI Agent API</h1>
        <p className="text-sm text-muted-foreground">Admin-only credentials for approved campaign promotion. Keys do not grant financial or development access.</p>
      </div>
      <AdminConnectionAssistant />
      <section aria-label="Connection method" className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="font-semibold">Connect Make or another AI service</h2>
        <p className="text-sm text-muted-foreground">Choose how the external service connects. REST API keys work with the existing agent endpoints. OAuth 2.0 requires a separate authorization server and is not yet enabled.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={mode === 'rest'} onClick={() => setMode('rest')} className={`rounded border px-3 py-2 ${mode === 'rest' ? 'bg-primary text-primary-foreground' : 'bg-background text-foreground'}`}>REST API key (available)</button>
          <button type="button" aria-pressed={mode === 'oauth'} onClick={() => setMode('oauth')} className={`rounded border px-3 py-2 ${mode === 'oauth' ? 'bg-primary text-primary-foreground' : 'bg-background text-foreground'}`}>OAuth 2.0 (setup required)</button>
        </div>
      </section>
      
      {mode === 'oauth' && (
        <section aria-label="OAuth connection setup" className="rounded-xl border border-border bg-card p-4 space-y-3">
          <h2 className="font-semibold">OAuth 2.0 for Make</h2>
          <p className="text-sm" role="status">OAuth registration requires the deployed backend. Migration to Cloudflare Workers is pending.</p>
          <p className="text-sm">For immediate integration, switch to <button type="button" className="underline" onClick={() => setMode('rest')}>REST API keys</button>.</p>
        </section>
      )}

      {mode === 'rest' && (
        <>
          <div className="rounded-xl border border-border bg-card p-4 space-y-2">
            <h2 className="font-semibold">IFund REST API address</h2>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all text-sm">{endpoint}</code>
              <button className="rounded border px-3 py-2" onClick={() => copy(endpoint)}>Copy</button>
            </div>
            <p className="text-xs text-muted-foreground">Use the generated key as Authorization: Bearer YOUR_KEY in Make's HTTP GET module.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 space-y-2">
            <h2 className="font-semibold">Authorized content-write API</h2>
            <code className="block break-all text-sm">{contentEndpoint}</code>
            <button className="rounded border px-3 py-2" onClick={() => copy(contentEndpoint)}>Copy content URL</button>
            <p className="text-sm text-muted-foreground">Use POST with the API key that has content:write scope.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <h2 className="font-semibold">Generate an agent API key</h2>
            <p className="text-sm text-muted-foreground">Current key scope: read active campaigns opted into outreach.</p>
            <label className="block text-sm" htmlFor="agent-label">Agent name</label>
            <input id="agent-label" value={label} onChange={e => setLabel(e.target.value)} maxLength={80} placeholder="e.g. Social promotion assistant" className="w-full p-3 rounded border bg-background text-foreground" />
            <label className="block text-sm" htmlFor="agent-scope">Permissions</label>
            <select id="agent-scope" value={scope} onChange={e => setScope(e.target.value)} className="w-full p-3 rounded border bg-background text-foreground">
              <option value="campaigns:read">Read campaign content</option>
              <option value="campaigns:read,content:write">Read and write authorized campaign content</option>
            </select>
            <button className="rounded bg-primary text-primary-foreground px-4 py-2 mt-2 disabled:opacity-60" onClick={create} disabled={busy || label.trim().length < 2}>Generate key</button>
            {secret && (
              <div className="rounded border p-3 space-y-2 mt-2">
                <strong>Copy this key now — it will not be shown again.</strong>
                <code className="block break-all text-xs">{secret}</code>
                <button className="rounded border px-3 py-2" onClick={() => copy(secret)}>Copy secret</button>
                <button className="ml-2 underline" onClick={() => setSecret('')}>Hide</button>
              </div>
            )}
          </div>
        </>
      )}
      
      {copyError && <p role="alert" className="text-destructive">{copyError}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      
      <div className="rounded-xl border border-border bg-card p-4 space-y-1">
        <h2 className="font-semibold">Expected main-domain routes (verify deployment)</h2>
        <p className="text-sm break-all">GET https://interplanetaryfund.com/api/v1/agent/campaigns</p>
        <p className="text-sm break-all">POST https://interplanetaryfund.com/api/v1/agent/content</p>
      </div>
      
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold mb-3">Existing keys</h2>
        {!keys.length && <p className="text-sm text-muted-foreground">No keys found.</p>}
        {keys.map(k => (
          <div key={k.id} className="border-t py-3 flex flex-wrap gap-3 items-center justify-between">
            <div>
              <strong>{k.label}</strong>
              <p className="text-xs text-muted-foreground">{k.key_prefix}… · {k.scope} · {k.status}</p>
            </div>
            {k.status === 'active' && (
              <button disabled={busy} onClick={() => revoke(k.id)} className="rounded border px-3 py-2 text-sm">Revoke</button>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}

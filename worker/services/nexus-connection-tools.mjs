// Managed Connections tools use existing JWT-bound workspace and request RPCs.
// A request is private IFund work, not an external sign-in, edit or publication.
import { connectionActionInput, connectionProvider, CONNECTION_POLICY_VERSION } from "../connections/catalog.js";
import { createToolRegistry } from "./tool-registry.js";
import { createMemberMcpWire } from "./member-mcp-wire.mjs";
import { agentOperationsD1 } from "./agent-operations-d1.mjs";

const ROLE = "managed_connection_agent";
const REVISION = "nexus-managed-connections-v1";
const READ = "listConnections", WRITE = "requestManagedConnectionAction";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = v => typeof v==="string" && UUID.test(v);
const listPattern = /^(?:show|list) my connections[?.!]?$/i;
const requestPrefix = /^request connection help(?:\s|$)/i;
export function isNexusConnectionIntent(question) {
  return typeof question==="string" && (listPattern.test(question.trim()) || requestPrefix.test(question.trim()));
}
const evidenceFor = (env, now) => {
  if(env?.IFUND_NEXUS_MCP_ENABLED!=="enabled" || env?.IFUND_CONNECTIONS_ENABLED!=="enabled") return null;
  try {
    const e=JSON.parse(env.IFUND_NEXUS_MCP_EVIDENCE||"{}").managed_connections;
    if(e?.available===true&&e.tested_revision===REVISION&&e.implementation_revision===REVISION&&
      e.cost_status==="verified_free"&&Date.parse(e.valid_until)>now&&Date.parse(e.valid_until)<=now+7*86400000)
      return {available:true,tested_revision:REVISION,implementation_revision:REVISION,cost_status:"verified_free",valid_until:e.valid_until};
  } catch {}
  return null;
};
function requestMatches(row,input) {
  return validId(row?.id) && row.provider===input.provider && row.action===input.action &&
    row.campaign_id===input.campaign_id && row.connection_id===input.connection_id &&
    row.status==="waiting_external" && row.state==="setup_required";
}
function checkedWorkspace(data) {
  if(data?.policy_version!==CONNECTION_POLICY_VERSION || data.managed_available!==true ||
      ![data.permissions,data.requests,data.connections].every(v=>Array.isArray(v)&&v.length<=100))
    throw Error("Managed connection workspace unavailable.");
  return data;
}
export async function runNexusConnectionAction({api,env,input,clock=Date.now}) {
  if(!isNexusConnectionIntent(input?.question)) return null;
  const question=input.question.trim(),read=listPattern.test(question),name=read?READ:WRITE;
  const blocked=(answer,status="not_authorized")=>({answer,actions_performed:false,mcp:{tool:name,status}});
  if(input.selected!=="nexus"||!validId(api?.user?.id)||!validId(input.requestId))
    return blocked("A verified member session is required.");
  const owner=api.user.id,evidence=evidenceFor(env,clock());
  if(!evidence) return blocked("Managed connection assistance is not verified for this environment. Review your accounts in Connections.");
  let args=null;
  if(!read){
    const match=/^request connection help (connect|create_account|repair|reauthorize) ([a-z0-9_]+)(?: ([0-9a-f-]+))?$/i.exec(question);
    try {
      if(!match)throw Error("Invalid request.");
      args=connectionActionInput({operation_id:input.requestId,provider:match[2].toLowerCase(),
        action:match[1].toLowerCase(),connection_id:match[3]||null,campaign_id:input.campaignId||null});
    } catch {return blocked("Choose a provider and action in Connections. To request help, use: request connection help connect facebook. Repair and reauthorization require a selected connection.");}
  }
  const workspace=async()=>checkedWorkspace(await api.rpc("ifund_connections_workspace",{}));
  const scope=async()=>{
    if(api.user.id!==owner||await api.rpc("ifund_current_account_is_active")!==true||await api.aiPermission("outreach",false)!==true)
      return {allowed:false};
    const sub=await api.rpc("ifund_story_subscription",{});
    const level=Number.isInteger(sub?.level)&&(sub.active===true||sub.admin_granted===true)?sub.level:0;
    if(level<2)return {allowed:false};
    const w=await workspace();
    const grant=read?false:w.permissions.some(p=>validId(p?.id)&&p.provider===args.provider&&p.campaign_id===args.campaign_id&&
      p.policy_version===CONNECTION_POLICY_VERSION&&p.status==="active"&&Date.parse(p.expires_at)>clock());
    return {allowed:read||grant,owner_id:owner,role:ROLE,plan_level:level,obo_grant_verified:grant,obo_permission_version:CONNECTION_POLICY_VERSION};
  };
  try{
    const audit=agentOperationsD1(env);
    if(!audit)return blocked("The managed connection audit is not enabled.");
    const binding={
      name,description:read?"Read saved connection state. Does not verify current provider access.":"Save a connection help request under a current provider-specific grant. Does not execute an external action.",
      roles:[ROLE],effect:read?"read":"write",...evidence,
      input_schema:{type:"object",properties:{},additionalProperties:false},
      validateInput(v){if(Object.keys(v).length)throw Error("Unexpected options.");return {};},
      async invoke({scope:s}){
        if(s.owner_id!==owner)throw Error("Invalid owner.");
        if(read){
          const w=await workspace();
          const rows=w.connections.map(row=>{
            const provider=connectionProvider(row?.provider);
            const aliases={facebook_pages:"Facebook Pages",google:"Google",twitch:"Twitch"};
            if(!validId(row?.id)||!["disconnected","pending","connected","error"].includes(row.recorded_status)||
               !["disconnected","verification_required"].includes(row.status)||row.financial_authority!==false)
              throw Error("Invalid saved connection.");
            return {provider:provider?.name||(Object.hasOwn(aliases,row.provider)?aliases[row.provider]:"Other saved provider"),status:row.status==="disconnected"?"Disconnected":"Current provider access unverified"};
          });
          return {rows,count:rows.length};
        }
        const before=await workspace();
        const existing=before.requests.find(row=>requestMatches(row,args));
        if(existing)return {request_id:input.requestId,connection_request_id:existing.id,provider:args.provider,
          campaign_id:args.campaign_id,operation:args.action,provider_executed:false};
        const r=await api.rpc("ifund_connections_request_action",{
          p_operation_id:args.operation_id,p_provider:args.provider,p_campaign_id:args.campaign_id,
          p_action:args.action,p_connection_id:args.connection_id});
        if(!requestMatches(r?.request,args))throw Error("Request not verified.");
        const fresh=await workspace();
        if(!fresh.requests.some(row=>row.id===r.request.id&&requestMatches(row,args)))throw Error("Saved request not verified.");
        return {request_id:input.requestId,connection_request_id:r.request.id,provider:args.provider,
          campaign_id:args.campaign_id,operation:args.action,provider_executed:false};
      },
      ...(read?{}:{verifyReceipt:r=>r?.request_id===input.requestId&&validId(r.connection_request_id)&&r.provider_executed===false}),
      redact:r=>r
    };
    const registry=createToolRegistry({bindings:[binding],authorize:scope,clock,audit});
    const session=registry.createMemberMcpSession({role:ROLE,requestContext:{requestId:input.requestId},discoverScope:scope});
    const handle=createMemberMcpWire({session,allowedCallNames:[name]});
    await handle({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"ifund-nexus",version:REVISION}}});
    await handle({jsonrpc:"2.0",method:"notifications/initialized"});
    const listed=await handle({jsonrpc:"2.0",id:2,method:"tools/list"});
    if(!listed?.result?.tools?.some(t=>t.name===name))
      return blocked("Current Managed Connections eligibility or provider-specific permission could not be verified. Review Connections.");
    const result=await handle({jsonrpc:"2.0",id:3,method:"tools/call",params:{name,arguments:{}}});
    if(result?.error||result?.result?.isError)throw Error("Not confirmed.");
    const data=JSON.parse(result.result.content[0].text);
    if(read){
      const shown=data.rows.slice(0,8).map(r=>r.provider+": "+r.status).join("; ");
      return {answer:(shown||"No saved connection records returned.")+" ("+data.count+" records in the latest 100; showing up to 8.) Current provider read, write and edit permissions are not verified by saved account records. Review Connections.",actions_performed:false,mcp:{tool:name,status:"read_verified",specialist:ROLE}};
    }
    return {answer:"Your "+connectionProvider(args.provider).name+" connection help request was saved. Provider setup or verification is still required; no external account was connected, edited or created. Open Connections to review the saved request.",actions_performed:true,
      action:{kind:"connection_help_request",...data},mcp:{tool:name,status:"receipt_verified",specialist:ROLE}};
  }catch{return blocked("The connection request or read could not be verified. Review saved requests in Connections before retrying; no external action is confirmed.","not_confirmed");}
}

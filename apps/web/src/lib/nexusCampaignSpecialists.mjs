// Fixed server-selected routing for a small, owner-scoped tool family.
// Nexus remains the only conversational identity. No member/model can
// supply a role, and this mapping is not an authorization grant.
const routing=Object.freeze({
 campaign_create:"chief_of_staff",
 campaign_add_grant:"strategy_agent",
 campaign_update_grant:"strategy_agent",
 campaign_list_grants:"connection_discovery_agent",
 campaign_record_funding:"finance_agent",
 listConnections:"managed_connection_agent",
 requestManagedConnectionAction:"managed_connection_agent"
});
export function campaignActionSpecialist(tool){
 return Object.hasOwn(routing,tool)?routing[tool]:null;
}
const labels=Object.freeze({
 chief_of_staff:"NEXUS",
 strategy_agent:"POLARIS · Strategy",
 connection_discovery_agent:"DISCOVER · Connection Discovery",
 finance_agent:"ORBIT · Finance",
 managed_connection_agent:"LINK · Managed Connections"
});
export function campaignActionSpecialistLabel(tool,role){
 return campaignActionSpecialist(tool)===role&&Object.hasOwn(labels,role)?labels[role]:null;
}

// Legacy v1-compatible MCP session framing. The caller must create a
// fresh handler for each authenticated host session; not an HTTP endpoint.
const supported = new Set(["2025-11-25", "2025-06-18", "2025-03-26"]);
const latest = "2025-11-25";
const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const allowed = (x, keys) => Object.keys(x).every(key => keys.includes(key));
const failure = (id, code, message) => ({jsonrpc: "2.0", id, error: {code, message}});
const success = (id, result) => ({jsonrpc: "2.0", id, result});

export function createMemberMcpWire({ session, allowedCallNames = [] }) {
  if (typeof session?.listTools !== "function" || typeof session?.callTool !== "function" ||
      !Array.isArray(allowedCallNames) || allowedCallNames.some(n => typeof n !== "string" || !n))
    throw TypeError("Trusted member session and call configuration required");
  const callable = new Set(allowedCallNames);
  let phase = "new";

  // null means no JSON-RPC response. This layer deliberately does not
  // parse unbounded text; a future transport must cap bytes before parsing.
  return async function handle(message) {
    if (!isObject(message) || message.jsonrpc !== "2.0" ||
        typeof message.method !== "string" || !message.method ||
        !allowed(message, ["jsonrpc", "id", "method", "params"]))
      return failure(null, -32600, "Invalid Request");
    const notification = !Object.hasOwn(message, "id");
    const {id, method, params} = message;
    if (notification) {
      if (method === "notifications/initialized" && phase === "awaiting-notification" &&
          (params === undefined || (isObject(params) && allowed(params, ["_meta"]))))
        phase = "ready";
      return null; // A notification can never list or invoke tools.
    }
    if (!(typeof id === "string" || Number.isSafeInteger(id)))
      return failure(null, -32600, "Invalid Request");
    if (params !== undefined && !isObject(params))
      return failure(id, -32602, "Invalid params");

    if (method === "initialize") {
      if (phase !== "new") return failure(id, -32600, "Already initialized");
      if (!params || !allowed(params, ["protocolVersion", "capabilities", "clientInfo", "_meta"]) ||
          typeof params.protocolVersion !== "string" || !params.protocolVersion ||
          !isObject(params.capabilities) || !isObject(params.clientInfo) ||
          typeof params.clientInfo.name !== "string" || typeof params.clientInfo.version !== "string")
        return failure(id, -32602, "Invalid params");
      phase = "awaiting-notification";
      return success(id, {
        protocolVersion: supported.has(params.protocolVersion) ? params.protocolVersion : latest,
        capabilities: {tools: {listChanged: false}},
        serverInfo: {name: "ifund-nexus-member", version: "1.0.0"},
      });
    }
    if (method === "ping" && (phase !== "new"))
      return success(id, {});
    if (phase !== "ready") return failure(id, -32002, "Session not initialized");
    if (method === "tools/list") {
      if (params && !allowed(params, ["_meta"])) return failure(id, -32602, "Invalid params");
      try {
        const {tools} = await session.listTools();
        return success(id, {tools: tools.filter(tool => callable.has(tool.name))});
      } catch {
        return failure(id, -32000, "Tool discovery unavailable");
      }
    }
    if (method === "tools/call") {
      if (!params || !allowed(params, ["name", "arguments", "_meta"]) || typeof params.name !== "string" ||
          (params.arguments !== undefined && !isObject(params.arguments)))
        return failure(id, -32602, "Invalid params");
      if (!callable.has(params.name)) return failure(id, -32602, "Tool unavailable");
      try {
        return success(id, await session.callTool({name: params.name, arguments: params.arguments ?? {}}));
      } catch {
        return failure(id, -32000, "Operation not confirmed");
      }
    }
    return failure(id, -32601, "Method not found");
  };
}

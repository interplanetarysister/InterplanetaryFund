import test from "node:test";
import assert from "node:assert/strict";
import {createMemberMcpWire} from "../worker/services/member-mcp-wire.mjs";

const rpc = (method, params, id = 1) => ({jsonrpc:"2.0", id, method, params});
const init = (protocolVersion = "2025-06-18") => rpc("initialize", {protocolVersion, capabilities:{}, clientInfo:{name:"fixture", version:"1"}});
const initialized = {jsonrpc:"2.0", method:"notifications/initialized"};

function fixture(allowedCallNames) {
  const calls = [];
  const handle = createMemberMcpWire({allowedCallNames, session:{
    listTools: async () => ({tools:[{name:"readOne"},{name:"unapproved"}]}),
    callTool: async (params) => { calls.push(params); return {content:[{type:"text",text:"fixture"}]}; },
  }});
  return {handle, calls};
}

test("negotiates legacy versions, gates lifecycle and keeps unknown notifications inert", async () => {
  const {handle, calls} = fixture(["readOne"]);
  assert.equal((await handle(rpc("tools/list"))).error.code, -32002);
  assert.equal(await handle(initialized), null);
  assert.equal((await handle(init())).result.protocolVersion, "2025-06-18");
  assert.equal((await handle(rpc("tools/call", {name:"readOne"}))).error.code, -32002);
  await handle(initialized);
  assert.deepEqual((await handle(rpc("tools/list"))).result.tools, [{name:"readOne"}]);
  assert.equal(await handle({jsonrpc:"2.0",method:"tools/call",params:{name:"readOne"}}), null);
  assert.deepEqual(calls, []);
  assert.equal((await handle(init())).error.code, -32600);
  assert.equal((await fixture().handle(init("future"))).result.protocolVersion, "2025-11-25");
});

test("default deny and malformed or spoofed requests never reach a tool", async () => {
  const none = fixture();
  await none.handle(init());
  await none.handle(initialized);
  assert.deepEqual((await none.handle(rpc("tools/list"))).result.tools, []);
  const {handle, calls} = fixture(["readOne"]);
  await handle(init());
  await handle(initialized);
  for (const params of [{name:"unapproved"}, {name:"readOne", arguments:[]}, {name:"readOne", owner_id:"spoof"}])
    assert.equal((await handle(rpc("tools/call", params))).error.code, -32602);
  assert.equal((await handle([rpc("ping")])).error.code, -32600);
  assert.equal((await handle(rpc("tools/list", {cursor:"invented"}))).error.code, -32602);
  assert.deepEqual(calls, []);
  const r = await handle(rpc("tools/call", {name:"readOne",arguments:{q:"owned"}, _meta:{tracing:"not auth"}}, "owned"));
  assert.equal(r.id, "owned");
  assert.deepEqual(calls, [{name:"readOne",arguments:{q:"owned"}}]);
});

test("a thrown adapter error does not leak provider or authorization details", async () => {
  const handle = createMemberMcpWire({allowedCallNames:["readOne"], session:{
    listTools: async () => {throw Error("PRIVATE");},
    callTool: async () => {throw Error("PRIVATE");},
  }});
  await handle(init());
  await handle(initialized);
  for (const req of [rpc("tools/list"), rpc("tools/call",{name:"readOne"})]) {
    const result = await handle(req);
    assert.equal(result.error.code, -32000);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  }
});

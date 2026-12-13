// Tests for the local LLM provider (worker/services/llmProvider.mjs).
// No live model is needed: every network call goes through a stub fetcher,
// and invokeImplementation is exercised with a stubbed global fetch.
import test from "node:test";
import assert from "node:assert/strict";
import {
  LOCAL_LLM_DEFAULT_MODEL,
  isLocalLlmConfigured,
  localLlmEndpoint,
  localLlmModel,
  localStoryImplementation,
  isTextLlmAvailable,
  runLocalTextModel,
} from "./llmProvider.mjs";
import {
  invokeImplementation,
  legacyStoryImplementation,
} from "../workforce/runtime.js";

const ENDPOINT = "http://localhost:11434/v1";

function okResponse(content) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { role: "assistant", content } }],
    }),
  };
}

function captureFetcher(response = okResponse("Hello from the local model.")) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    return response;
  };
  return { fetcher, calls };
}

test("isLocalLlmConfigured accepts local endpoints only", () => {
  assert.equal(isLocalLlmConfigured({}), false);
  assert.equal(isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "" }), false);
  assert.equal(isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "not a url" }), false);
  assert.equal(
    isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "http://localhost:11434/v1" }),
    true,
  );
  assert.equal(
    isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "http://127.0.0.1:11434" }),
    true,
  );
  assert.equal(
    isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "https://models.example.com" }),
    false,
  );
  assert.equal(
    isLocalLlmConfigured({ IFUND_LLM_ENDPOINT: "http://192.168.1.5:11434/v1" }),
    false,
  );
  assert.equal(
    isLocalLlmConfigured({
      IFUND_LLM_ENDPOINT: "https://models.example.com",
      IFUND_LLM_ALLOW_REMOTE: "true",
    }),
    true,
  );
  assert.equal(
    isLocalLlmConfigured({
      IFUND_LLM_ENDPOINT: "https://models.example.com",
      IFUND_LLM_ALLOW_REMOTE: "yes",
    }),
    false,
  );
});

test("localLlmEndpoint normalizes the base URL", () => {
  assert.equal(localLlmEndpoint({}), null);
  assert.equal(
    localLlmEndpoint({ IFUND_LLM_ENDPOINT: "http://localhost:11434/v1/" }),
    "http://localhost:11434/v1",
  );
  assert.equal(
    localLlmEndpoint({ IFUND_LLM_ENDPOINT: "http://localhost:11434" }),
    "http://localhost:11434/v1",
  );
  assert.equal(
    localLlmEndpoint({ IFUND_LLM_ENDPOINT: "http://localhost:11434/custom" }),
    "http://localhost:11434/custom",
  );
});

test("localLlmModel defaults and validates names", () => {
  assert.equal(localLlmModel({}), LOCAL_LLM_DEFAULT_MODEL);
  assert.equal(localLlmModel({ IFUND_LLM_MODEL: "llama3.2:3b" }), "llama3.2:3b");
  assert.equal(localLlmModel({ IFUND_LLM_MODEL: "  qwen2.5:1.5b  " }), "qwen2.5:1.5b");
  assert.equal(localLlmModel({ IFUND_LLM_MODEL: "bad name!" }), LOCAL_LLM_DEFAULT_MODEL);
  assert.equal(localLlmModel({ IFUND_LLM_MODEL: "../escape" }), LOCAL_LLM_DEFAULT_MODEL);
});

test("localStoryImplementation returns a frozen local implementation or null", () => {
  assert.equal(localStoryImplementation({}), null);
  const implementation = localStoryImplementation({
    IFUND_LLM_ENDPOINT: ENDPOINT,
    IFUND_LLM_MODEL: "llama3.2:3b",
  });
  assert.deepEqual(implementation, {
    provider: "local",
    adapter: "openai_compatible",
    model: "llama3.2:3b",
  });
  assert.equal(Object.isFrozen(implementation), true);
});

test("isTextLlmAvailable covers Workers AI and the local endpoint", () => {
  assert.equal(isTextLlmAvailable({}), false);
  assert.equal(isTextLlmAvailable({ AI: { run: async () => ({}) } }), true);
  assert.equal(isTextLlmAvailable({ AI: {} }), false);
  assert.equal(isTextLlmAvailable({ IFUND_LLM_ENDPOINT: ENDPOINT }), true);
});

test("runLocalTextModel posts an OpenAI-compatible request and returns Workers-AI shape", async () => {
  const { fetcher, calls } = captureFetcher();
  const result = await runLocalTextModel(
    { IFUND_LLM_ENDPOINT: ENDPOINT },
    "llama3.2:3b",
    {
      messages: [{ role: "user", content: "Say hello." }],
      max_tokens: 100,
      temperature: 0.5,
      top_p: 0.9,
      response_format: { type: "json_object" },
      stream: true,
      seed: 7,
    },
    { fetcher },
  );
  assert.deepEqual(result, { response: "Hello from the local model." });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${ENDPOINT}/chat/completions`);
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers["content-type"], "application/json");
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.model, "llama3.2:3b");
  assert.deepEqual(body.messages, [{ role: "user", content: "Say hello." }]);
  assert.equal(body.max_tokens, 100);
  assert.equal(body.temperature, 0.5);
  assert.equal(body.top_p, 0.9);
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.equal(body.stream, false);
  assert.equal("seed" in body, false);
});

test("runLocalTextModel rejects bad input and bad responses", async () => {
  const env = { IFUND_LLM_ENDPOINT: ENDPOINT };
  const good = { messages: [{ role: "user", content: "Hi." }] };
  await assert.rejects(
    runLocalTextModel(env, "m", { messages: [] }, { fetcher: captureFetcher().fetcher }),
    /at least one message/,
  );
  await assert.rejects(
    runLocalTextModel(
      env,
      "m",
      { messages: [{ role: "tool", content: "Hi." }] },
      { fetcher: captureFetcher().fetcher },
    ),
    /unsupported message/,
  );
  await assert.rejects(runLocalTextModel({}, "m", good, { fetcher: captureFetcher().fetcher }), /not configured/);
  const { fetcher: failing } = captureFetcher({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(runLocalTextModel(env, "m", good, { fetcher: failing }), /HTTP 500/);
  const { fetcher: malformed } = captureFetcher({
    ok: true,
    status: 200,
    json: async () => {
      throw new Error("bad json");
    },
  });
  await assert.rejects(runLocalTextModel(env, "m", good, { fetcher: malformed }), /unreadable/);
  const { fetcher: empty } = captureFetcher(okResponse(""));
  await assert.rejects(runLocalTextModel(env, "m", good, { fetcher: empty }), /no text/);
  const { fetcher: huge } = captureFetcher(okResponse("x".repeat(64001)));
  await assert.rejects(runLocalTextModel(env, "m", good, { fetcher: huge }), /64,000/);
  const hanging = () => new Promise(() => {});
  await assert.rejects(
    runLocalTextModel(env, "m", good, { fetcher: hanging, timeoutMs: 5 }),
    /timed out/,
  );
});

test("invokeImplementation routes the local adapter; 503 only when hosted is also unavailable", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const { fetcher } = captureFetcher(okResponse("Local story draft."));
    globalThis.fetch = fetcher;
    const result = await invokeImplementation(
      { provider: "local", adapter: "openai_compatible", model: "ifund-local" },
      { IFUND_LLM_ENDPOINT: ENDPOINT },
      { messages: [{ role: "user", content: "Draft a story." }], max_tokens: 100 },
    );
    assert.deepEqual(result, { response: "Local story draft." });

    globalThis.fetch = async () => {
      throw new Error("connection refused");
    };
    await assert.rejects(
      invokeImplementation(
        { provider: "local", adapter: "openai_compatible", model: "ifund-local" },
        { IFUND_LLM_ENDPOINT: ENDPOINT },
        { messages: [{ role: "user", content: "Draft a story." }] },
      ),
      (error) => error.status === 503,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invokeImplementation keeps Workers AI when the endpoint is unset", async () => {
  let calls = 0;
  const env = {
    IFUND_LLM_ENDPOINT: ENDPOINT,
    AI: {
      run: async (model, input) => {
        calls++;
        assert.equal(model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
        return { response: "Workers AI draft." };
      },
    },
  };
  const result = await invokeImplementation(legacyStoryImplementation, env, {
    messages: [{ role: "user", content: "Draft a story." }],
  });
  assert.deepEqual(result, { response: "Workers AI draft." });
  assert.equal(calls, 1);
});

// --- Hosted fallback (owner decision 2026-12-13) ---
import { runTextModel } from "./llmProvider.mjs";

const HOSTED_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const INPUT = {
  messages: [{ role: "user", content: "Private campaign draft text." }],
  max_tokens: 100,
  response_format: { type: "json_schema", json_schema: { type: "object" } },
};

test("runTextModel: failing local endpoint falls back to hosted with full input", async () => {
  const hostedCalls = [];
  const logs = [];
  const originalWarn = console.warn;
  console.warn = (...args) => logs.push(args.join(" "));
  try {
    const result = await runTextModel(
      {
        IFUND_LLM_ENDPOINT: ENDPOINT,
        AI: { run: async (model, input) => {
          hostedCalls.push({ model, input });
          return { response: "Hosted draft." };
        } },
      },
      HOSTED_MODEL,
      INPUT,
      { fetcher: async () => { throw new Error("connection refused"); }, route: "strategy" },
    );
    assert.deepEqual(result, { response: "Hosted draft." });
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(hostedCalls.length, 1);
  assert.equal(hostedCalls[0].model, HOSTED_MODEL);
  // Hosted path keeps the caller's full JSON schema (downgrade is local-only).
  assert.deepEqual(hostedCalls[0].input.response_format, INPUT.response_format);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /hosted Workers AI fallback route=strategy/);
  assert.ok(!logs[0].includes("Private campaign"));
  assert.ok(!logs[0].includes("localhost"));
});

test("runTextModel: endpoint unset serves hosted; local success never calls hosted", async () => {
  let hostedCalls = 0;
  const env = { AI: { run: async () => { hostedCalls++; return { response: "Hosted." }; } } };
  assert.deepEqual(await runTextModel(env, HOSTED_MODEL, INPUT), { response: "Hosted." });
  assert.equal(hostedCalls, 1);
  const { fetcher, calls } = captureFetcher(okResponse("Local."));
  const local = await runTextModel(
    { ...env, IFUND_LLM_ENDPOINT: ENDPOINT }, HOSTED_MODEL, INPUT, { fetcher },
  );
  assert.deepEqual(local, { response: "Local." });
  assert.equal(hostedCalls, 1);
  // Local path downgrades json_schema to json_object.
  assert.deepEqual(JSON.parse(calls[0].options.body).response_format, { type: "json_object" });
});

test("runTextModel: neither local nor hosted available still throws (caller 503)", async () => {
  await assert.rejects(runTextModel({}, HOSTED_MODEL, INPUT), /unavailable/);
  await assert.rejects(
    runTextModel({ IFUND_LLM_ENDPOINT: ENDPOINT }, HOSTED_MODEL, INPUT, {
      fetcher: async () => { throw new Error("connection refused"); },
    }),
    /unreachable/,
  );
});

test("invokeImplementation: local failure falls back to hosted Workers AI", async () => {
  const originalFetch = globalThis.fetch;
  const fallbacks = [];
  try {
    globalThis.fetch = async () => { throw new Error("connection refused"); };
    const result = await invokeImplementation(
      { provider: "local", adapter: "openai_compatible", model: "ifund-local" },
      { IFUND_LLM_ENDPOINT: ENDPOINT,
        AI: { run: async (model) => {
          assert.equal(model, HOSTED_MODEL);
          return { response: "Hosted story draft." };
        } } },
      { messages: [{ role: "user", content: "Draft a story." }] },
      { onHostedFallback: (info) => fallbacks.push(info) },
    );
    assert.deepEqual(result, { response: "Hosted story draft." });
    assert.deepEqual(fallbacks, [{
      requestedAdapter: "openai_compatible",
      requestedProvider: "local",
      servedBy: "workers_ai",
      servedModel: HOSTED_MODEL,
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invokeImplementation: service_binding failure falls back to hosted; no hosted keeps 503", async () => {
  const implementation = {
    provider: "self_hosted", adapter: "service_binding",
    binding: "IFUND_MODEL_LOCAL", model: "self-hosted-model",
  };
  const input = { messages: [{ role: "user", content: "Draft." }] };
  const fallbacks = [];
  const result = await invokeImplementation(
    implementation,
    { IFUND_MODEL_LOCAL: { fetch: async () => { throw new Error("binding down"); } },
      AI: { run: async () => ({ response: "Hosted draft." }) } },
    input,
    { onHostedFallback: (info) => fallbacks.push(info) },
  );
  assert.deepEqual(result, { response: "Hosted draft." });
  assert.equal(fallbacks[0].requestedAdapter, "service_binding");
  assert.equal(fallbacks[0].servedBy, "workers_ai");
  // Missing binding with hosted available also serves hosted.
  const missing = await invokeImplementation(
    implementation,
    { AI: { run: async () => ({ response: "Hosted draft." }) } },
    input,
  );
  assert.deepEqual(missing, { response: "Hosted draft." });
  // Neither available: existing 503 unchanged.
  await assert.rejects(
    invokeImplementation(
      implementation,
      { IFUND_MODEL_LOCAL: { fetch: async () => new Response("no", { status: 503 }) } },
      input,
    ),
    (error) => error.status === 503,
  );
});

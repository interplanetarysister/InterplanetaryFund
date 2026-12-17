import { WorkerEntrypoint } from "cloudflare:workers";
import { slackOperationsRequest } from "./slackOperations.mjs";

// Only explicitly bound Cloudflare services can call this named RPC entrypoint.
// Default fetch is intentionally inert even if a route is accidentally created.
export class SlackOperations extends WorkerEntrypoint {
  async notify(event) {
    if (!["commissioning", "operations_available", "attention_required"].includes(event))
      return {status:400,error:"Unknown operation"};
    const response = await slackOperationsRequest(
      new Request("https://internal.invalid/v1/notify/"+event,{method:"POST"}), this.env);
    return {status:response.status,...await response.json()};
  }
  async health() {
    const response = await slackOperationsRequest(new Request("https://internal.invalid/health"),this.env);
    return await response.json();
  }
}
export default {fetch:()=>new Response("Not found",{status:404,headers:{"Cache-Control":"no-store"}})};

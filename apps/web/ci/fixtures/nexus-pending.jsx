// Local browser fixture only. This is not a production route or auth bypass.
import React from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router-dom";
import NexusCampaignActionPanel from "../../src/components/agents/NexusCampaignActionPanel.jsx";
import {authClient} from "../../src/api/auth.js";
import {askIFundAgent} from "../../src/lib/agentQuestions.js";
import "../../src/index.css";
import "../../src/styles/ifund-next-cosmic.css";
import "../../src/styles/nav-stage.css";
if(!import.meta.env.DEV||!["127.0.0.1","localhost"].includes(location.hostname))throw Error("Local fixture only");
const ownerId=new URLSearchParams(location.search).get("owner");
createRoot(document.getElementById("root")).render(<BrowserRouter><main className="mx-auto max-w-md p-3"><NexusCampaignActionPanel ownerId={ownerId} onRun={p=>askIFundAgent(authClient(),{ownerId,agent:"nexus",question:p.command,campaignId:p.campaignId,requestId:p.requestId})}/></main></BrowserRouter>);

// Independently bundled, public guidance for the migration build.
// These are explanatory articles, not proof that unfinished services are enabled.
// Document only implemented behavior: gated, paused, or unbuilt features are
// described as unavailable, never promised. Keep wording plain and mobile-first;
// product pages stay minimal and link here for detail.
export const helpArticles = Object.freeze([
  {
    slug: "find-your-way-around-ifund",
    category: "Getting Started",
    question: "How do I find pages in IFund?",
    description: "Find your way through the sidebar and mobile navigation.",
    keywords: "navigation menu sidebar mobile pages where find browse home dashboard mission control star map transmissions bottom bar crew station",
    answer: "On a phone, use the bottom bar — Home, Campaigns, Launch, Social, ZENITH. Tap the top-left menu for everything else, grouped as Missions, Crew, and Station. Campaigns are under Star Map (\u201cDiscover campaigns\u201d); signed in, Social Feed is under Crew, or tap Social in the bottom bar.\n\nOn a larger screen, use the left sidebar — it can collapse to icons — or search at the top. The sun/moon button in the header or sidebar switches light and dark themes.\n\nPrivate actions ask you to sign in. IFund confirms whether a save, connection, or payment completed before it reports success — a preview or a button press alone is not proof.\n\nRelated: /help/discover-campaigns and /help/download-and-install."
  },
  {
    slug: "download-and-install",
    category: "Getting Started",
    question: "How do I install IFund on my phone or computer?",
    description: "Install the web app from your browser — no app store account needed.",
    keywords: "download install app pwa android iphone ipad home screen apk",
    answer: "Open /download and choose Install IFund. IFund installs as a web app through your browser, so there is no app-store account and no separate download file.\n\nAndroid: in Chrome, open the browser menu and choose Install app or Add to Home screen.\niPhone or iPad: in Safari, tap Share, then Add to Home Screen. Safari never offers a one-tap install button, so the page shows these steps instead.\nComputer: in Chrome or Edge, use the install icon in the address bar when it appears.\n\nIf no install prompt appears, the Download page shows the manual steps for your device. Installing does not change your account, campaigns, or payments; you sign in with the same account. If IFund is already installed, the page says so. No APK is downloaded here; an Android APK is offered only if a signed public release is available. IFund needs an internet connection — the installed web app does not work offline; if you lose connection, reconnect and refresh."
  },
  {
    slug: "discover-campaigns",
    category: "Campaigns",
    question: "How do I find and compare campaigns on Discover?",
    description: "Search, filter, compare, and see campaigns on the globe.",
    keywords: "discover search find campaigns browse categories compare globe atlas map trending",
    answer: "Open Discover to browse published campaigns. Anyone can browse — no account needed.\n\nSearch and filters: search by campaign name or cause, or tap a category such as Medical, Emergency, Education, Animals, or Disaster Relief. Disaster-relief campaigns are shown first in their own section; the need described there is stated by the organizer.\n\nCompare: choose Compare campaign on up to three campaigns to see them side by side — category, amount raised, goal, and supporters. If a verified total is not available yet, IFund shows “Not shown yet” instead of guessing a number.\n\nGlobe: the Globe tab shows campaigns on a United States map or Earth globe using only approximate city or region locations the organizer approved. Exact addresses are never shown, and drafts and paused campaigns never appear.\n\nTrending campaigns are simply the top campaigns by amount raised, donors, and recency — they are not personalized for you.\n\nRelated: /help/campaign-donations and /help/orbit-shorts."
  },
  {
    slug: "create-a-campaign",
    category: "Campaigns",
    question: "How do I create a campaign?",
    description: "Draft, review, publish, pause — and what publishing requires.",
    keywords: "create start campaign fundraiser draft publish pause resume delete goal story",
    answer: "Sign in with a confirmed email account, then open New Campaign. There are three steps: Campaign basics, Your story, and Review and publish. You can save a private draft at any step and come back to it; saving a draft never publishes anything.\n\nTo publish you need only three things: a campaign name, a story, and a goal above $0. A short summary, cover photo, and template details are optional. Publishing does not require an AI review or a minimum story length. The review step lists anything still missing before you publish.\n\nAfter publishing, your campaign appears on Discover and can receive donations when checkout is available. You can pause a published campaign at any time — pausing hides it from Discover and stops donations — and resume it later. Only drafts can be deleted; a published campaign is paused instead. There is no automatic closing date: an optional end date in setup does not close or hide your campaign.\n\nNever put passwords, card details, or other sensitive financial information in a public story.\n\nRelated: /help/campaign-templates-and-workspace and /help/share-and-embed-a-campaign."
  },
  {
    slug: "generate-a-donation-page",
    category: "Campaigns",
    question: "How do I generate a donation page from text or a link?",
    description: "Describe your cause or paste your other page's link, review the draft, then publish from your workspace.",
    keywords: "generate donation page describe text link import url gofundme draft caption share",
    answer: "Sign in and open Build your donation page draft (/donation-page). Choose one of two ways to start:\n\n- Describe it: write what you are raising for in your own words.\n- Link your other page: paste the address of your existing fundraiser page and IFund imports what it can read from it.\n\nIFund builds a private draft — title, short description, story, and goal. Nothing is published and no facts are invented for you: review every field, fix anything wrong, and add cover art in your campaign workspace. If an import could not read something, the draft says so instead of guessing.\n\nWhen you save, you get your donation page link and a ready share caption that points back to your IFund page. Publish from the workspace when you are ready; until then the page stays a private draft. Content you create in Media Studio can link to the same page — see /help/media-studio.\n\nRelated: /help/create-a-campaign and /help/share-and-embed-a-campaign."
  },
  {
    slug: "campaign-templates-and-workspace",
    category: "Campaigns",
    question: "How do templates and the campaign workspace work?",
    description: "Start from a layout, then manage your campaign in one place.",
    keywords: "templates layouts design workspace edit tabs story media updates transmissions goals missions map",
    answer: "Templates: open Templates, pick a category, and preview suggested layouts on desktop and mobile. Choosing “Start with this template” opens the campaign editor with that category and look preselected — it never overwrites an existing draft and never publishes anything. Template questions are all optional, and templates never create donations or testimonials.\n\nWorkspace: open your campaign's workspace to manage it. The tabs are Story, Media, Updates, Goals, Finance Tasks, Spending, Tasks, Growth, and Missions.\n\n- Story, Media, and Goals are where you edit your text, cover image, and goal. For a live campaign, changes apply when you choose Save changes.\n- Updates: publish a transmission in the Updates tab and it appears on your public campaign page; you can also share it through the Social Feed.\n- Finance Tasks shows your verified donation totals and links to Finances. Spending is not tracked yet, so it honestly shows that nothing has been recorded.\n- Tasks and Missions show real linked private missions only. Growth links to strategy and analytics tools.\n\nUse Publish or Pause in the workspace footer, and View public page to see what visitors see."
  },
  {
    slug: "share-and-embed-a-campaign",
    category: "Campaigns",
    question: "How do I share or embed a campaign?",
    description: "Share links, social sharing, and the embed card.",
    keywords: "share embed link facebook x linkedin bluesky email copy iframe website",
    answer: "Published campaigns have a share kit on the campaign page. You can use your device's share sheet, share to X, Facebook, Bluesky, or LinkedIn, share by email, or copy the link. IFund prepares the link for you — nothing is posted until you confirm it in that app or service.\n\nEmbed: choose “Embed this campaign” and copy the embed code to place a campaign card on your own website. The card shows the cover, title, summary, and verified totals, and links back to the campaign page. Payment never happens inside an embedded card — donors always donate on IFund. Draft or paused campaigns show as unavailable in embeds.\n\nCampaign updates are shared the same way: post to the Social Feed and link your campaign, so supporters can follow along.\n\nRelated: /help/social-feed and /help/connect-another-platform."
  },
  {
    slug: "campaign-donations",
    category: "Donations",
    question: "Can I donate to a campaign right now?",
    description: "How live campaign donations are verified.",
    keywords: "donate donation give paypal card guest checkout active campaign",
    answer: "Live PayPal campaign donations are enabled on published, active campaigns. The Donate button follows the production payment-service health gate: if checkout is temporarily unavailable, the campaign page shows donations as unavailable and no payment starts. Donations are not available inside the native mobile app yet — use the website.\n\nYou can donate as a guest without an IFund account (PayPal decides whether guest card payment is offered), or sign in so the gift appears in your giving history. Only provider-confirmed, reconciled gifts are recorded in campaign totals and receipts. Platform-support payments remain separate and do not fund individual campaigns.\n\nSee /help/donating-fees-and-receipts for amounts, the optional fee cover, and receipts. No payment starts from this help article."
  },
  {
    slug: "donating-fees-and-receipts",
    category: "Donations",
    question: "What fees and options will I see when I donate?",
    description: "Amounts, optional fee cover, optional IFund support, and receipts.",
    keywords: "donate fees cover paypal fees handling platform support 10 percent receipt total refund chargeback",
    answer: "You choose the gift amount: from $1 to $1,000,000 USD. Quick amounts are $5, $10, $25, $50, $100, and $250, or enter your own. Payment is through PayPal — PayPal account, eligible card, or Google Pay where shown. Card details go to PayPal, never to IFund.\n\nTwo optional add-ons may appear, and the summary always shows your exact total before you approve:\n\n1. Cover PayPal fees & handling (optional, checked by default). This adds an estimated amount, calculated on your gift plus any optional IFund support you added, so the campaign receives your full gift. You can uncheck it or slide it down to $0. If you do not cover it, the fee comes out of your gift instead. The estimate can differ slightly from PayPal's actual fee.\n\n2. Optional support for Interplanetary Fund (unchecked by default). This adds 10% of your gift to support IFund itself. It is entirely optional, separate from the campaign donation, and never credited to the campaign.\n\nExample at the fee schedule shown at checkout: a $25 gift with full fee cover and no IFund support totals about $26.01. The checkout summary is the exact amount you approve.\n\nReceipts: after a verified payment you see a confirmation. Signed-in donors find receipts under Finances → My giving. A receipt shows the gift amount only, so it will not match your total charge if you added fee cover or IFund support. Guest donations are not added to an account history.\n\nIf confirmation seems delayed, check your receipt or PayPal activity before donating again, so you do not give twice by accident.\n\nRefunds: there is no self-serve refund button. If something went wrong, contact support with your PayPal receipt details. A change of mind does not always create a refund entitlement; your legal rights are not waived. Verified refunds and chargebacks reduce campaign totals.\n\nCrypto donations are not accepted yet."
  },
  {
    slug: "payment-holding-and-withdrawals",
    category: "Money & Withdrawals",
    question: "When can I withdraw campaign funds?",
    description: "Held funds, the withdrawal fee (7% Free, 3% Premium, 1% Unlimited), the $10 minimum, and payout review.",
    keywords: "withdraw withdrawal payout held 7 percent fee minimum 10 dollars reserve review timing when",
    answer: "You can reserve provider-cleared funds for payout review now if you are eligible; reserving does not send money. Payout execution is not yet enabled, so verified donations are held for their designated campaigns and no payout date is guaranteed. This article cannot start a withdrawal.\n\nHow it works, and what you can prepare now:\n\n- The Withdrawals page checks your eligibility: a confirmed email account, two-factor authentication with an authenticator app, and your confirmed IFund account email connected as the PayPal payout recipient.\n- Only provider-cleared, reconciled funds count as available. A completed donation is not automatically cleared for payout, and refunds or reversals reduce the available amount.\n- The minimum withdrawal request is $10. IFund's platform fee is 7% of the amount withdrawn on Free, 3% on Premium (trial included), and 1% on Unlimited, resolved when you request the withdrawal and recorded on it. It is deducted once at withdrawal — never added to a donor's checkout total. Example: withdrawing $100 means a $7.00 fee and $93.00 net on Free, or a $3.00 fee and $97.00 net on Premium.\n- “Reserve for payout review” reserves funds for review — it does not send money. A request shows as under review until payout execution is enabled and PayPal confirms success. You can cancel a hold while it is under review.\n\nAvailability depends on provider clearing and checks, so IFund does not promise a specific number of days. Your status is always shown on the Withdrawals page.\n\nRelated: /help/finances-and-ledger."
  },
  {
    slug: "finances-and-ledger",
    category: "Money & Withdrawals",
    question: "Where do I see my donations, receipts, and balances?",
    description: "The Financial center: giving, campaign totals, and verified records.",
    keywords: "finances ledger balance receipts giving history totals verified sandbox pending",
    answer: "Open Finances, the Financial center, after signing in. It brings together your verified records in one place:\n\n- Campaign finances: verified gifts received by your campaigns, with counts.\n- My giving: your donation receipts, including refunded or reversed gifts, which stay visible but do not count in giving totals.\n- Withdrawal verification: your eligibility steps and balances.\n\nOnly verified, reconciled records appear. Pending gifts, test or sandbox payments, and optional IFund platform support are excluded from campaign totals. A campaign's public raised total counts captured gifts only, so it can be higher than the amount available to withdraw if donors did not cover payment fees.\n\nIf a total is unavailable, IFund shows it as unavailable rather than claiming zero.\n\nRelated: /help/donating-fees-and-receipts and /help/payment-holding-and-withdrawals."
  },
  {
    slug: "connect-another-platform",
    category: "Connections & Publishing",
    question: "How do I connect another app?",
    description: "Secure sign-in, saved links, and guides — and what each one allows.",
    keywords: "connect connections platforms facebook instagram youtube oauth link publish auto-post share",
    answer: "Open Connections and choose a platform. There are three kinds of connection, and they are not the same:\n\n- Secure sign-in: you sign in on the platform itself and approve specific permissions. Only this can ever allow IFund to act on that account, and only within the permissions you approved. If a tile says secure sign-in is not set up yet, that platform cannot be connected this way today.\n- Saved link: you save a public page address privately. This does not sign you in, read earnings, or enable posting.\n- Guide: a shortcut that opens the app. It shares no access at all.\n\nA visible icon or an unfinished authorization does not mean IFund can publish to that account. Check for an explicit verified result.\n\nPublishing: direct posting from IFund is being rolled out for Facebook Pages first and is only available when the page shows it as live and your Page is connected with approved permissions. Paid Premium members can opt into agent auto-posting to a connected Facebook Page once it is approved and switched on; other platforms are not auto-posting destinations yet — use the share tools to post there yourself. Your per-platform sharing preference can be draft-for-review, auto-post where eligible, or never suggest that platform.\n\nDisconnecting stops future access; posts already published on that platform remain there.\n\nRelated: /help/share-and-embed-a-campaign and /help/ai-platform-permissions."
  },
  {
    slug: "ai-platform-permissions",
    category: "AI Assistance",
    question: "What can IFund AI do with my connected accounts?",
    description: "Your AI team, permission controls, and actions that always need your go-ahead.",
    keywords: "ai agents permissions consent connected accounts publish send approval safety",
    answer: "You chat with ZENITH, your single IFund agent. Behind ZENITH is a specialist team — writing, strategy, finance checks, communications, outreach, growth and connections — so one conversation can finish many kinds of work: ZENITH routes each task to the right specialist, they do it, and ZENITH verifies it and returns the result with a receipt. Nothing is published, paid, or sent outside IFund by a chat alone.\n\nOne permission covers the whole team: the “AI Assistance — Let IFund AI help me” switch in Permissions grants ZENITH and every specialist together — you never grant access agent by agent. AI Assistance is on by default for chat; if you change it, save to apply. Image, video, narration, and Gemini generation check your saved setting — if they ask you to turn it on, save On in Permissions. This switch alone does not connect accounts or let AI post elsewhere: connected-account tools have their own toggles in Permissions, off until you turn them on, and changes wait for your approval. Agent posting access is a separate key you can revoke anytime. Inside the team, each specialist still only gets the tools its job needs. Turning it off does not delete saved content, disconnect accounts, revoke an agent posting key, or remove a Gemini key — do those in Permissions or Connections. Agents see your own account context only; an admin can view one selected member’s unpublished information only after selecting them with a reason, and it is audit-logged.\n\nWith AI assistance on, ZENITH can carry out bounded actions on your own account when you clearly ask, such as drafting and saving your story, creating a campaign draft, publishing or pausing your campaign, posting to the IFund Social Feed, or updating your profile — with the specialist who did the work named in the receipt. If you only ask for advice, you get advice — no change is made.\n\nThese always need your separate, explicit go-ahead in that workflow: publishing or sending anything outside IFund, money movements, withdrawals and refunds, billing changes, password or email changes, and account deletion. An AI switch never authorizes payments or bypasses a provider's approval.\n\nRelated: /help/ai-team-and-allowances and /help/connect-another-platform."
  },
  {
    slug: "ai-team-and-allowances",
    category: "AI Assistance",
    question: "Who is on my AI team, and what are the AI allowances?",
    description: "Meet the agents, plus creation and question limits for Free, trial, Premium, and Unlimited.",
    keywords: "ai team agents nexus reach story polaris orbit echo pulse forge link discover allowance credits limit creations questions",
    answer: "You chat with one agent: ZENITH, your Chief of Staff. Behind ZENITH works your specialist team — SAGA (campaign writing), MERIDIAN (strategy), PERIGEE (finance), RESONANCE (communications), AURORA (outreach), CRUCIBLE (growth), TETHER (managed connections), ASTROLABE (connection discovery) and BEACON (outreach, connections and growth). Start with ZENITH — you never have to pick who to ask. ZENITH routes each task to the right specialist, they do the work, and ZENITH verifies it and brings back the finished result with a receipt. Specialist shortcuts in chat and on the Agents page are optional, never a required step. Your team knows current IFund features and works from your own campaigns, library, and queues only — not other members’ private work. One AI permission covers ZENITH and the whole team. If a specialist is unavailable, IFund says so honestly rather than pretending it replied.\n\nTwo separate allowances apply:\n\nAI creations — writing, artwork, image improvement, video, narration, and marketing visuals share one pool. Eclipse Gemini prompt help uses Google quota, not creations.\n- Free and trial accounts: 15 creations per rolling 7 days. Video and marketing-visual generation need Premium (trial included).\n- Paid Premium: 50 creations per month, renewed with each verified monthly payment. Unused creations do not roll over.\n- Unlimited: unlimited creations with a disclosed fair-use ceiling of 200 creations per day.\n- Referral reward: each new member who uses your code and publishes a first campaign earns you 24 hours of unlimited AI creations and agent questions, stacking with no cap.\n\nAgent questions — chat questions to your team.\n- Free and trial accounts: 20 questions per day, resetting at midnight UTC.\n- Paid Premium and Unlimited: unlimited questions while the subscription is active.\n\nOnly finished creations count. A failed attempt may hold a slot for up to 30 minutes, then it frees up. Manual campaign tools remain free on every plan.\n\nRelated: /help/subscriptions and /help/media-studio."
  },
  {
    slug: "media-studio",
    category: "AI Assistance",
    question: "What can I make in Media Studio?",
    description: "Images, video, audio, your private library, and publishing.",
    keywords: "media studio image video audio generator editor library publish artwork narration music eclipse gemini prompt byok own key storyboard scenes concierge",
    answer: "Open Media Studio after signing in. Tabs: Generator, Editor, Audio, Library, Publish. Generator is one project with Image, Video, Scenes, Audio, and Post tabs — switching tabs loses nothing, and Save, Generate, and Post stay in reach.\n\nImage: create artwork for your cause, or improve an image you already have (JPG, PNG, WebP, or AVIF up to 5 MB; you confirm you have the rights), then pick start and end frames. A finished image opens in the Editor, labelled IFund-generated (an improved upload stays labelled Uploaded). From there: Turn into a video, Add sounds, Publish, or Back to Generator — your prompt is kept. Images save to your private library when space allows; if saving fails, the page says so. Nothing publishes until you choose Post.\n\nScenes: sequence up to 8 stills, each with its own prompt and length.\n\nVideo (Premium or trial): pick a campaign or name a goal, describe 3–10 seconds, and choose where it is made — Prepared for you (automated concierge: queued, checked about every 15 minutes, lands in your library labelled Concierge-made), the IFund video provider, or My own server (see /help/self-hosted-video). End frames and Scenes need Prepared for you or your own server. If a route is off or its free pilot is full, the page says so and never switches you to a paid option automatically.\n\nEclipse Studio (on Connections): Gemini can help write image and video prompts — copy the result into Media Studio. Use IFund\u2019s shared free quota or connect your own free Gemini key; only a masked hint is shown, and you can disconnect it. Images still generate free in the Generator; Gemini image generation is own-key only and may bill your Google account. Free-tier content may be reviewed by Google, so do not send sensitive information. Saved creations stay in your IFund library.\n\nEditor: frame an image or video for social sizes (square, portrait, story, wide), adjust brightness, contrast, color, and warmth, and download a frame still or a graded video (graded export needs an uploaded file of 2 minutes or less in a supporting browser; linked videos cannot be frame-stilled or graded). It is a preview tool — your original file is not changed. There is no trim timeline or burned-in captions editor.\n\nAudio: mix voice, music, and effects tracks, soften music under voice, save presets, and download the mix as a WAV file. You can also add a soundtrack or generated narration to a saved video; that plays on IFund but is not baked into a downloaded file, and music-softening is live-playback only, not in the WAV.\n\nLibrary: your private media library holds up to 50 files or 256 MB. Open it any time at /media-studio?tab=library, from the “Open your media library” link in the Generator, or from My Profile. Generated images and finished videos save there with type and source badges (IFund-generated, Concierge-made, Generated on your server, Uploaded). Images up to 5 MB, video up to 40 MB, audio up to 16 MB.\n\nPublish: your media and caption carry into the Social Feed composer attached, with your donation-page link added. Review, then post. Media Studio does not post directly to external platforms — download the file to share it elsewhere.\n\nAI creations in Media Studio count toward your AI allowance — see /help/ai-team-and-allowances."
  },
  {
    slug: "self-hosted-video",
    category: "AI Assistance",
    question: "How do I generate video on my own server?",
    description: "Connect your own computer with ComfyUI or the IFund Connector and render detailed video models for free.",
    keywords: "self-hosted own server comfyui connector gpu wan video generate local computer android phone",
    answer: "In Media Studio, open Generator, then the Video tab, and choose “My own server (self-hosted)” — detailed video models on your own computer, using your GPU. Rendering is free on your hardware; it still counts as one AI creation, and video generation needs Premium or trial. Clips are 3–10 seconds, up to 2 jobs at a time, and the finished video lands in your private media library (40 MB cap) labeled “Generated on your server”, ready to edit and publish like any other media. Start and end frames and Scenes work on your server.\n\nEasiest setup — IFund Connector (works at home, no port forwarding):\n1. On a computer with an NVIDIA GPU, install ComfyUI and start it. Download the three Wan2.2-TI2V-5B model files named in the in-app setup guide into ComfyUI's model folders. You are responsible for the model licence for your use. The model fits 8 GB of GPU memory with ComfyUI offloading; 12 GB is the realistic target, and it has no sound of its own — add narration or music in the editor afterward.\n2. In Media Studio → Video → My own server, choose IFund Connector and save. Copy the connector token shown once.\n3. Run the free Connector script on the same computer as ComfyUI with that token, then tap Test connection in Media Studio. It tells you honestly whether your Connector checked in.\n4. Generate. The job shows waiting for your server, then rendering with elapsed time (progress only if your server reports it), then saved to your library.\n\nOther options: ComfyUI at a public https address you control, or your own Custom API. IFund cannot call private or local addresses directly — that is a security rule — so a computer at home uses the Connector.\n\nPhones, honestly: generating, editing, and publishing from your Android phone works with your computer doing the rendering. Rendering on the phone itself is not available — pair to your computer through the Connector, or use Prepared for you in the same editor.\n\nIf your server is offline or a render fails, the job shows the real error and you can generate again — IFund never substitutes a different video. The connector token is shown once and stored hashed; saving setup again replaces it. No API key is asked for.\n\nRelated: /help/media-studio and /help/ai-team-and-allowances."
  },
  {
    slug: "account-access",
    category: "Account & Security",
    question: "How do I access my account?",
    description: "Sign-in, email confirmation, and avoiding duplicate accounts.",
    keywords: "account sign in login register email confirmation duplicate access original",
    answer: "Sign in with your email and password. When you register, you review the Terms and Privacy Policy, then confirm your email from the link IFund sends you. Some member features need a confirmed email and an active account. Google or Facebook sign-in buttons appear only when they are configured — email sign-in always works.\n\nIf you cannot find your campaigns, sign in with the same email you used before rather than creating a duplicate account, which would not contain your campaigns. Use “Forgot password?” on the sign-in page if needed — see /help/account-security-and-deletion.\n\nNever send passwords, one-time codes, API keys, or payment card information in a help request. IFund support will never ask for them."
  },
  {
    slug: "account-security-and-deletion",
    category: "Account & Security",
    question: "How do I reset my password, secure my account, or delete it?",
    description: "Password reset, sessions, two-factor for withdrawals, and account deletion.",
    keywords: "password reset forgot security sessions sign out devices two-factor 2fa delete account close",
    answer: "Forgot your password? Choose “Forgot password?” on the sign-in page and IFund emails you a recovery link or code. For privacy, the page gives the same message whether or not the address is registered. Open the link to choose a new password.\n\nSessions and devices: in Permissions, the devices section shows this browser and lets you sign out here or sign out other sessions. Signing out other sessions revokes their refresh access; it does not disconnect external platforms you connected.\n\nTwo-factor authentication with an authenticator app is required before your first withdrawal. It is not required to register, sign in, or create a campaign.\n\nDeleting your account: open Delete account from your profile, confirm, and your request enters a deletion queue with a reference you can track. Deletion is reviewed — ownership, financial, tax, legal, and dispute records may need to be kept, so published campaigns and financial records are not erased instantly. You can cancel the request and keep your account any time before disablement begins. There is no fee, and you are notified when deletion completes. No fixed timeline is promised.\n\nRelated: /help/profile-devices-and-onboarding."
  },
  {
    slug: "profile-devices-and-onboarding",
    category: "Account & Security",
    question: "How do I set up my profile and get started?",
    description: "Profile, public page, friends, referrals, and the onboarding steps.",
    keywords: "profile photo handle bio public friends referrals onboarding setup devices sessions",
    answer: "Your profile holds your photo, display name, handle, and bio. You choose whether to publish a public profile page and whether your posts show on it. You can feature up to six of your campaigns, and manage friends and friend requests there — friends see each other's posts in the Following feed.\n\nNew here? Onboarding walks through four steps: your profile, AI Assistance, connecting accounts, and starting fundraising. Nothing is published or connected automatically during onboarding — each step waits for your choice.\n\nReferrals live in the Referrals tab of your profile.\n\nDevices and sessions are managed in Permissions — see /help/account-security-and-deletion."
  },
  {
    slug: "subscriptions",
    category: "Subscriptions",
    question: "How do Premium, Unlimited, the free trial, and billing work?",
    description: "Free trial, Premium and Unlimited prices, cancelling, failed payments, and what each tier includes.",
    keywords: "premium unlimited subscription trial free 14 days card saved price 4.99 9.99 annual yearly one-time cancel billing failed payment editorial featuring withdrawal fee inbox fair use",
    answer: "Free is $0: create and publish campaigns, 15 AI creations per rolling 7 days, 20 agent questions per day, and a 7% withdrawal fee.\n\nThe Premium monthly plan may start with a free trial for new users; the length shown at checkout is the length you get. Your payment method is saved when you approve at PayPal and charged $4.99/month when the trial ends — cancel before then and you pay nothing. There is no setup fee. During the trial, AI creations stay at the free level of 15 per rolling 7 days and agent questions at 20 per day, and the withdrawal fee is already the Premium 3%.\n\nPrices:\n- $4.99/month after the trial, recurring until you cancel.\n- $49.99/year — saves $9.89, about two months free.\n- $4.99 one time for one month, with no renewal. An optional fee cover (checked by default, removable) may raise the total shown before you approve. You can buy another month after it expires.\n\nThe Plans page always shows which options are currently open for enrollment — if an option says verification is pending or not accepting enrollment, it cannot be purchased yet, and IFund will not charge you for it. New subscriptions are purchased on the website, not in the mobile apps; you can still view status and cancel there.\n\nPaid Premium includes 50 AI creations per month, unlimited agent questions, agent auto-posting you opt into for a connected Facebook Page once posting is approved and switched on for your account (other platforms are not auto-posting destinations yet), eligibility for IFund editorial featuring on Discover, and a 3% withdrawal fee instead of the Free 7%. Editorial featuring never guarantees donations.\n\nUnlimited is $9.99/month or $99.99/year: everything in Premium, unlimited AI creations with a disclosed fair-use ceiling of 200 creations per day, an @interplanetaryfund.com inbox included (no $1 add-on; a reserved address is not a working mailbox until mail routing is verified for it), editorial priority on Discover, and a 1% withdrawal fee. Unlimited can be purchased through PayPal from the Plans page or Subscriptions whenever it is shown as verified and available there; if it is ever shown as not accepting enrollment, it cannot be purchased until that changes. See /help/ai-team-and-allowances.\n\nCancelling: cancel anytime in Subscriptions. Premium continues through the period you already paid for, then your account returns to Free with campaigns and data intact. There is no pause option.\n\nIf a payment fails, Premium ends immediately — there is no grace period. Your campaigns, stories, media, donor lists and balances stay on Free. Update your payment method in PayPal and subscribe again when you are ready, with no new setup fee.\n\nAn optional campaign email address is $1/month extra for verified paid Premium members, approved separately, and is included with Unlimited. A reserved address is not a working mailbox until IFund verifies payment (where required) and mail routing for it. Members with an active mailbox can read mail and compose replies in Mail; a composed message shown as queued has not been sent until outbound sending is verified.\n\nReferrals: each new member who uses your code and publishes a first campaign earns you 24 hours of unlimited AI use. Rewards stack with no cap.\n\nNo subscription purchase starts from this help article. See plans at /plans."
  },
  {
    slug: "community",
    category: "Community",
    question: "Where are community discussions?",
    description: "Social Feed posts, community groups, and where discussions happen.",
    keywords: "community discussions groups posts social feed public",
    answer: "Community shows groups plus the public recent-updates feed and composer on one page; group-only posting is not connected, so discussions are public in the Social Feed. Anyone can read public posts; posting needs a signed-in account with a verified email.\n\nTransmissions (Messaging) is where you chat with ZENITH, with your specialist team working behind it — it is not private messaging between members. Mail and Notifications (the bell) are separate — see /help/messaging-mail-and-notifications.\n\nSee /help/social-feed, /help/community-groups, and /help/messaging-mail-and-notifications."
  },
  {
    slug: "social-feed",
    category: "Community",
    question: "How does the Social Feed work?",
    description: "For You and Following, posting, likes, replies, friends, and reporting.",
    keywords: "social feed posts for you following likes replies comments friends share hashtag planets feature",
    answer: "The Social Feed has four tabs: Posts, Shorts, Stories, and News. Anyone can read; posting, liking, and replying need a signed-in account with a verified email.\n\nFor You mixes member posts and campaign videos, ordered by recency, planet upvotes, and Featured placement. Following shows posts from your friends and yourself in time order. Use hashtags to filter topics.\n\nPosting: write up to 2,000 characters, attach an image, video, or audio file, choose media from your library, or paste a public YouTube or Vimeo link. Drafts sync privately to your account when available, otherwise they stay on this device. Publish to IFund when ready. Publishing to IFund never posts to your other social accounts automatically — share tools prepare a post for you to review and confirm in that app.\n\nOn member posts you can Like for free, upvote with planets for a stronger boost, reply in the public discussion, share, and Report. You can feature your own post with planets — see /help/planets. Campaign cards and campaign Shorts show Donate, View campaign, planets, Share, and Discuss (a public Social post linking the campaign — campaigns have no comment thread of their own). Community Shorts carry the same Like, Replies, Share, and planets as posts, plus a Donate button when the post itself links a campaign page; Donate always goes to that exact linked campaign. On a phone, Shorts fills the screen under the tabs — swipe up or down to move between clips.\n\nFriends: visit a member's profile to send a friend request. There is no follow-a-person button; following applies to campaigns, which you can follow from the campaign page and manage under Followed campaigns.\n\nPosts cannot be edited or deleted after publishing, and there is no block or mute tool. If a post breaks the rules, use Report — see /help/safety-and-reporting."
  },
  {
    slug: "community-groups",
    category: "Community",
    question: "How do community groups work?",
    description: "Browse, join, and create groups — and where group members post.",
    keywords: "groups community join create leave members discussions",
    answer: "Open Community to browse community groups. Anyone can look; joining or creating a group needs a signed-in account.\n\nCreate a group with a name and a short purpose and guidelines note. The group is published right away. Join or leave a group from its page; membership identities stay private, and there is no public member list.\n\nGroup-only posting is not connected yet: members post in the public Social Feed, where everyone can see and join the discussion. Link your group or campaign in your post so people can find it.\n\nRelated: /help/social-feed."
  },
  {
    slug: "orbit-shorts",
    category: "Community",
    question: "What are Orbit Shorts?",
    description: "Short campaign and community videos, and how videos get there.",
    keywords: "shorts orbit video watch clips swipe planets",
    answer: "Orbit Shorts is a feed of short videos from published campaigns and public community posts. Open Shorts from Star Map or the Social Feed's Shorts tab. Anyone can watch.\n\nTap Load video, then press play in the player — clips never autoplay. Move between clips with Previous and Next, swipe, or arrow keys. Campaign clips show Donate; community clips link to the post. You can give planets or open the original on its provider. Captions or a video description are checked when a clip loads.\n\nThere is no upload button inside Shorts. A clip appears when an active campaign or public post includes a supported video, attached or linked. If no videos qualify yet, Shorts honestly shows “No Orbit Shorts yet.”\n\nRelated: /help/social-feed and /help/planets."
  },
  {
    slug: "stories-news-and-blogs",
    category: "Community",
    question: "What are Stories, News, and blogs on IFund?",
    description: "Community blogs, the IFund Reporter, and official publications.",
    keywords: "stories news blogs reporter newscaster articles publications write publish",
    answer: "The Social Feed's Stories tab collects community blogs and Interplanetary Fund Reporter stories. The News tab — the IFund Newscaster — shows official Reporter items and official publications only, with the date of the latest update shown honestly; older items are never presented as breaking news.\n\nAnyone can read stories and publications. Articles do not have comment threads; choose “Discuss this story on Social Feed” to start a public discussion linked to the article. Some publications offer a PDF to open.\n\nWriting a blog needs a blog subscription entitlement; if your account is eligible, My Blog lets you create your blog, save drafts, and publish stories — publishing needs a headline, summary, and story text. Official Reporter publishing is limited to verified IFund staff. You can edit a published story in My Blog, but there is no delete or unpublish button, so review before publishing. Give planets to stories from the list, share an article, or discuss it on the Social Feed. News shows the latest official update date when one exists and says so when nothing newer has been published.\n\nRelated: /help/social-feed."
  },
  {
    slug: "messaging-mail-and-notifications",
    category: "Community",
    question: "What is the difference between Messaging, Mail, and Notifications?",
    description: "AI team chat, your IFund mail, alerts, and reminders.",
    keywords: "messaging transmissions mail inbox outbox queued mailbox notifications alerts reminders messages dm push email bell unread",
    answer: "Messaging is your single chat with ZENITH. Ask a question or request finished work — “draft my story and save it”, “check my budget”, “prepare a thank-you email” — and the specialist team behind ZENITH does it and returns the result with a receipt. You never choose an agent. Nothing is published, paid, or sent outside IFund without your go-ahead. Messaging is not private messaging between members — IFund does not offer member-to-member direct messages.\n\nMail: everyone sees connected-platform items and account notifications, with search, filters, and mark-done. An @interplanetaryfund.com mailbox is separate — included with Unlimited or +$1/month with Premium, active only after payment (where required) and routing are verified. Without an active mailbox you cannot compose. Mailbox messages have read/unread and Reply; the Outbox lists queued, sending, sent, failed, and cancelled mail, and queued mail can be cancelled. Queued means not sent: outbound sending stays off until the email provider is verified. External links in imported items are not opened from Mail.\n\nNotifications: the bell shows unread account alerts. Open a notice to go to the item or repair page, mark one or all displayed read, or test inbox delivery. You can schedule reminders for yourself, from 1 minute to 30 days ahead (up to 10 per day and 20 pending); they arrive in Notifications, typically within five minutes. No push or email alert is sent.\n\nRelated: /help/ai-team-and-allowances."
  },
  {
    slug: "safety-and-reporting",
    category: "Community",
    question: "How do I report a post or get help with a safety problem?",
    description: "Reporting posts, moderation review, and contacting support safely.",
    keywords: "safety report post moderation abuse spam block support ticket help",
    answer: "If a Social Feed post breaks the rules, sign in and choose Report on the post, explain why, and submit. Reported posts are temporarily hidden while an administrator reviews them, and can be restored or removed after review. There is no block or mute tool, and no appeal button — contact support if you believe a decision was wrong.\n\nFor account, payment, or campaign problems, signed-in members can open a support ticket from the Help Center's Support tickets tab and track its status. Public email contact is support@interplanetaryfund.com.\n\nProtect yourself: never include passwords, one-time codes, card details, or secret tokens in a report or support message. IFund will never ask for them. Be careful with anyone asking you to move donations or payments off IFund."
  },
  {
    slug: "planets",
    category: "Community",
    question: "What are planets and how do planet upvotes work?",
    description: "Planets: buying, upvoting, lifetime rank, leaderboard and featuring.",
    keywords: "planets buy upvote wallet lifetime leaderboard featuring gift points boost",
    answer: "Planets are points. They have no cash value, nobody can cash them out, and creators receive planets and rank, not money.\n\nBuying planets: planets cost $1 each. Your purchase helps fund the maintenance and improvement of Interplanetary Fund, and you receive the planets as a thank-you gift. It is a purchase, not a tax-deductible donation. When buying is shown as available on the web, planets are sold in packs of 5, 10, 25 or 50 at $1 each, one time with no automatic renewal, through PayPal or card. If checkout shows buying is not open yet, no payment is started. Planet purchases are not available in the mobile app yet. If checkout shows an error and no payment was taken, check your purchase status in the dialog before paying again, so you are never charged twice.\n\nYour wallet: your balance is the planets you can spend. If you try to give more planets than you hold, IFund offers a top-up for the difference.\n\nUpvoting: use planets to upvote posts, stories, discussion threads and campaigns. The planet count shows on the item. Planet upvotes lift it in the feed, and the creator's lifetime planet total grows. Likes are still free; a planet upvote is a stronger boost. You may upvote your own content.\n\nLifetime planets and leaderboard: lifetime planets only go up, even when you spend planets. Leaderboards rank creators by planets received and gifters by planets given, over lifetime, monthly and weekly periods.\n\nThe feed: every post gets baseline placement when published. Posts with high engagement, especially planet upvotes, can show again and climb. Older posts fade unless engagement keeps them climbing. See /help/social-feed.\n\nFeaturing: feature your own post or campaign for 10 planets; it is labeled Featured for 24 hours. Featured items are capped in the feed so it stays mostly community content.\n\nBetting planets is not available. If it is ever added, it will be announced here first.\n\nRefunds and problems: planet purchases follow the billing provider's refund rules for digital goods. Spent planets cannot be returned. Never send passwords or card details in a help request."
  },
  {
    slug: "legal-and-fees",
    category: "Legal & Policies",
    question: "Legal disclosures and fees: who is responsible, what does IFund charge?",
    description: "Nonprofit fundraiser responsibility, withdrawal and donor fees, crypto, and AI agent actions in plain language.",
    keywords: "legal fees nonprofit fundraiser disclosure crypto agent liability withdrawal fee platform support",
    answer: "Who is the fundraiser? When a campaign raises money for a nonprofit or another person, the campaign creator — not IFund and not the named nonprofit, unless the nonprofit itself created the campaign — is the legal fundraiser responsible for delivering funds as described. Naming a nonprofit does not mean it endorses or authorized the campaign. AI-written stories use generic descriptions of named nonprofits unless documented permission is on file.\n\nFees: donations are $1 to $1,000,000. Withdrawal fees are deducted once at withdrawal: 7% Free, 3% Premium, 1% Unlimited. The minimum withdrawal is $10. At checkout, covering processing costs is optional, pre-selected, and reducible to $0, itemized as PayPal fees & handling at 2.89% + $0.29 for one-time donations. An optional 10% platform-support contribution is shown unchecked and only added if you choose it.\n\nCrypto: IFund does not custody cryptocurrency and never holds private keys. If crypto donations launch, they will run only through a licensed processor that converts to USD, with a 3% fee shown before you confirm. Crypto is not live yet.\n\nAI agents: actions an IFund agent takes at your direction are taken on your behalf; money movement and external publishing always require your separate approval. IFund agents are AI, disclosed as AI, and cannot give legal, tax, or medical advice.\n\nThis summary does not replace the Terms of Service at /terms or the Privacy Policy at /privacy."
  },
  {
    slug: "copyright-and-intellectual-property",
    category: "Legal & Policies",
    question: "Where are the legal and privacy documents?",
    description: "Public agreements, privacy and content permissions.",
    keywords: "legal terms privacy copyright policy rights documents",
    answer: "Read the current Terms of Service at /terms and Privacy Policy at /privacy. Only the published, current legal documents control your rights; a help summary cannot replace their text. Contact the platform for questions about particular content licenses or permissions.\n\nRelated: /help/image-credits and /help/legal-and-fees."
  },
  {
    slug: "image-credits",
    category: "Legal & Policies",
    question: "Image credits: who made the artwork and photos on IFund?",
    description: "Full linked credits for the ESA/Hubble space artwork and free-license nature backdrops.",
    keywords: "image credits photo credits hubble esa nasa stsci cc by license nature backdrops attribution copyright artwork",
    answer: "IFund uses credited artwork and free-license photography as scenery. The full, linked credits are listed below on this page.\n\nSpace artwork: the nebula scenes are ESA/Hubble images used under the Creative Commons Attribution 4.0 International license (CC BY 4.0), resized and cropped for IFund surfaces. Some wide banners are AI-recreated adaptations of the credited image and are labeled as such where they appear. Each artwork surface also shows its credit with the image. No endorsement by NASA, ESA, or STScI is implied.\n\nNature backdrops: the sector scenery photographs are free-license images, resized for IFund. They are scenery only and are never presented as a campaign's own photo. A campaign's uploaded cover always takes precedence. The lunar eclipse is original CSS artwork drawn for IFund, not a photograph.\n\nRelated: /help/copyright-and-intellectual-property and /help/legal-and-fees."
  }
]);
export const helpArticleBySlug = (slug) => helpArticles.find((article) => article.slug === slug) || null;

// Bundled/published answers end with a plain-text "Related: /help/<slug> and
// /help/<slug>." line. Split it off so the article page can render titled
// links instead of raw paths (Dec 14 audit defect, still live on main).
export function splitHelpAnswer(answer) {
  const text = String(answer || "");
  const match = text.match(/\n\nRelated:\s*([^\n]+)\s*$/);
  if (!match) return { body: text, relatedSlugs: [] };
  const relatedSlugs = [...match[1].matchAll(/\/help\/([a-z0-9-]+)/g)].map((m) => m[1]);
  if (!relatedSlugs.length) return { body: text, relatedSlugs: [] };
  return { body: text.slice(0, match.index).trimEnd(), relatedSlugs };
}

// Multi-word search: every word in the query must appear somewhere in the
// article's question, description, keywords, category, or answer, so
// "withdraw fee" and "fee withdraw" find the same guide.
export function searchHelpArticles(articles, query = "", category = "", publishedAnswers = {}) {
  const words = String(query || "").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return articles.filter((article) => {
    if (category && article.category !== category) return false;
    if (!words.length) return true;
    const text = [article.question, article.description, article.keywords || "", article.category,
      publishedAnswers[article.slug] || article.answer].join(" ").toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

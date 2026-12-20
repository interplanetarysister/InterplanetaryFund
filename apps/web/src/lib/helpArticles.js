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
    keywords: "navigation menu sidebar mobile pages where find browse home dashboard",
    answer: "1. On a phone, open the menu at the top of the page.\n2. Choose Discover to view campaigns, Social Feed for posts, or Help Center for assistance.\n3. On a larger screen, use the navigation on the left.\n4. You can switch between light and dark themes in the navigation.\n\nPrivate actions ask you to sign in. IFund confirms whether a save, connection, or payment completed before it reports success — a preview or a button press alone is not proof.\n\nRelated: /help/discover-campaigns and /help/download-and-install."
  },
  {
    slug: "download-and-install",
    category: "Getting Started",
    question: "How do I install IFund on my phone or computer?",
    description: "Install the web app from your browser — no app store account needed.",
    keywords: "download install app pwa android iphone ipad home screen apk",
    answer: "Open /download and choose Install IFund. IFund installs as a web app through your browser, so there is no app-store account and no separate download file.\n\nAndroid: in Chrome, open the browser menu and choose Install app or Add to Home screen.\niPhone or iPad: in Safari, tap Share, then Add to Home Screen. Safari never offers a one-tap install button, so the page shows these steps instead.\nComputer: in Chrome or Edge, use the install icon in the address bar when it appears.\n\nIf no install prompt appears, the Download page shows the manual steps for your device. Installing does not change your account, campaigns, or payments; you sign in with the same account. IFund needs an internet connection for live features — the installed app shows an offline page when there is no connection."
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
    slug: "campaign-templates-and-workspace",
    category: "Campaigns",
    question: "How do templates and the campaign workspace work?",
    description: "Start from a layout, then manage your campaign in one place.",
    keywords: "templates layouts design workspace edit tabs story media updates goals missions",
    answer: "Templates: open Templates, pick a category, and preview suggested layouts on desktop and mobile. Choosing “Start with this template” opens the campaign editor with that category and look preselected — it never overwrites an existing draft and never publishes anything. Template questions are all optional, and templates never create donations or testimonials.\n\nWorkspace: open your campaign's workspace to manage it. The tabs are Story, Media, Updates, Goals, Finance Tasks, Spending, Tasks, Growth, and Missions.\n\n- Story, Media, and Goals are where you edit your text, cover image, and goal. For a live campaign, changes apply when you choose Save changes.\n- Updates are shared through the Social Feed — the workspace keeps no separate updates list or history.\n- Finance Tasks shows your verified donation totals and links to Finances. Spending is not tracked yet, so it honestly shows that nothing has been recorded.\n- Tasks and Missions show real linked private missions only. Growth links to strategy and analytics tools.\n\nUse Publish or Pause in the workspace footer, and View public page to see what visitors see."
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
    answer: "Live PayPal campaign donations are enabled on published, active campaigns. The Donate button follows the production payment-service health gate: if checkout is temporarily unavailable, the button says so and no payment starts. Donations are not available inside the native mobile app yet — use the website.\n\nYou can donate as a guest without an IFund account, or sign in so the gift appears in your giving history. Only provider-confirmed, reconciled gifts are recorded in campaign totals and receipts. Platform-support payments remain separate and do not fund individual campaigns.\n\nSee /help/donating-fees-and-receipts for amounts, the optional fee cover, and receipts. No payment starts from this help article."
  },
  {
    slug: "donating-fees-and-receipts",
    category: "Donations",
    question: "What fees and options will I see when I donate?",
    description: "Amounts, optional fee cover, optional IFund support, and receipts.",
    keywords: "donate fees cover paypal fees handling platform support 10 percent receipt total refund chargeback",
    answer: "You choose the gift amount: from $1 to $1,000,000 USD. Quick amounts are $5, $10, $25, and $50, or enter your own. Payment is through PayPal — PayPal account, eligible card, or Google Pay where shown. Card details go to PayPal, never to IFund.\n\nTwo optional add-ons may appear, and the summary always shows your exact total before you approve:\n\n1. Cover PayPal fees & handling (optional, checked by default). This adds an estimated amount so the campaign receives your full gift. You can uncheck it or enter a smaller amount down to $0. If you do not cover it, the fee comes out of your gift instead. The estimate can differ slightly from PayPal's actual fee; IFund absorbs any excess.\n\n2. Optional support for Interplanetary Fund (unchecked by default). This adds 10% of your gift to support IFund itself. It is entirely optional, separate from the campaign donation, and never credited to the campaign.\n\nExample: a $25 gift with full fee cover and no IFund support totals about $26.01. The checkout summary is the exact amount you approve.\n\nReceipts: after a verified payment you see a confirmation. Signed-in donors find receipts under Finances → My giving. A receipt shows the gift amount only, so it will not match your total charge if you added fee cover or IFund support. Guest donations are not added to an account history.\n\nIf confirmation seems delayed, check your receipt or PayPal activity before donating again, so you do not give twice by accident.\n\nRefunds: there is no self-serve refund button. If something went wrong, contact support with your PayPal receipt details. A change of mind does not always create a refund entitlement; your legal rights are not waived. Verified refunds and chargebacks reduce campaign totals.\n\nCrypto donations are not accepted yet."
  },
  {
    slug: "payment-holding-and-withdrawals",
    category: "Money & Withdrawals",
    question: "When can I withdraw campaign funds?",
    description: "Held funds, the withdrawal fee (7% Free, 3% Premium, 1% Unlimited), the $10 minimum, and payout review.",
    keywords: "withdraw withdrawal payout held 7 percent fee minimum 10 dollars reserve review timing when",
    answer: "Withdrawals are not yet enabled: verified donations are held for their designated campaigns and are not available for payout until withdrawals are enabled. This article cannot start a withdrawal, and no payout date is guaranteed.\n\nHow it will work, and what you can prepare now:\n\n- The Withdrawals page checks your eligibility: a confirmed email account, two-factor authentication with an authenticator app, and a verified payout destination email that can receive PayPal payouts.\n- Only provider-cleared, reconciled funds count as available. A completed donation is not automatically cleared for payout, and refunds or reversals reduce the available amount.\n- The minimum withdrawal request is $10. IFund's platform fee is 7% of the amount withdrawn on Free, 3% on Premium (trial included), and 1% on Unlimited, resolved when you request the withdrawal and recorded on it. It is deducted once at withdrawal — never added to a donor's checkout total. Example: withdrawing $100 means a $7.00 fee and $93.00 net on Free, or a $3.00 fee and $97.00 net on Premium.\n- When requests are open, “Reserve for payout review” reserves funds for review — it does not send money. A request shows as under review until payout execution is enabled and PayPal confirms success. You can cancel a hold while it is under review.\n\nAvailability depends on provider clearing and checks, so IFund does not promise a specific number of days. Your status is always shown on the Withdrawals page.\n\nRelated: /help/finances-and-ledger."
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
    answer: "Open Connections and choose a platform. There are three kinds of connection, and they are not the same:\n\n- Secure sign-in: you sign in on the platform itself and approve specific permissions. Only this can ever allow IFund to act on that account, and only within the permissions you approved. If a tile says secure sign-in is not set up yet, that platform cannot be connected this way today.\n- Saved link: you save a public page address privately. This does not sign you in, read earnings, or enable posting.\n- Guide: a shortcut that opens the app. It shares no access at all.\n\nA visible icon or an unfinished authorization does not mean IFund can publish to that account. Check for an explicit verified result.\n\nPublishing: direct posting from IFund is being rolled out for Facebook Pages first and is only available when the page shows it as live and your Page is connected with approved permissions. Posting to other platforms, and automatic posting, are not generally available — use the share tools to post in your own account instead. You can set a sharing preference per platform, such as preparing drafts for your review or never suggesting that platform.\n\nDisconnecting stops future access; posts already published on that platform remain there.\n\nRelated: /help/share-and-embed-a-campaign and /help/ai-platform-permissions."
  },
  {
    slug: "ai-platform-permissions",
    category: "AI Assistance",
    question: "What can IFund AI do with my connected accounts?",
    description: "Your AI team, permission controls, and actions that always need your go-ahead.",
    keywords: "ai agents permissions consent connected accounts publish send approval safety",
    answer: "You chat with NEXUS, your single IFund agent. Behind NEXUS is a specialist team — writing, strategy, finance checks, communications, outreach, growth and connections — so one conversation can finish many kinds of work: NEXUS routes each task to the right specialist, they do it, and NEXUS verifies it and returns the result with a receipt. Nothing is published, paid, or sent outside IFund by a chat alone.\n\nOne permission covers the whole team: the “AI Assistance — Let IFund AI help me” switch in Permissions grants NEXUS and every specialist together — you never grant access agent by agent. You must save the setting for it to take effect. Inside the team, each specialist still only gets the tools its job needs. Turning it off does not delete saved content or disconnect accounts.\n\nWith AI assistance on, NEXUS can carry out bounded actions on your own account when you clearly ask, such as drafting and saving your story, creating a campaign draft, publishing or pausing your campaign, posting to the IFund Social Feed, or updating your profile — with the specialist who did the work named in the receipt. If you only ask for advice, you get advice — no change is made.\n\nThese always need your separate, explicit go-ahead in that workflow: publishing or sending anything outside IFund, money movements, withdrawals and refunds, billing changes, password or email changes, and account deletion. An AI switch never authorizes payments or bypasses a provider's approval.\n\nRelated: /help/ai-team-and-allowances and /help/connect-another-platform."
  },
  {
    slug: "ai-team-and-allowances",
    category: "AI Assistance",
    question: "Who is on my AI team, and what are the AI allowances?",
    description: "Meet the agents, plus creation and question limits for Free, trial, Premium, and Unlimited.",
    keywords: "ai team agents nexus reach story polaris orbit echo pulse forge link discover allowance credits limit creations questions",
    answer: "You chat with one agent: NEXUS, your Chief of Staff. Behind NEXUS works your specialist team — STORY (campaign writing), POLARIS (strategy), ORBIT (finance), ECHO (communications), PULSE (outreach), FORGE (growth), LINK (managed connections), DISCOVER (connection discovery) and REACH (outreach, connections and growth). You never have to pick who to ask: NEXUS routes each task to the right specialist, they do the work, and NEXUS verifies it and brings back the finished result with a receipt. That team behind one chat is how NEXUS handles so many kinds of tasks in a single conversation. Specialist workspaces on the Agents page are optional shortcuts, never a required step. One AI permission covers NEXUS and the whole team. If a specialist is unavailable, IFund says so honestly rather than pretending it replied.\n\nTwo separate allowances apply:\n\nAI creations — writing, artwork, image improvement, video, and narration share one pool.\n- Free and trial accounts: 15 creations per rolling 7 days. Video and marketing-visual generation need Premium (trial included).\n- Paid Premium: 50 creations per month, renewed with each verified monthly payment. Unused creations do not roll over.\n- Unlimited: unlimited creations with a disclosed fair-use ceiling of 200 creations per day.\n- Referral reward: each qualifying referral earns 24 hours of unlimited AI creations and agent questions, stacking with no cap.\n\nAgent questions — chat questions to your team.\n- Free and trial accounts: 20 questions per day, resetting at midnight UTC.\n- Paid Premium and Unlimited: unlimited questions while the subscription is active.\n\nA failed generation does not use up your allowance. Manual campaign tools remain free on every plan.\n\nRelated: /help/subscriptions and /help/media-studio."
  },
  {
    slug: "media-studio",
    category: "AI Assistance",
    question: "What can I make in Media Studio?",
    description: "Images, video, audio, your private library, and publishing.",
    keywords: "media studio image video audio generator editor library publish artwork narration music",
    answer: "Open Media Studio after signing in. It has five tabs: Generator, Editor, Audio, Library, and Publish.\n\nGenerator: create AI artwork for your cause, or improve an image you already have (JPG, PNG, WebP, or AVIF up to 5 MB; you confirm you have the rights). Generated images save to your private library automatically. Nothing is published or attached to a campaign until you choose to. Video generation may be available for short clips; if it is turned off or a free pilot is full, the page says so and never switches you to a paid option automatically.\n\nEditor: frame an image or video for social sizes (square, portrait, story, wide), adjust brightness, contrast, color, and warmth, and download a frame still or a graded video. It is a preview tool — your original file is not changed. There is no trim timeline or captions tool.\n\nAudio: mix voice, music, and effects tracks, soften music under voice, save presets, and download the mix as a WAV file. You can also add a soundtrack or generated narration to a saved video.\n\nLibrary: your private media library holds up to 50 files or 256 MB. Open it any time at /media-studio?tab=library, from the “Open your media library” link in the Generator, or from My Profile. Generated images and finished videos auto-save there with a small icon for each file type. Images up to 5 MB, video up to 40 MB, audio up to 16 MB.\n\nPublish: copy your post text and link, or open the Social Feed composer to attach your media. Media Studio does not post directly to external platforms.\n\nAI creations in Media Studio count toward your AI allowance — see /help/ai-team-and-allowances."
  },
  {
    slug: "self-hosted-video",
    category: "AI Assistance",
    question: "How do I generate video on my own server?",
    description: "Connect your own computer with ComfyUI or the IFund Connector and render detailed video models for free.",
    keywords: "self-hosted own server comfyui connector gpu wan video generate local computer android phone",
    answer: "In Media Studio, open Video and choose “My own server (self-hosted)” — detailed video models on your own computer, free, using your GPU. The finished video lands in your private media library labeled “Generated on your server”, ready to edit and publish like any other media. It counts as one AI creation from your allowance.\n\nEasiest setup — IFund Connector (works at home, no port forwarding):\n1. On a computer with an NVIDIA GPU, install ComfyUI and start it. Download the three Wan2.2-TI2V-5B model files listed in the setup guide into ComfyUI's model folders. The model fits 8 GB of GPU memory with ComfyUI offloading; 12 GB is the realistic target, and it has no sound of its own — add narration or music in the editor afterward.\n2. In Media Studio → Video → My own server, choose IFund Connector and save. Copy the connector token shown once.\n3. Run the free Connector script on the same computer as ComfyUI with that token, then tap Test connection in Media Studio. It tells you honestly whether your Connector checked in.\n4. Generate. The job shows waiting for your server, then rendering with elapsed time (progress only if your server reports it), then saved to your library.\n\nOther options: ComfyUI at a public https address you control, or your own Custom API. IFund cannot call private or local addresses directly — that is a security rule — so a computer at home uses the Connector.\n\nPhones, honestly: generating, editing, and publishing from your Android phone works with your computer doing the rendering. Rendering on the phone itself needs roughly 12 GB of RAM for a light model and is slow with real battery and heat limits, so IFund only offers an on-device model after a hardware check passes. An average phone pairs to your computer or uses the concierge in the same editor.\n\nIf your server is offline or a render fails, the job shows the real error and you can retry — IFund never substitutes a different video. Your API key is stored encrypted and never shown again after you save it.\n\nRelated: /help/media-studio and /help/ai-team-and-allowances."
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
    answer: "The Premium monthly plan starts with a free trial of the length shown at checkout (currently 14 days). Your payment method is saved when you approve at PayPal and charged $4.99/month when the trial ends — cancel before then and you pay nothing. There is no setup fee. During the trial, AI creations stay at the free level of 15 per rolling 7 days and agent questions at 20 per day, and the withdrawal fee is already the Premium 3%.\n\nPrices:\n- $4.99/month after the trial, recurring until you cancel.\n- $49.99/year — saves $9.89, about two months free.\n- $4.99 one time for one month, with no renewal. Buy another month manually whenever you like.\n\nThe Plans page always shows which options are currently open for enrollment — if an option says verification is pending or not accepting enrollment, it cannot be purchased yet, and IFund will not charge you for it. New subscriptions are purchased on the website, not in the mobile apps; you can still view status and cancel there.\n\nPaid Premium includes 50 AI creations per month, unlimited agent questions, agent auto-posting to approved connected platforms, eligibility for IFund editorial featuring on Discover, and a 3% withdrawal fee instead of the Free 7%. Editorial featuring never guarantees donations.\n\nUnlimited is $9.99/month or $99.99/year: everything in Premium, unlimited AI creations with a disclosed fair-use ceiling of 200 creations per day, an @interplanetaryfund.com inbox included (no $1 add-on), editorial priority on Discover, and a 1% withdrawal fee. Unlimited can be purchased through PayPal from the Plans page or Subscriptions whenever it is shown as verified and available there; if it is ever shown as not accepting enrollment, it cannot be purchased until that changes. See /help/ai-team-and-allowances.\n\nCancelling: cancel anytime in Subscriptions. Premium continues through the period you already paid for, then your account returns to Free with campaigns and data intact. There is no pause option.\n\nIf a payment fails, Premium ends immediately — there is no grace period. Your campaigns, stories, media, donor lists and balances stay on Free. Update your payment method in PayPal and subscribe again when you are ready, with no new setup fee.\n\nAn optional campaign email address is $1/month extra for verified paid Premium members, approved separately, and is included with Unlimited. A reserved address is not a working mailbox until IFund verifies payment (where required) and mail routing for it. Members with an active mailbox can read mail and compose replies in Mail; a composed message shown as queued has not been sent until outbound sending is verified.\n\nReferrals: each new member who uses your code and publishes a first campaign earns you 24 hours of unlimited AI use. Rewards stack with no cap.\n\nNo subscription purchase starts from this help article. See plans at /plans."
  },
  {
    slug: "community",
    category: "Community",
    question: "Where are community discussions?",
    description: "Social Feed posts, community groups, and where discussions happen.",
    keywords: "community discussions groups posts social feed public",
    answer: "Open Social Feed to read and join public posts, or Community to browse community groups and recent updates. Anyone can read public posts; posting needs a signed-in account with a verified email.\n\nMessaging is where you chat with NEXUS, with your specialist team working behind it — it is not private messaging between members. Mail shows your IFund mail and notifications to read and organize.\n\nSee /help/social-feed, /help/community-groups, and /help/messaging-mail-and-notifications."
  },
  {
    slug: "social-feed",
    category: "Community",
    question: "How does the Social Feed work?",
    description: "For You and Following, posting, likes, replies, friends, and reporting.",
    keywords: "social feed posts for you following likes replies comments friends share hashtag planets feature",
    answer: "The Social Feed has four tabs: Posts, Shorts, Stories, and News. Anyone can read; posting, liking, and replying need a signed-in account with a verified email.\n\nFor You shows posts ranked by engagement, especially planet upvotes and featured posts. Following shows posts from your friends and yourself in time order. Use hashtags to filter topics.\n\nPosting: write up to 2,000 characters, attach your own image or video or a YouTube or Vimeo link, save a draft, or publish to IFund. Publishing to IFund never posts to your other social accounts automatically — share tools prepare a post for you to review and confirm in that app.\n\nOn each post you can Like for free, upvote with planets for a stronger boost, reply in the public discussion, and share the post. You can feature your own post with planets — see /help/planets.\n\nFriends: visit a member's profile to send a friend request. There is no follow-a-person button; following applies to campaigns, which you can follow from the campaign page and manage under Followed campaigns.\n\nPosts cannot be edited or deleted after publishing, and there is no block or mute tool. If a post breaks the rules, use Report — see /help/safety-and-reporting."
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
    answer: "Orbit Shorts is a feed of short videos from published campaigns and public community posts. Open Shorts from Discover or the Social Feed's Shorts tab. Anyone can watch.\n\nTap a clip to load and play it — videos never autoplay. Move between clips with Previous and Next, swipe, or arrow keys. Each clip links to its full campaign story or community post, and you can upvote it with planets.\n\nThere is no upload button inside Shorts. A video appears there when it is linked in a published campaign or attached to a public Social Feed post. If no videos qualify yet, Shorts honestly shows “No Orbit Shorts yet.”\n\nRelated: /help/social-feed and /help/planets."
  },
  {
    slug: "stories-news-and-blogs",
    category: "Community",
    question: "What are Stories, News, and blogs on IFund?",
    description: "Community blogs, the IFund Reporter, and official publications.",
    keywords: "stories news blogs reporter newscaster articles publications write publish",
    answer: "The Social Feed's Stories tab collects community blogs and Interplanetary Fund Reporter stories. The News tab — the IFund Newscaster — shows official Reporter items and official publications only, with the date of the latest update shown honestly; older items are never presented as breaking news.\n\nAnyone can read stories and publications. Articles do not have comment threads; choose “Discuss this story on Social Feed” to start a public discussion linked to the article. Some publications offer a PDF to open.\n\nWriting a blog needs a blog subscription entitlement; if your account is eligible, My Blog lets you create your blog, save drafts, and publish stories with a headline, summary, and story text. Official Reporter publishing is limited to verified IFund staff. There is no delete or unpublish button for stories, so review before publishing.\n\nRelated: /help/social-feed."
  },
  {
    slug: "messaging-mail-and-notifications",
    category: "Community",
    question: "What is the difference between Messaging, Mail, and Notifications?",
    description: "AI team chat, your IFund mail, alerts, and reminders.",
    keywords: "messaging mail inbox notifications alerts reminders messages dm push email",
    answer: "Messaging is your single chat with NEXUS. Ask a question or request finished work — “draft my story and save it”, “check my budget”, “prepare a thank-you email” — and the specialist team behind NEXUS does it and returns the result with a receipt. You never choose an agent. Nothing is published, paid, or sent outside IFund without your go-ahead. Messaging is not private messaging between members — IFund does not offer member-to-member direct messages.\n\nMail is your IFund inbox: connected-platform inbox items and account notifications in one place. You can search, filter, and mark items done. Mail lets you read and organize your inbox, and compose or reply where your mailbox permissions allow. Outbound sending stays off until the email provider is verified — queued mail is shown honestly as not sent until then. External links in imported items are not opened from Mail.\n\nNotifications shows account alerts. Open a notice or mark it read. You can also schedule inbox reminders for yourself, from 1 minute to 30 days ahead; they arrive in Notifications. Push notifications and email delivery of alerts are not enabled by opening this page.\n\nRelated: /help/ai-team-and-allowances."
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
    answer: "Planets are points. They have no cash value, nobody can cash them out, and creators receive planets and rank, not money.\n\nBuying planets: planets cost $1 each. Your purchase helps fund the maintenance and improvement of Interplanetary Fund, and you receive the planets as a thank-you gift. It is a purchase, not a tax-deductible donation. Buying is open on the web through IFund checkout (PayPal or card), in packs of 5, 10, 25 or 50 planets at $1 each, one time with no automatic renewal. In the app, planet purchases use the app store's billing. If checkout shows an error and no payment was taken, check your purchase status in the dialog before paying again, so you are never charged twice.\n\nYour wallet: your balance is the planets you can spend. If you try to give more planets than you hold, IFund offers a top-up for the difference.\n\nUpvoting: use planets to upvote posts, stories, discussion threads and campaigns. The planet count shows on the item. Planet upvotes lift it in the feed, and the creator's lifetime planet total grows. Likes are still free; a planet upvote is a stronger boost. You may upvote your own content.\n\nLifetime planets and leaderboard: lifetime planets only go up, even when you spend planets. Leaderboards rank creators by planets received and gifters by planets given, over lifetime, monthly and weekly periods.\n\nThe feed: every post gets baseline placement when published. Posts with high engagement, especially planet upvotes, can show again and climb. Older posts fade unless engagement keeps them climbing. See /help/social-feed.\n\nFeaturing: spend at least 10 planets to feature your own post or campaign for 24 hours per 10 planets. Featured items are labeled Featured and capped in the feed so it stays mostly community content.\n\nBetting planets is not available. If it is ever added, it will be announced here first.\n\nRefunds and problems: planet purchases follow the billing provider's refund rules for digital goods. Spent planets cannot be returned. Never send passwords or card details in a help request."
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
    answer: "Read the current Terms of Service at /terms and Privacy Policy at /privacy. Only the published, current legal documents control your rights; a help summary cannot replace their text. Contact the platform for questions about particular content licenses or permissions."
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

// Public policy pages (2026-12-14). Plain-language copy grounded in the
// published Terms (lib/legalPolicy.js), the Help Center articles
// (lib/helpArticles.js), and owner-confirmed facts: Interplanetary Fund is
// operated by Michelle Rogers as a sole proprietorship in Everett,
// Washington; its AI agents (including Hera and the specialist team) are
// disclosed AI under human supervision; planets are points, never cash.
// These pages explain how IFund works. They do not replace the Terms of
// Service or Privacy Policy, and they claim no certification, license, or
// tax status IFund does not have.

export const POLICY_OPERATOR_LINE =
  "Interplanetary Fund is operated by Michelle Rogers as a sole proprietorship in Everett, Washington. It is not a nonprofit organization.";

export const POLICY_TAX_LINE =
  "Giving through Interplanetary Fund is not automatically tax-deductible. Whether a gift is deductible depends on who receives it and on the law that applies to you. Check with the recipient or a tax professional before assuming a deduction.";

export const POLICY_PAGES = Object.freeze([
  {
    route: "/community-guidelines",
    title: "Community Guidelines",
    description:
      "How to take part on Interplanetary Fund: be truthful, be respectful, and keep people safe.",
    intro:
      "These guidelines cover campaigns, posts, stories, comments, and community groups on Interplanetary Fund. The Terms of Service are the controlling agreement; this page explains the same rules in plain words.",
    sections: [
      {
        heading: "Be truthful",
        paragraphs: [
          "Say who you are, who the money is for, and what it will be used for. Do not misrepresent your age, identity, legal standing, charitable status, beneficiary, or permission to raise money for someone else.",
          "Campaign creators are responsible for the accuracy of the facts and promises they provide. If something changes, update your supporters.",
          "Accounts are for people aged 18 or older.",
        ],
      },
      {
        heading: "Be respectful",
        paragraphs: [
          "No harassment, impersonation, or deceptive endorsements. Do not present an AI agent, a fictional person, or someone else's work as a real person or as your own.",
          "If AI helped you write or make something, you are still responsible for checking it before you publish. Our own agents are disclosed AI — see the AI Use Disclosure.",
        ],
      },
      {
        heading: "No fraud or abuse",
        paragraphs: [
          "Do not use Interplanetary Fund for fraud, fabricated donations or sales, unlawful solicitations, infringement of someone else's rights, sanctions evasion, prohibited financial activity, or unauthorized access to another person's account.",
          "Planets are points and status only. They have no cash value, nobody can cash them out, and creators receive planets and rank — not money.",
        ],
      },
      {
        heading: "Protect people",
        paragraphs: [
          "Do not post another person's private information. Never share passwords, one-time codes, card details, or secret tokens — Interplanetary Fund will never ask for them.",
          "Be careful with anyone asking you to move donations or payments off Interplanetary Fund.",
        ],
      },
      {
        heading: "Reporting and enforcement",
        paragraphs: [
          "If a Social Feed post breaks the rules, sign in and choose Report on the post, explain why, and submit. Reported posts are temporarily hidden while an administrator reviews them, and can be restored or removed after review.",
          "Interplanetary Fund may suspend access to address fraud, legal process, security incidents, or material violations, subject to applicable law.",
          "Honest limits: there is no block or mute tool, and no appeal button. If you believe a decision was wrong, contact support through the Help Center or the Contact page.",
        ],
      },
    ],
  },
  {
    route: "/editorial-standards",
    title: "Editorial Standards",
    description:
      "How Interplanetary Fund stories, news, and featured campaigns are chosen and labeled.",
    intro:
      "This page covers content Interplanetary Fund itself publishes or highlights: Reporter stories, the News tab, official publications, and featured campaigns. Member posts and community blogs are member content, not Interplanetary Fund's editorial voice.",
    sections: [
      {
        heading: "Accuracy first",
        paragraphs: [
          "We distinguish verified facts from organizer statements. Donation totals we show as raised amounts come from provider-verified payments, not estimates. A campaign's need, story, and plans are the organizer's own statements unless we say otherwise.",
          "For disaster-relief campaigns, the area may be verified against a disaster alert while the need remains the owner's statement, not independently verified. We label that difference where it appears.",
          "Older items are never presented as breaking news. News and story pages show their dates.",
        ],
      },
      {
        heading: "Featuring, honestly",
        paragraphs: [
          "Featured items are labeled Featured. Featuring is visibility, not endorsement: it does not mean Interplanetary Fund has verified a beneficiary, a need, or an outcome, and it does not guarantee donations.",
          "Some featuring is earned with planets. Planets are points with no cash value — featuring with planets is a points boost, not a cash payment to the creator.",
          "Naming a nonprofit or organization in a story does not imply partnership or endorsement by that organization.",
        ],
      },
      {
        heading: "AI in editorial work",
        paragraphs: [
          "Disclosed AI agents may help draft, summarize, or organize editorial content under human supervision. AI output can contain mistakes, so factual claims are checked before publishing, and errors are fixed through our Corrections process.",
          "See the AI Use Disclosure for who our agents are and what they may do.",
        ],
      },
      {
        heading: "Money claims",
        paragraphs: [
          POLICY_TAX_LINE,
          "We do not promise fundraising success. Donations are voluntary and may not reach campaign goals.",
        ],
      },
    ],
  },
  {
    route: "/corrections",
    title: "Corrections",
    description:
      "How to ask Interplanetary Fund to fix an error, and what happens next.",
    intro:
      "If we published something wrong — in a story, a news item, a featured campaign description, or with AI help — tell us and we will review it.",
    sections: [
      {
        heading: "How to request a correction",
        paragraphs: [
          "Email support@interplanetaryfund.com, use the Contact page, or, if you are signed in, open a support ticket from the Help Center's Support tickets tab.",
          "Include the link to the page, what is wrong, what the correct information is, and where that information comes from. Never include passwords, one-time codes, card details, or secret tokens.",
        ],
      },
      {
        heading: "What happens next",
        paragraphs: [
          "We review the request against the source material. Material errors in content Interplanetary Fund published are corrected on the page, with a note where the change matters to readers.",
          "Campaign and post content belongs to its creator. Posts cannot be edited after publishing, so a correction there may mean a follow-up post, an update from the creator, or removal after review if the content breaks the rules.",
          "We do not promise a specific response time. If a correction affects money records, verified accounting errors are corrected against provider records under the Terms of Service.",
        ],
      },
      {
        heading: "AI errors",
        paragraphs: [
          "AI agents can make mistakes. If an agent gave you wrong information about a campaign, a fee, or your account, report it the same way so a human can check and fix it.",
        ],
      },
    ],
  },
  {
    route: "/ai-use-disclosure",
    title: "AI Use Disclosure",
    description:
      "Interplanetary Fund's AI agents are disclosed AI under human supervision. Here is what they do and what they cannot do.",
    intro:
      "Interplanetary Fund uses AI agents. They are software, not people, and they are presented as agents — never as human employees or as undisclosed personas.",
    sections: [
      {
        heading: "Who the agents are",
        paragraphs: [
          "Hera is a disclosed AI executive marketing agent in training, working under human supervision. She is not a human spokesperson.",
          "Your specialist team — ZENITH, BEACON, SAGA, MERIDIAN, PERIGEE, RESONANCE, AURORA, CRUCIBLE, TETHER, and ASTROLABE — helps with writing, strategy, outreach, finance questions, and connections. If a helper is unavailable, Interplanetary Fund says so rather than pretending it replied.",
        ],
      },
      {
        heading: "Human supervision and your control",
        paragraphs: [
          "Agents work under the supervision of Michelle Rogers, founder of Interplanetary Fund. For your own account, you stay in control: the AI Assistance switch in Permissions turns agent help on or off, and you decide what agents may do.",
          "With AI assistance on, an agent can carry out bounded actions on your own account when you clearly ask, such as creating a campaign draft or posting to the Interplanetary Fund Social Feed. If you only ask for advice, you get advice — no change is made.",
          "These always need your separate, explicit go-ahead: publishing or sending anything outside Interplanetary Fund, money movements, withdrawals and refunds, billing changes, password or email changes, and account deletion. An AI switch never authorizes payments.",
        ],
      },
      {
        heading: "Limits",
        paragraphs: [
          "AI output can contain mistakes, unsupported claims, or omissions. Review output before relying on it or publishing it.",
          "AI output is not professional legal, tax, investment, financial, or medical advice.",
          "If an agent gets something wrong, tell us through the Corrections process so a human can fix it.",
        ],
      },
    ],
  },
]);

export const policyPageByRoute = (route) =>
  POLICY_PAGES.find((page) => page.route === route) || null;

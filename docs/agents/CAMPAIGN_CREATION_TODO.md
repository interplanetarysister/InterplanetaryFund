# Campaign creation to-do tool

Version 2026-12-18-v1. The owner-scoped member agent executor invokes
`campaignTodo()` for every detected create-campaign action, independent of
the specialist selected. This is server-controlled, not a model claim.
A receipt cannot be returned while any checklist step is pending.

- Verify campaign AI consent and the current member agreement.
- Extract supplied purpose; do not invent a beneficiary or fundraising goal.
- Choose an allowed category; prepare five title choices, two descriptions,
  and a story of at least 1,000 characters / two paragraphs (fallback available).
- Prepare an illustrative cover brief; actual media generation is deferred,
  not called or billed by this tool.
- Save the chosen fields as a private draft; verify owner, ID, status and
  every returned field. A missing amount stays zero and is requested only
  after saving everything possible. If purpose is absent, dependent steps are
  blocked; ask only for the missing purpose. Consent is never inferred.
- Return an action receipt containing checklist and choices. If enabled,
  record that receipt privately using the existing owner-scoped team context.
  No new database, external posting, or public publication is performed.
- A distinct publish instruction remains subject to existing authorization.

The checklist is not a claim that media, donor payments, fundraising outcome,
or external connections are ready. Source tests use synthetic campaign records;
a signed-in production acceptance test remains required.

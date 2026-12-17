// Production ifund-story-agent entry. The implementation is shared with
// the Pages API router (worker/agents/story.js). Deploy with the sibling
// wrangler.jsonc (production name + enabled flags) and keep_bindings so
// existing plain/secret bindings survive. Never deploy
// worker/agents/wrangler.story.jsonc to production: it is the disabled
// preview config.
export { default } from "../../worker/agents/story.js";

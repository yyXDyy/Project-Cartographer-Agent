import { assert, prepareV49Run, sectionText } from "./v49-test-utils.mjs";

const { packet, summary, manifest } = prepareV49Run("optional-continuation-v49");
const continuation = packet.optional_continuation;
assert(continuation, "optional_continuation missing");
assert(continuation.does_not_block_current_handoff === true, "continuation must not block current handoff");
const block = sectionText(summary, "## Optional Continuation", "## Key Handoff Artifacts");
assert(block.includes("optional_continuation="), "summary must disclose optional continuation");
assert(block.includes("does_not_block_current_handoff=true"), "summary must disclose non-blocking continuation");
assert(block.includes("next_batch_paths="), "summary must disclose next batch paths");
assert(block.includes("why_next="), "summary must disclose why_next");
assert(!/blocks current handoff|阻断当前 handoff|需要批准后才能使用地图/i.test(block), "optional continuation must not sound blocking");
assert(manifest.allowed_claims.some((claim) => claim.claim_id === "optional_continuation"), "manifest must allow optional continuation claim");

console.log("PASS optional-continuation-v49");

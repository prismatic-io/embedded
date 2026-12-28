import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoFlow } from "../scripts/demo-flow.mjs";

const scenario = (payload) => {
  let now = Date.parse("2026-02-01T12:00:00Z");
  const flow = createDemoFlow({ now: () => now });
  const id = flow.start(payload);
  const running = flow.snapshot(id);
  now += 20000;
  return { flow, id, running, finished: flow.snapshot(id) };
};

test("payload selects record logs, warning and enrichment sections", () => {
  const payload = { records: 4, verbose: true, warn: true };
  const { flow, id, running, finished } = scenario(payload);
  assert.equal(running.status, "PENDING");
  assert.equal(running.executionSections.nodes[0].endedAt, null);
  assert.equal(finished.status, "SUCCESS");
  assert.deepEqual(finished.executionSections.nodes.map((section) => section.label), [
    "Validate payload", "Fetch records", "Enrich records", "Build summary",
  ]);
  assert.equal(finished.logs.nodes.filter((log) => log.severity === "DEBUG").length, 4);
  assert(finished.logs.nodes.some((log) => log.severity === "WARN"));
  assert.deepEqual(flow.payload(id).body, payload);
});

test("skipped enrichment and zero records change both sections and log levels", () => {
  const { finished } = scenario({ records: 0, skipEnrichment: true });
  assert.equal(finished.status, "SUCCESS");
  assert(!finished.executionSections.nodes.some((section) => section.label === "Enrich records"));
  assert(finished.logs.nodes.some((log) => log.message.includes("Enrichment skipped")));
  assert(finished.logs.nodes.some((log) => log.severity === "WARN" && log.message === "Fetched 0 records."));
  assert(!finished.logs.nodes.some((log) => log.severity === "DEBUG"));
});

for (const [failAt, labels] of [
  ["validate", ["Validate payload"]],
  ["fetch", ["Validate payload", "Fetch records"]],
  ["enrich", ["Validate payload", "Fetch records", "Enrich records"]],
]) test(`${failAt} failure ends the execution and stops subsequent sections`, () => {
  const { finished } = scenario({ records: 2, failAt });
  assert.equal(finished.status, "ERROR");
  assert(finished.endedAt && finished.error);
  assert.deepEqual(finished.executionSections.nodes.map((section) => section.label), labels);
  assert(finished.executionSections.nodes.at(-1).error);
  assert(finished.logs.nodes.some((log) => log.severity === "ERROR"));
});

test("invalid business input fails in the validation section, not in the transport", () => {
  for (const payload of [{ records: -1 }, { records: 21 }, { verbose: "yes" }, { delayMs: 1 }, { failAt: "unknown" }]) {
    const { finished } = scenario(payload);
    assert.equal(finished.status, "ERROR");
    assert.equal(finished.executionSections.nodes.length, 1);
    assert(finished.error);
  }
});

test("runs retain distinct payloads and stable section correlation IDs", () => {
  let now = 100000;
  const flow = createDemoFlow({ now: () => now });
  const first = flow.start({ records: 1 });
  const second = flow.start({ records: 2 });
  assert.notEqual(first, second);
  const sectionId = flow.snapshot(first).executionSections.nodes[0].sectionId;
  now += 20000;
  assert.equal(flow.snapshot(first).executionSections.nodes[0].sectionId, sectionId);
  assert.deepEqual(flow.payload(first).body, { records: 1 });
  assert.deepEqual(flow.payload(second).body, { records: 2 });
  assert.equal(flow.list()[0].id, second);
  assert.deepEqual(flow.payload("missing"), { found: false });
});

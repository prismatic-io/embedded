import { randomUUID } from "node:crypto";

/** Synthetic flow behavior belongs only to this fixture, never the SDK or helper. */
export const createDemoFlow = ({ now = Date.now } = {}) => {
  const runs = new Map();
  let sequence = 0;
  const create = (payload, id, startedAt) => {
    const options = payload ?? {};
    const records = options.records ?? 3;
    const delayMs = options.delayMs ?? 1500;
    const validation = !Number.isInteger(records) || records < 0 || records > 20
      ? "records must be an integer from 0 to 20."
      : !Number.isInteger(delayMs) || delayMs < 50 || delayMs > 3000
        ? "delayMs must be an integer from 50 to 3000."
        : ["verbose", "warn", "skipEnrichment"].some((key) =>
          options[key] !== undefined && typeof options[key] !== "boolean")
          ? "verbose, warn and skipEnrichment must be booleans."
          : !["none", "validate", "fetch", "enrich"].includes(options.failAt ?? "none")
            ? "failAt must be none, validate, fetch or enrich." : null;
    const phases = [
      { key: "validate", label: "Validate payload" },
      { key: "fetch", label: "Fetch records" },
      ...(!options.skipEnrichment ? [{ key: "enrich", label: "Enrich records" }] : []),
      { key: "summary", label: "Build summary" },
    ].map((phase) => ({ ...phase, sectionId: randomUUID() }));
    const run = {
      id, payload, startedAt, phases, validation, records,
      delayMs: validation ? 500 : delayMs,
      verbose: options.verbose === true, warn: options.warn === true,
      skipEnrichment: options.skipEnrichment === true, failAt: options.failAt,
    };
    runs.set(id, run);
    return id;
  };
  create({ records: 3 }, "execution", now() - 20000);
  const start = (payload) => create(payload, "test-" + ++sequence, now());
  const snapshot = (id) => {
    const run = runs.get(id);
    if (!run) return null;
    const completed = Math.floor(Math.max(0, now() - run.startedAt) / run.delayMs);
    const logs = [];
    const sections = [];
    let error = null;
    let endedAt = null;
    const iso = (milliseconds) => new Date(milliseconds).toISOString();
    for (const [index, phase] of run.phases.entries()) {
      if (index > completed) break;
      const started = run.startedAt + index * run.delayMs;
      const finished = index < completed;
      const failed = finished && (phase.key === "validate" && run.validation || run.failAt === phase.key);
      const failure = failed
        ? (run.validation ?? `Requested demo failure in ${phase.label.toLowerCase()}.`) : null;
      const warning = phase.key === "validate" && finished && run.warn
        ? "Optional data is missing; continuing with defaults." : null;
      const log = (severity, message, offset = 0) => logs.push({
        id: `${id}-log-${logs.length}`, timestamp: iso(started + offset),
        severity, message, stepName: "onExecution", sectionId: phase.sectionId,
        executionBatch: null, loopPath: null,
      });
      log("INFO", `${phase.label} started.`);
      if (warning) log("WARN", warning, 1);
      if (finished) {
        if (failure) log("ERROR", failure, 2);
        else if (phase.key === "fetch") {
          if (run.verbose) for (let record = 1; record <= run.records; record += 1)
            log("DEBUG", `Fetched record ${record} of ${run.records}.`, record + 2);
          log(run.records ? "INFO" : "WARN", `Fetched ${run.records} records.`, run.records + 3);
          if (run.skipEnrichment) log("WARN", "Enrichment skipped by payload flag.", run.records + 4);
        } else if (phase.key === "summary") {
          log("INFO", `Completed ${run.records} records${run.skipEnrichment ? " without enrichment" : " with enrichment"}.`, 1);
        } else log("INFO", `${phase.label} completed.`, 2);
      }
      sections.push({
        id: `${id}-section-${phase.key}`, sectionId: phase.sectionId,
        label: phase.label, executionBatch: null, startedAt: iso(started),
        endedAt: finished ? iso(started + run.delayMs) : null,
        error: failure, warning,
      });
      if (failure) {
        error = failure;
        endedAt = iso(started + run.delayMs);
        break;
      }
      if (finished && index === run.phases.length - 1) endedAt = iso(started + run.delayMs);
    }
    return {
      id, instance: { id: "system-instance" },
      flow: { id: "flow", name: "Payload-driven CNI fixture", stableId: null },
      integration: { isCodeNative: true },
      status: endedAt ? error ? "ERROR" : "SUCCESS" : "PENDING",
      startedAt: iso(run.startedAt), endedAt, error, isTestExecution: true,
      retryForExecution: null, lineage: { invokedBy: null },
      executionSections: { nodes: sections },
      logs: { nodes: logs },
    };
  };
  return {
    start, snapshot,
    payload: (id) => runs.has(id) ? { found: true, body: runs.get(id).payload } : { found: false },
    list: () => [...runs.keys()].reverse().map(snapshot),
  };
};

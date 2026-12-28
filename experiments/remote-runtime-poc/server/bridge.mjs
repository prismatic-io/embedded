const consumerOrigin = "http://127.0.0.1:4318";
const send = (message) => parent.postMessage(message, consumerOrigin);
const ready = (async () => {
  const metadata = await (await fetch("/manifest.json")).json();
  if (metadata.host !== 1 || metadata.contract !== 1 ||
      JSON.stringify(metadata.capabilities) !== '["score"]' ||
      !/^[a-f0-9]{64}$/.test(metadata.sha256) ||
      metadata.module !== `/modules/${metadata.sha256}.mjs`) throw new Error("Incompatible contract");
  return import(/* @vite-ignore */ metadata.module);
})();
window.addEventListener("message", async (event) => {
  if (event.origin !== consumerOrigin || event.source !== parent) return;
  const request = event.data;
  if (!request || request.protocol !== 1 || !Number.isSafeInteger(request.id)) return;
  if (Object.keys(request).length !== 4 || request.operation !== "score" || !request.input ||
      Object.keys(request.input).join() !== "points" ||
      !Number.isSafeInteger(request.input.points) || Math.abs(request.input.points) > 1000000) {
    send({ protocol: 1, id: request.id, error: "Invalid operation or input" });
    return;
  }
  try {
    const runtime = await ready;
    send({ protocol: 1, id: request.id, result: runtime.score(request.input) });
  } catch {
    send({ protocol: 1, id: request.id, error: "Runtime unavailable" });
  }
});
send({ protocol: 1, ready: true });

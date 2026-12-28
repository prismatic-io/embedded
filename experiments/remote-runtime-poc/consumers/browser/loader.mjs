const origin = "http://127.0.0.1:4317";
export const openSession = () => new Promise((resolve, reject) => {
  const frame = document.createElement("iframe");
  frame.src = `${origin}/`;
  frame.title = "Synthetic remote scoring runtime";
  frame.sandbox = "allow-scripts allow-same-origin";
  const pending = new Map();
  let next = 0;
  let disposed = false;
  let initialized = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(bootTimer);
    window.removeEventListener("message", receive);
    frame.remove();
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error("Disposed"));
    }
    pending.clear();
    if (!initialized) reject(new Error("Disposed before ready"));
  };
  const request = (operation, input) => new Promise((resolve, reject) => {
    if (disposed) return reject(new Error("Disposed"));
    if (JSON.stringify({ operation, input }).length > 1024) return reject(new Error("Request too large"));
    if (pending.size >= 16) return reject(new Error("Too many pending requests"));
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Request timeout"));
    }, 1500);
    pending.set(id, { resolve, reject, timer });
    frame.contentWindow.postMessage({ protocol: 1, id, operation, input }, origin);
  });
  const receive = (event) => {
    if (event.origin !== origin || event.source !== frame.contentWindow ||
        event.data?.protocol !== 1) return;
    if (event.data.ready === true && !initialized) {
      initialized = true;
      clearTimeout(bootTimer);
      resolve({ score: (input) => request("score", input), request, dispose });
    }
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    clearTimeout(entry.timer);
    event.data.error ? entry.reject(new Error(event.data.error)) : entry.resolve(event.data.result);
  };
  const bootTimer = setTimeout(() => { reject(new Error("Boot timeout")); dispose(); }, 5000);
  window.addEventListener("message", receive);
  document.body.append(frame);
});

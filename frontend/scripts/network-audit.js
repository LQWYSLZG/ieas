/* Local QA bootstrap. Load before the application only in a temporary test build.
   Records synthetic test requests in page memory, without recording headers or cookies. */
(() => {
  const channel = "forgeyi-local-network-audit-v1";
  const records = [];
  const panel = document.createElement("details");
  panel.style.cssText = "position:fixed;bottom:8px;right:48px;z-index:99999;background:#25221a;color:#fff;padding:8px;max-width:650px;max-height:65vh;overflow:auto;border:1px solid #bfa96c";
  const summary = document.createElement("summary");
  summary.textContent = "Network Audit";
  const label = document.createElement("label");
  label.textContent = "Audit Phase";
  const input = document.createElement("input");
  input.type = "text";
  label.append(input);
  const button = document.createElement("button");
  button.textContent = "Mark Phase";
  const log = document.createElement("pre");
  log.dataset.testid = "network-audit-log";
  log.style.cssText = "white-space:pre-wrap;font-size:11px";
  panel.append(summary, label, button, log);
  document.body.append(panel);
  function record(entry) {
    records.push({ ...entry, sequence: records.length + 1 });
    log.textContent = JSON.stringify(records);
  }
  button.onclick = () => record({ context: "window", kind: "phase", label: input.value });

  function installTracing(context, emit) {
    const record = entry => emit({ context, ...entry });
    async function bodyDescription(body) {
      if (body == null) return null;
      if (typeof body === "string") return { type: "text", value: body };
      if (body instanceof FormData) {
        return { type: "FormData", fields: await Promise.all([...body.entries()].map(async ([name, value]) =>
          [name, typeof value === "string" ? value : {
            file: value.name, size: value.size,
            sha256: [...new Uint8Array(await crypto.subtle.digest("SHA-256", await value.arrayBuffer()))]
              .map(byte => byte.toString(16).padStart(2, "0")).join(""),
          }])) };
      }
      if (body instanceof Blob) return { type: "Blob", size: body.size };
      return { type: Object.prototype.toString.call(body) };
    }
    const nativeFetch = self.fetch.bind(self);
    self.fetch = function(input, init) {
      const isRequest = input instanceof Request;
      const entry = {
        kind: "fetch", url: isRequest ? input.url : String(input),
        method: init?.method ?? (isRequest ? input.method : "GET"),
      };
      const body = init?.body ?? null;
      const described = isRequest && !init?.body
        ? input.clone().text().then(value => value ? { type: "text", value } : null)
        : bodyDescription(body);
      described.then(value => record({ ...entry, body: value })).catch(error =>
        record({ ...entry, auditError: String(error) }));
      return nativeFetch(input, init);
    };
    if (typeof XMLHttpRequest !== "undefined") {
      const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
      const requests = new WeakMap();
      XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        requests.set(this, { kind: "xhr", method, url: String(url) });
        return open.call(this, method, url, ...rest);
      };
      XMLHttpRequest.prototype.send = function(body) {
        bodyDescription(body).then(value => record({ ...requests.get(this), body: value }));
        return send.call(this, body);
      };
    }
    if (self.navigator?.sendBeacon) {
      const beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function(url, body) {
        bodyDescription(body).then(value => record({ kind: "beacon", method: "POST", url: String(url), body: value }));
        return beacon(url, body);
      };
    }
    if (typeof WebSocket !== "undefined") {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function(data) {
        record({ kind: "websocket-send", url: this.url, body: typeof data === "string" ? data : "[binary]" });
        return send.call(this, data);
      };
    }
    if (typeof PerformanceObserver !== "undefined") {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          record({ kind: "resource", url: entry.name, initiator: entry.initiatorType });
        }
      }).observe({ type: "resource", buffered: true });
    }
    if (typeof importScripts === "function") {
      const nativeImport = self.importScripts.bind(self);
      self.importScripts = function(...urls) {
        for (const url of urls) record({ kind: "importScripts", method: "GET", url: String(url), body: null });
        return nativeImport(...urls);
      };
    }
  }

  installTracing("window", record);
  const NativeWorker = Worker;
  self.Worker = class TracedWorker extends NativeWorker {
    constructor(url, options) {
      const original = new URL(url, location.href).href;
      const bootstrap = `
        const queued = [];
        const queue = event => { queued.push(event.data); event.stopImmediatePropagation(); };
        self.addEventListener("message", queue);
        (${installTracing.toString()})("worker", record => self.postMessage({channel:${JSON.stringify(channel)},record}));
        ${options?.type === "module" ? `await import(${JSON.stringify(original)})` : `importScripts(${JSON.stringify(original)})`};
        self.removeEventListener("message", queue);
        for (const data of queued) self.dispatchEvent(new MessageEvent("message", { data }));
      `;
      const wrapper = URL.createObjectURL(new Blob([bootstrap], { type: "text/javascript" }));
      super(wrapper, options);
      record({ context: "window", kind: "worker-source", url: original, method: "GET", body: null });
      this.addEventListener("message", event => {
        if (event.data?.channel !== channel) return;
        event.stopImmediatePropagation();
        record(event.data.record);
      });
      const terminate = this.terminate.bind(this);
      this.terminate = () => { URL.revokeObjectURL(wrapper); terminate(); };
    }
  };
})();

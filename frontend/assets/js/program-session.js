// A detached page cannot start a second request, even from a delayed event or timer.
// Reads may be cancelled. A save that has already started must finish before leaving.
export function programSession(client, signal) {
  let writes = 0;
  async function read(url, options = {}) {
    signal.throwIfAborted();
    const combined = options.signal && AbortSignal.any
      ? AbortSignal.any([signal, options.signal]) : options.signal || signal;
    const data = await client.get(url, { ...options, signal:combined });
    signal.throwIfAborted();
    return data;
  }
  const api = { get:read, async download(url, filename, body) {
    signal.throwIfAborted();
    return client.download(url, filename, body, signal);
  } };
  for (const method of ['post', 'put', 'patch', 'del', 'files']) {
    api[method] = async (...args) => {
      signal.throwIfAborted();
      writes++;
      try { return await client[method](...args); }
      finally { writes--; }
    };
  }
  return { api, get saving() { return writes > 0; } };
}

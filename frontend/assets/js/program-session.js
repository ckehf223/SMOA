// A detached page cannot start a second request, even from a delayed event or timer.
// Reads may be cancelled. A save that has already started must finish before leaving.
export function programSession(client, signal) {
  let writes = 0, reads = 0;
  let active = new AbortController();
  function check() {
    signal.throwIfAborted();
    active.signal.throwIfAborted();
  }
  async function read(url, options = {}) {
    check();
    const visit = active.signal;
    const combined = AbortSignal.any
      ? AbortSignal.any([signal, visit, ...(options.signal ? [options.signal] : [])]) : options.signal || signal;
    reads++;
    try {
      const data = await client.get(url, { ...options, signal:combined });
      signal.throwIfAborted();
      visit.throwIfAborted();
      return data;
    } finally { reads--; }
  }
  const api = { get:read, async download(url, filename, body) {
    check();
    return client.download(url, filename, body, active.signal);
  } };
  for (const method of ['post', 'put', 'patch', 'del', 'files']) {
    api[method] = async (...args) => {
      check();
      writes++;
      try { return await client[method](...args); }
      finally { writes--; }
    };
  }
  signal.addEventListener('abort', () => active.abort(), { once:true });
  return {
    api, get saving() { return writes > 0; }, get reading() { return reads > 0; },
    suspend() { active.abort(); },
    resume() { signal.throwIfAborted(); active = new AbortController(); },
  };
}

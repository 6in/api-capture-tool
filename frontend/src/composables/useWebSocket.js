import { ref, onUnmounted } from 'vue';

export function useWebSocket() {
  const connected = ref(false);
  const handlers = new Map();
  let ws = null;
  let reconnectTimer = null;

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);

    ws.onopen = () => { connected.value = true; };
    ws.onclose = () => {
      connected.value = false;
      reconnectTimer = setTimeout(connect, 2000);
    };
    ws.onerror = () => { ws?.close(); };
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        const fns = handlers.get(msg.type) || [];
        fns.forEach(fn => fn(msg));
      } catch {}
    };
  }

  function on(type, fn) {
    if (!handlers.has(type)) handlers.set(type, []);
    handlers.get(type).push(fn);
  }

  function off(type, fn) {
    const fns = handlers.get(type);
    if (fns) {
      const idx = fns.indexOf(fn);
      if (idx >= 0) fns.splice(idx, 1);
    }
  }

  connect();

  onUnmounted(() => {
    clearTimeout(reconnectTimer);
    ws?.close();
  });

  return { connected, on, off };
}

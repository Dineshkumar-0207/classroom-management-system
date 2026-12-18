const channelName = "campussync-realtime";
const listeners = new Map();
let channel = null;

if (typeof BroadcastChannel !== "undefined") {
  channel = new BroadcastChannel(channelName);
  channel.addEventListener("message", event => {
    const {type, payload} = event.data || {};
    if (type) emit(type, payload);
  });
}

function emit(type, payload) {
  (listeners.get(type) || new Set()).forEach(listener => listener(payload));
}

export const realtime = {
  subscribe(type, listener) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(listener);
    return () => listeners.get(type)?.delete(listener);
  },
  publish(type, payload) {
    emit(type, payload);
    channel?.postMessage({type, payload});
  }
};

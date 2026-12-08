import type { MetricsBundle, SimRunSummary, SimulationFrame, WSMessage } from '@adaptive-av/shared';

export interface WsHandlers {
  onFrame: (frame: SimulationFrame) => void;
  onMetrics: (metrics: MetricsBundle, runId: string) => void;
  onRunStatus: (run: SimRunSummary) => void;
  onHistory: (runs: SimRunSummary[]) => void;
  onConnected: () => void;
  onDisconnected: () => void;
}

/** WebSocket client with automatic exponential-backoff reconnection. */
export function connectWs(handlers: WsHandlers): () => void {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  const HOST = import.meta.env.VITE_WS_URL ?? `${protocol}://${location.hostname}:4001`;
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;

  const scheduleReconnect = () => {
    if (closed) return;
    const delay = Math.min(8000, 500 * Math.pow(2, retry));
    retry += 1;
    setTimeout(open, delay);
  };

  const open = () => {
    if (closed) return;
    ws = new WebSocket(HOST);
    ws.onopen = () => {
      if (closed) {
        ws?.close();
        return;
      }
      retry = 0;
      handlers.onConnected();
    };
    ws.onmessage = (ev) => {
      if (closed) return;
      try {
        const msg = JSON.parse(ev.data) as WSMessage;
        switch (msg.type) {
          case 'frame':
            handlers.onFrame(msg.data);
            break;
          case 'metrics':
            handlers.onMetrics(msg.data, msg.runId ?? '');
            break;
          case 'run_status':
            handlers.onRunStatus(msg.data);
            break;
          case 'history':
            handlers.onHistory(msg.data);
            break;
        }
      } catch {
        /* ignore malformed frame */
      }
    };
    ws.onclose = () => {
      if (closed) return;
      handlers.onDisconnected();
      scheduleReconnect();
    };
    ws.onerror = () => {
      if (closed) return;
      ws?.close();
    };
  };

  open();

  return () => {
    closed = true;
    ws?.close();
  };
}
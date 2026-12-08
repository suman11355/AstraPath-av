import { WebSocketServer, WebSocket, RawData } from 'ws';
import type { SimulationFrame, MetricsBundle, SimRunSummary, WSMessage, WSClientMessage, ShutdownEvent, SimulationControlCommand } from '@adaptive-av/shared';
import { logger } from '../utils/logger';

export class RealtimeHub {
  private wss: WebSocketServer;
  private clients = new Set<WebSocket>();
  private frameRateMs = 33;
  private onCommand?: (cmd: SimulationControlCommand) => void;
  private getInitialFrame?: () => SimulationFrame | null;
  private pingTimer?: NodeJS.Timeout;

  constructor(
    private port: number,
    onCommand?: (cmd: SimulationControlCommand) => void,
    getInitialFrame?: () => SimulationFrame | null,
  ) {
    this.onCommand = onCommand;
    this.getInitialFrame = getInitialFrame;
    this.wss = new WebSocketServer({ port });
    this.pingTimer = setInterval(() => {
      for (const ws of this.clients) {
        if (ws.readyState === WebSocket.OPEN) ws.ping();
      }
    }, 15000);
    this.wss.on('connection', (ws) => {
      this.clients.add(ws);
      logger.info('ws client connected', { total: this.clients.size });
      ws.on('message', (raw) => this.handleClient(ws, raw));
      ws.on('close', () => {
        this.clients.delete(ws);
        logger.info('ws client disconnected', { total: this.clients.size });
      });
      ws.on('error', (err) => logger.warn('ws error', { err: err.message }));
      this.send(ws, { type: 'connected', data: { serverTime: Date.now(), version: '1.0.0' } });
      const initialFrame = this.getInitialFrame?.();
      if (initialFrame) {
        this.send(ws, { type: 'frame', data: initialFrame });
      }
    });
    this.wss.on('error', (err) => logger.error('ws server error', { err: err.message }));
  }

  private handleClient(ws: WebSocket, raw: RawData) {
    try {
      const msg = JSON.parse(raw.toString()) as WSClientMessage;
      if (msg.type === 'subscribe') {
        // channels subscription granularity kept simple
        this.send(ws, { type: 'connected', data: { serverTime: Date.now(), version: '1.0.0' } });
      } else if (msg.type === 'command') {
        this.onCommand?.(msg.command);
      }
    } catch (err) {
      logger.warn('invalid ws message', { err: (err as Error).message });
    }
  }

  broadcastFrame(frame: SimulationFrame) {
    const msg: WSMessage = { type: 'frame', data: frame };
    this.broadcast(msg);
  }

  broadcastMetrics(metrics: MetricsBundle, runId: string) {
    this.broadcast({ type: 'metrics', data: metrics, runId });
  }

  broadcastRunStatus(s: SimRunSummary) {
    this.broadcast({ type: 'run_status', data: s });
  }

  broadcastHistory(runs: SimRunSummary[]) {
    this.broadcast({ type: 'history', data: runs });
  }

  broadcastLog(ev: ShutdownEvent) {
    this.broadcast({ type: 'log', data: ev });
  }

  broadcast(msg: WSMessage) {
    const data = JSON.stringify(msg);
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }

  private send(ws: WebSocket, msg: WSMessage) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  setFrameRate(ms: number) {
    this.frameRateMs = ms;
  }

  getFrameRate() {
    return this.frameRateMs;
  }

  get clientCount() {
    return this.clients.size;
  }

  close() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    for (const ws of this.clients) ws.close();
    this.wss.close();
  }
}
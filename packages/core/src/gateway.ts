/** Conexión al Gateway de Discord (máquina de estados pura; el Durable Object solo hace la E/S). */

/** GUILDS | GUILD_MESSAGES | MESSAGE_CONTENT (este último, privilegiado: se activa en el Developer Portal). */
export const GATEWAY_INTENTS = (1 << 0) | (1 << 9) | (1 << 15);
export const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

export interface GatewayState {
  seq: number | null;
  sessionId: string | null;
  resumeUrl: string | null;
  botId: string | null;
  heartbeatMs: number | null;
  /** Instante del último ACK de latido (o del HELLO). */
  lastAck: number;
}

export const emptyGatewayState = (): GatewayState => ({ seq: null, sessionId: null, resumeUrl: null, botId: null, heartbeatMs: null, lastAck: 0 });

export interface GatewayPayload {
  op: number;
  d?: unknown;
  s?: number | null;
  t?: string | null;
}

export interface GatewayStep {
  state: GatewayState;
  send: unknown[];
  /** Cerrar y volver a conectar: con RESUME si se puede, si no desde cero. */
  reconnect?: "resume" | "fresh";
  dispatch?: { t: string; d: unknown };
}

export function heartbeat(state: GatewayState): unknown {
  return { op: 1, d: state.seq };
}

export function onGatewayPayload(p: GatewayPayload, prev: GatewayState, token: string, now: number): GatewayStep {
  const state = { ...prev, ...(typeof p.s === "number" ? { seq: p.s } : {}) };
  switch (p.op) {
    case 10: {
      state.heartbeatMs = (p.d as { heartbeat_interval: number }).heartbeat_interval;
      state.lastAck = now;
      const hello =
        state.sessionId && state.seq !== null
          ? { op: 6, d: { token: `Bot ${token}`, session_id: state.sessionId, seq: state.seq } }
          : { op: 2, d: { token: `Bot ${token}`, intents: GATEWAY_INTENTS, properties: { os: "cloudflare", browser: "koyrax", device: "koyrax" } } };
      return { state, send: [heartbeat(state), hello] };
    }
    case 11:
      return { state: { ...state, lastAck: now }, send: [] };
    case 1:
      return { state, send: [heartbeat(state)] };
    case 7:
      return { state, send: [], reconnect: "resume" };
    case 9:
      return p.d === true ? { state, send: [], reconnect: "resume" } : { state: { ...emptyGatewayState(), botId: state.botId }, send: [], reconnect: "fresh" };
    case 0: {
      if (p.t === "READY") {
        const d = p.d as { session_id: string; resume_gateway_url: string; user: { id: string } };
        state.sessionId = d.session_id;
        state.resumeUrl = d.resume_gateway_url;
        state.botId = d.user.id;
      }
      return { state, send: [], dispatch: p.t ? { t: p.t, d: p.d } : undefined };
    }
    default:
      return { state, send: [] };
  }
}

/** Sin ACK en dos latidos y medio: conexión muerta. */
export function gatewayStale(state: GatewayState, now: number): boolean {
  return !state.heartbeatMs || now - state.lastAck > state.heartbeatMs * 2.5;
}

/** Códigos de cierre tras los que no hay que reconectar (token, intents no activados…). */
export const GATEWAY_FATAL_CLOSE = [4004, 4010, 4011, 4012, 4013, 4014];

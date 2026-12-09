import { DurableObject } from "cloudflare:workers";
import {
  emptyGatewayState,
  GATEWAY_FATAL_CLOSE,
  GATEWAY_URL,
  gatewayStale,
  heartbeat,
  onGatewayPayload,
  shouldConsider,
  type GatewayMessage,
  type GatewayPayload,
  type GatewayState,
} from "@gira/core";
import { assistantMode, handleAssistantMessage } from "./assistant";
import type { Env } from "./env";

/**
 * Una única conexión al Gateway de Discord (Durable Object «koyrax»). Solo se abre con el asistente
 * en «shadow» u «on». El latido va por alarma cada 30 s (también mantiene vivo el objeto). Solo se
 * pasan al asistente los mensajes que cumplen `shouldConsider`; el resto se descarta sin guardar.
 */
export class GatewayDO extends DurableObject<Env> {
  private ws: WebSocket | null = null;
  private gw: GatewayState = emptyGatewayState();
  private fatal = false;

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/stop") {
      this.close();
      await this.ctx.storage.deleteAlarm();
      return Response.json({ connected: false });
    }
    if (path === "/ensure") await this.ensure();
    return Response.json({ connected: !!this.ws, fatal: this.fatal, ready: !!this.gw.sessionId });
  }

  async alarm(): Promise<void> {
    if ((await assistantMode(this.env)) === "off") {
      this.close();
      return;
    }
    await this.ensure();
    if (this.ws && this.gw.heartbeatMs) this.ws.send(JSON.stringify(heartbeat(this.gw)));
    await this.ctx.storage.setAlarm(Date.now() + 30_000);
  }

  private async ensure(): Promise<void> {
    if (this.fatal) return;
    if (this.ws && !gatewayStale(this.gw, Date.now())) return;
    this.close();
    await this.openSocket(this.gw.resumeUrl && this.gw.sessionId ? `${this.gw.resumeUrl}/?v=10&encoding=json` : GATEWAY_URL);
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 30_000);
  }

  private async openSocket(url: string): Promise<void> {
    const res = await fetch(url.replace(/^wss:/, "https:"), { headers: { Upgrade: "websocket" } }).catch(() => null);
    const ws = res?.webSocket;
    if (!ws) return;
    ws.accept();
    this.ws = ws;
    this.gw.lastAck = Date.now();
    ws.addEventListener("message", (e) => this.onMessage(e.data));
    ws.addEventListener("close", (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (GATEWAY_FATAL_CLOSE.includes(e.code)) {
        this.fatal = true;
        console.log(`gateway: cierre ${e.code} (¿Message Content Intent sin activar?)`);
      }
    });
  }

  private onMessage(data: unknown): void {
    if (typeof data !== "string") return;
    const p = JSON.parse(data) as GatewayPayload;
    const step = onGatewayPayload(p, this.gw, this.env.DISCORD_BOT_TOKEN, Date.now());
    this.gw = step.state;
    for (const s of step.send) this.ws?.send(JSON.stringify(s));
    if (step.reconnect) {
      if (step.reconnect === "fresh") this.gw = { ...emptyGatewayState(), botId: this.gw.botId };
      this.close();
      this.ctx.waitUntil(this.ensure());
      return;
    }
    if (step.dispatch?.t === "MESSAGE_CREATE" && this.gw.botId) {
      const m = step.dispatch.d as GatewayMessage;
      if (!shouldConsider(m, { guildId: this.env.DISCORD_GUILD_ID, botId: this.gw.botId })) return;
      this.ctx.waitUntil(
        handleAssistantMessage(this.env, m, this.gw.botId)
          .then((r) => console.log(`assistant: ${r}`))
          .catch(() => console.log("assistant: error")),
      );
    }
  }

  private close(): void {
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close(4000, "reconnect");
    } catch {
      /* ya cerrado */
    }
  }
}

/** Desde el cron: abre (o mantiene) la conexión si el asistente está activo; si no, la cierra. */
export async function superviseGateway(env: Env): Promise<string> {
  if (!env.GATEWAY || env.GATEWAY_OFF === "1") return "sin gateway";
  const stub = env.GATEWAY.get(env.GATEWAY.idFromName("koyrax"));
  const on = (await assistantMode(env)) !== "off";
  const r = await stub.fetch(`https://gateway/${on ? "ensure" : "stop"}`).catch(() => null);
  return r?.ok ? (on ? "on" : "off") : "error";
}

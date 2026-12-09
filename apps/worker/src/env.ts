export interface SweepJob {
  ids: string[];
  page: number;
  /** Zona del barrido: Europa (por defecto) y después América (EE. UU., Canadá y México). */
  region?: "eu" | "am";
}

export interface Env {
  DB: D1Database;
  /** Ficheros de la app (PWA) en public/. */
  ASSETS?: Fetcher;
  SWEEP_QUEUE: Queue<SweepJob>;
  TICKETMASTER_API_KEY: string;
  DISCORD_BOT_TOKEN: string;
  DISCORD_GUILD_ID: string;
  /** Token de GitHub (Actions: write) para lanzar los trabajos a su hora desde el cron del Worker. */
  GH_DISPATCH_TOKEN?: string;
  /** Clave pública de la aplicación de Discord (verifica la firma de los comandos). */
  DISCORD_PUBLIC_KEY?: string;
  /** IA para leer los correos de preventa (Groq → Gemini → Workers AI). */
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  AI?: Ai;
  /** "1" en las pruebas: sin Workers AI. */
  AI_OFF?: string;
  /** "1" = no publicar en Discord (los avisos se guardan igualmente). */
  DELIVERY_PAUSED?: string;
  /** Conexión al Gateway de Discord del asistente (docs/plan/22-asistente.md). */
  GATEWAY?: DurableObjectNamespace;
  /** Id de Discord del propietario: único que puede usar /assistant y los botones del modo sombra. */
  OWNER_DISCORD_ID?: string;
  /** "1" en las pruebas: no abrir el Gateway. */
  GATEWAY_OFF?: string;
  /** "1" = asistente parado sin desplegar (parada de emergencia). */
  ASSISTANT_PAUSED?: string;
}

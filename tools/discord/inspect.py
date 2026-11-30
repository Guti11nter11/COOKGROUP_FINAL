"""
Inspección de solo lectura de los servidores de Discord donde está el bot (salvo el privado de GIRA):
estructura (categorías, canales, temas, quién puede escribir) y, de los canales de información
(anuncios o de solo lectura para @everyone), el formato de los últimos mensajes. Nunca los chats
abiertos donde habla la gente. Nada se imprime en claro: el resultado sale cifrado con la clave
pública tools/discord/inspect.pub.pem (los logs de GitHub Actions son públicos).
"""
import json, os, re, time, urllib.request

TOKEN = os.environ["DISCORD_BOT_TOKEN"]
PRIVATE_GIRA = "1568641743853715516"
API = "https://discord.com/api/v10"
VIEW, SEND = 1 << 10, 1 << 11


def get(path):
    for _ in range(5):
        req = urllib.request.Request(API + path, headers={"Authorization": f"Bot {TOKEN}", "User-Agent": "GIRA (inspect, read-only)"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(float(json.load(e).get("retry_after", 2)) + 0.5)
                continue
            return {"error": e.code}
    return {"error": "429"}


def everyone_can(ch, guild_id, bit, base):
    allow = base
    for o in ch.get("permission_overwrites", []):
        if o["id"] == guild_id:
            allow = (allow & ~int(o["deny"])) | int(o["allow"])
    return bool(allow & bit)


out = []
for g in get("/users/@me/guilds"):
    if g["id"] == PRIVATE_GIRA:
        continue
    gid = g["id"]
    info = get(f"/guilds/{gid}?with_counts=true")
    roles = get(f"/guilds/{gid}/roles")
    base = next((int(r["permissions"]) for r in roles if r["id"] == gid), 0) if isinstance(roles, list) else 0
    chans = get(f"/guilds/{gid}/channels")
    chans = chans if isinstance(chans, list) else []
    cats = {c["id"]: c["name"] for c in chans if c["type"] == 4}
    rows = []
    for c in sorted(chans, key=lambda c: (c.get("position", 0))):
        if c["type"] == 4:
            continue
        parent = c.get("parent_id")
        # Cada canal lleva sus propios permisos (los sincronizados copian los de su categoría).
        view = everyone_can(c, gid, VIEW, base)
        send = everyone_can(c, gid, SEND, base)
        row = {"name": c["name"], "type": c["type"], "category": cats.get(parent), "topic": c.get("topic"), "everyone_view": view, "everyone_send": send, "nsfw": c.get("nsfw", False)}
        # Solo canales de información: nunca chats, tickets de soporte, marketplace ni canales de staff/owner.
        cat = (cats.get(parent) or "").upper()
        skip = re.search(r"chat|photo|gm|suggest|success|flex|scammer|question|wtb|wts|feedback|meeting|^ticket-|♥|♟|🔔|💡|🌳", c["name"], re.I) or re.search(r"OWNER|STAFF|GENERAL CHAT|MARKETPLACE|^TICKETS$", cat)
        if c["type"] in (0, 5) and not skip:
            msgs = get(f"/channels/{c['id']}/messages?limit=8")
            if isinstance(msgs, list):
                row["samples"] = [
                    {"bot": m["author"].get("bot", False), "len": len(m.get("content", "")), "content": m.get("content", "")[:1500],
                     "embeds": [{k: e.get(k) for k in ("title", "description", "fields", "footer", "url", "color", "thumbnail", "image", "author")} for e in m.get("embeds", [])][:3],
                     "attachments": len(m.get("attachments", [])), "ts": m.get("timestamp")}
                    for m in msgs
                ]
        rows.append(row)
    out.append({
        "id": gid, "name": g.get("name"), "members": info.get("approximate_member_count"), "online": info.get("approximate_presence_count"),
        "features": info.get("features"), "roles": [r["name"] for r in roles] if isinstance(roles, list) else roles,
        "categories": [cats[k] for k in cats], "channels": rows,
    })
json.dump(out, open("/tmp/inspect.json", "w"), ensure_ascii=False)
print(f"Servidores inspeccionados: {len(out)} (contenido cifrado abajo)")

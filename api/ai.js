// /api/ai — ИИ для AI-помощника CRM через Vercel AI Gateway (14.12.2026).
// Как у бота в Make, но без Make: ключ OpenAI не нужен. Vercel сам подписывает запрос токеном проекта (OIDC),
// расход идёт в бесплатные $5 AI Gateway в месяц, которые есть у каждой команды Vercel.
// Вызывает только сервер CRM (Supabase, функция ai-assistant): в теле секрет, здесь проверяется только его SHA-256 —
// сам секрет в коде не хранится. Тело: { secret, model, messages, tools?, tool_choice? } → ответ AI Gateway как есть (формат OpenAI).
import { createHash } from "node:crypto";

const SECRET_SHA256 = "ba149be1f340b22d11332ca1f0aef02218fafeae5ee0b9a515e72a197daf8305";
const GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions";

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const h = createHash("sha256").update(String(b.secret || "")).digest("hex");
  if (h !== SECRET_SHA256) { res.status(403).json({ error: "forbidden" }); return; }
  // токен проекта Vercel (OIDC): в функции приходит заголовком, в сборке — переменной окружения
  const token = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
  if (!token) { res.status(500).json({ error: "Нет токена Vercel OIDC — включите OIDC Federation в настройках проекта" }); return; }
  const body = { model: b.model || "openai/gpt-5.4-mini", messages: b.messages || [] };
  if (Array.isArray(b.tools) && b.tools.length) { body.tools = b.tools; body.tool_choice = b.tool_choice || "auto"; }
  if (b.list_models) { const r = await fetch("https://ai-gateway.vercel.sh/v1/models", { headers: { Authorization: `Bearer ${token}` } }); res.status(r.status).send(await r.text()); return; }
  const r = await fetch(GATEWAY, { method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  res.status(r.status).setHeader("content-type", "application/json").send(await r.text());
}

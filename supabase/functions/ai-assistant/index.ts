// ai-assistant v8 (23.12.2026; v8: любой ИИ — DeepSeek, Grok (xAI), Mistral, Perplexity, Together и любой сервис, совместимый с OpenAI, по своему адресу (base_url, в т.ч. свой сервер); режим обычного ИИ (общие вопросы, тексты, переводы) + CRM по желанию (crm_tools); фото в сообщениях; если модель не умеет инструменты — ответ без них; для платных ключей лимиты выше; v7: дневные лимиты на менеджера — вопросов/запросов в день, вопросов в минуту, шагов на вопрос (crm_private_settings.ai_limits), счётчик ai_assistant_usage, сводка для директора; v6: GitHub Models — настоящие модели OpenAI GPT бесплатно по токену GitHub; Groq — сначала gpt-oss-120b от OpenAI; v5: сервис «ChatGPT через Vercel» — бесплатные $5/мес AI Gateway, без ключа (прокси /api/ai, OIDC); v4: сервис «ChatGPT через Make» — без своего ключа, по тарифу Make агентства (сценарий 9179969, модуль OpenAI «Simple text prompt»); v3: выбор модели OpenAI с учётом GPT-6, без голосовых/картинок; v2: даты «2026-12-12 15:00» не принимаются за телефон) — AI-помощник менеджера в CRM. У каждого менеджера СВОЙ ключ:
//   OpenAI (тот же аккаунт, что ChatGPT; бесплатные токены — если аккаунт участвует в обмене данными), Google Gemini (есть бесплатный уровень),
//   OpenRouter (есть бесплатные модели), Groq (бесплатный уровень), Anthropic Claude.
// Подписку приложения ChatGPT (Free / Plus) программы подключить не могут — только ключ API из кабинета разработчика.
// Безопасность:
//   • ключ шифруется AES-GCM (секрет crm_private_settings.ai_keys_secret), таблица ai_assistant_keys закрыта RLS — только сервер;
//   • все чтения и записи CRM идут ОТ ИМЕНИ менеджера (его вход, RLS) — помощник видит только то, что видит менеджер;
//   • помощник ничего не меняет сам: создать / изменить / запланировать — только «предложение», менеджер жмёт «Да» → action exec;
//   • ничего не удаляет; «скрывать телефоны» — номера заменяются метками [ТЕЛ1] до отправки модели и подставляются обратно на сервере.
// Действия (POST, Authorization: Bearer <вход менеджера>):
//   status | save_key {provider, key, model?, hide_phones?} | settings {model?, hide_phones?} | disconnect
//   chat {messages:[{role:"user"|"assistant", content}], lang?} → {reply, proposals:[…]}
//   exec {proposal} → выполнить подтверждённое предложение
import { createClient } from "jsr:@supabase/supabase-js@2";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const STAGES = ["Новый Лид", "Первый контакт", "В работе", "Назначена встреча", "Проведена встреча", "Думает", "Задаток", "Сделка", "Отказ", "Отложили"];
const EV_TYPES = ["Звонок", "Встреча", "Показ", "Задача"];

// ---------- провайдеры ----------
type Prov = { label: string; base: string; kind: "openai" | "anthropic" | "make" | "vercel"; prefer: RegExp[]; keyHint: RegExp; paid?: boolean; noTools?: boolean; models?: string[] };
const PROV: Record<string, Prov> = {
  vercel: { label: "ChatGPT через Vercel (бесплатно, без ключа)", base: "", kind: "vercel", keyHint: /./, prefer: [/^openai\/gpt-5\.4-mini$/] },
  make: { label: "ChatGPT через Make (без своего ключа)", base: "", kind: "make", keyHint: /./, prefer: [/^gpt-5\.4-mini$/] },
  openai: { label: "OpenAI (ChatGPT)", base: "https://api.openai.com/v1", kind: "openai", keyHint: /^sk-/, prefer: [/^gpt-5(\.\d+)?-mini$/, /^gpt-5.*mini/, /^gpt-6.*luna/, /^gpt-6.*terra/, /^gpt-6.*mini/, /^gpt-4\.1-mini$/, /^gpt-4o-mini$/, /^gpt-6/, /^gpt-5/, /^gpt-4/], paid: true },
  gemini: { label: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", kind: "openai", keyHint: /^AI/, prefer: [/gemini-[\d.]+-flash$/, /gemini-.*flash(?!.*(lite|image|tts|live|audio|thinking))/, /gemini-.*flash/, /gemini/] },
  openrouter: { label: "OpenRouter", base: "https://openrouter.ai/api/v1", kind: "openai", keyHint: /^sk-or-/, prefer: [/:free$/] },
  github: { label: "ChatGPT через GitHub (бесплатно)", base: "https://models.github.ai/inference", kind: "openai", keyHint: /^(github_pat_|ghp_)/, prefer: [/^openai\/gpt-4\.1-mini$/, /^openai\/gpt-5-mini$/, /^openai\/gpt-4o-mini$/, /^openai\/gpt-4\.1$/, /^openai\//] },
  groq: { label: "Groq (GPT-OSS от OpenAI, бесплатно)", base: "https://api.groq.com/openai/v1", kind: "openai", keyHint: /^gsk_/, prefer: [/^openai\/gpt-oss-120b$/, /gpt-oss-120b/, /gpt-oss/, /llama-3\.3-70b/, /llama.*70b/, /qwen/, /llama/] },
  anthropic: { label: "Claude (Anthropic)", base: "https://api.anthropic.com/v1", kind: "anthropic", keyHint: /^sk-ant-/, prefer: [/sonnet/, /haiku/], paid: true },
  deepseek: { label: "DeepSeek", base: "https://api.deepseek.com/v1", kind: "openai", keyHint: /^sk-/, prefer: [/^deepseek-chat$/, /deepseek/], paid: true },
  xai: { label: "Grok (xAI)", base: "https://api.x.ai/v1", kind: "openai", keyHint: /^xai-/, prefer: [/grok-.*mini/, /grok-\d/, /grok/], paid: true },
  mistral: { label: "Mistral", base: "https://api.mistral.ai/v1", kind: "openai", keyHint: /./, prefer: [/^mistral-medium-latest$/, /^mistral-small-latest$/, /mistral-.*latest/, /mistral/], paid: true },
  perplexity: { label: "Perplexity (с поиском в интернете)", base: "https://api.perplexity.ai", kind: "openai", keyHint: /^pplx-/, prefer: [/^sonar-pro$/, /^sonar$/], paid: true, noTools: true, models: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"] },
  together: { label: "Together AI", base: "https://api.together.xyz/v1", kind: "openai", keyHint: /./, prefer: [/Llama-3\.3-70B-Instruct-Turbo/, /Qwen.*Instruct/, /Llama.*Instruct/], paid: true },
  custom: { label: "Другой ИИ (свой адрес, совместимый с OpenAI)", base: "", kind: "openai", keyHint: /./, prefer: [], paid: true },
};
const PAID_LIM = { q_day: 1000, r_day: 4000, q_min: 15, steps: 6 };
// провайдер с адресом: у «custom» адрес хранится у менеджера (base_url)
const provOf = (pid: string, base?: string | null): Prov => pid === "custom" ? { ...PROV.custom, base: String(base || "").replace(/\/+$/, "") } : PROV[pid];
const hdr = (p: Prov, key: string) => p.kind === "anthropic"
  ? { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }
  : { Authorization: `Bearer ${key}`, "content-type": "application/json", "HTTP-Referer": "https://pride-agency.com.ua", "X-Title": "Pride CRM" };

// модели, доступные в модуле OpenAI «Simple text prompt» в Make (оплата — кредиты тарифа Make)
const VERCEL_MODELS = ["openai/gpt-5.4-mini", "openai/gpt-5.4-nano", "openai/gpt-5-mini", "openai/gpt-4.1-mini", "openai/gpt-4o-mini", "google/gemini-2.5-flash"];
const GITHUB_MODELS = ["openai/gpt-4.1-mini", "openai/gpt-5-mini", "openai/gpt-4o-mini", "openai/gpt-4.1", "openai/gpt-4o", "openai/gpt-4.1-nano"];
const MAKE_MODELS = ["gpt-5.4-mini", "gpt-5.4-nano", "gpt-6-luna", "gpt-6.1-terra", "gpt-5.4", "gpt-5.6-luna", "gpt-6.1-sol"];
async function listModels(pid: string, key: string, base?: string | null): Promise<{ ok: boolean; models: string[]; error?: string }> {
  if (pid === "make") return { ok: true, models: MAKE_MODELS };
  if (PROV[pid]?.models) { // нет списка моделей у сервиса — проверяем ключ коротким запросом
    const p = PROV[pid]; const t = await fetch(`${p.base}/chat/completions`, { method: "POST", headers: hdr(p, key), body: JSON.stringify({ model: p.models![0], messages: [{ role: "user", content: "ok" }], max_tokens: 1 }) }).catch(() => null);
    if (!t) return { ok: false, models: [], error: `${p.label} не отвечает, попробуйте позже` };
    if (t.status === 401 || t.status === 403) return { ok: false, models: [], error: "Ключ не подходит (нет доступа)" };
    return { ok: true, models: p.models! }; }
  if (pid === "vercel") return { ok: true, models: VERCEL_MODELS };
  if (pid === "github") { // каталог открыт без ключа — проверяем токен коротким запросом
    const t = await fetch("https://models.github.ai/inference/chat/completions", { method: "POST", headers: hdr(PROV.github, key), body: JSON.stringify({ model: "openai/gpt-4.1-mini", messages: [{ role: "user", content: "ok" }], max_tokens: 1 }) }).catch(() => null);
    if (!t) return { ok: false, models: [], error: "GitHub не отвечает, попробуйте позже" };
    if (t.status === 401 || t.status === 403) return { ok: false, models: [], error: "Токен GitHub не подходит: нужен доступ Models: Read-only" };
    if (!t.ok && t.status !== 429) return { ok: false, models: [], error: `GitHub: ошибка ${t.status}: ${(await t.text()).slice(0, 160)}` }; }
  const p = provOf(pid, base); if (pid === "custom" && !/^https?:\/\//.test(p.base)) return { ok: false, models: [], error: "Укажите адрес сервиса, например https://api.example.com/v1" };
  const r = await fetch(pid === "github" ? "https://models.github.ai/catalog/models" : `${p.base}/models`, { headers: hdr(p, key) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) } as any));
  if (!r.ok) { const t = await r.text().catch(() => ""); return { ok: false, models: [], error: r.status === 401 || r.status === 403 ? "Ключ не подходит (нет доступа)" : `Ошибка ${r.status}: ${t.slice(0, 160)}` }; }
  const j = await r.json().catch(() => ({}));
  let arr: any[] = Array.isArray(j) ? j : (j.data || j.models || []);
  if (pid === "github") { const ids = arr.map((m: any) => String(m.id || m.name || "")).filter((x) => x.startsWith("openai/")); return { ok: true, models: ids.length ? ids : GITHUB_MODELS }; }
  const ids = arr.map((m: any) => String(m.id || m.name || "").replace(/^models\//, "")).filter(Boolean);
  return { ok: true, models: ids };
}
// модели не для чата (голос, картинки, поиск, эмбеддинги) не выбираем
const NOT_CHAT = /audio|realtime|tts|transcri|whisper|image|dall-e|embed|moderation|search|codex|computer|sora|vision-preview|instruct|davinci|babbage|-live/i;
function pickModel(pid: string, models0: string[]) {
  const models = models0.filter((m) => !NOT_CHAT.test(m));
  for (const re of (PROV[pid]?.prefer || [])) { const m = models.filter((x) => re.test(x)).sort().reverse()[0]; if (m) return m; }
  return models[0] || "";
}

// ---------- шифрование ключа ----------
let _ck: CryptoKey | null = null;
async function cryptoKey() {
  if (_ck) return _ck;
  const hex = (await db.from("crm_private_settings").select("value").eq("key", "ai_keys_secret").maybeSingle()).data?.value;
  if (!hex) throw new Error("нет секрета шифрования");
  const raw = new Uint8Array(hex.match(/../g)!.map((h: string) => parseInt(h, 16)));
  _ck = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); return _ck;
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function enc(t: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cryptoKey(), new TextEncoder().encode(t))); const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return b64(o); }
async function dec(s: string) { const u = unb64(s); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, await cryptoKey(), u.slice(12))); }

// ---------- время (Киев) ----------
const kyivParts = (d = new Date()) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kiev", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, weekday: "long" }).formatToParts(d).map((p) => [p.type, p.value]));
function kyivOffsetMin(d: Date) { const p = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Kiev", timeZoneName: "shortOffset" }).formatToParts(d).find((x) => x.type === "timeZoneName")?.value || "GMT+2"; const m = p.match(/([+-])(\d+)(?::(\d+))?/); return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 120; }
// «2026-12-12 15:00» по Киеву → ISO
function kyivToIso(local?: string | null) {
  const m = String(local || "").trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}):(\d{2}))?/); if (!m) return null;
  const base = new Date(`${m[1]}T${String(m[2] || "10").padStart(2, "0")}:${m[3] || "00"}:00Z`);
  return new Date(base.getTime() - kyivOffsetMin(base) * 60000).toISOString();
}
const fmtKyiv = (iso?: string | null) => { if (!iso) return null; const p = kyivParts(new Date(iso)); return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`; };

// ---------- лимиты ----------
const isAdminRole = (r: unknown) => /администратор|director|tech|admin/i.test(String(r || ""));
const LIM_DEF: any = { github: { q_day: 40, r_day: 130, q_min: 4, steps: 4 }, groq: { q_day: 150, r_day: 800, q_min: 6, steps: 5 }, default: { q_day: 150, r_day: 600, q_min: 6, steps: 6 } };
async function limitsFor(pid: string) {
  let all: any = LIM_DEF; try { const v = (await db.from("crm_private_settings").select("value").eq("key", "ai_limits").maybeSingle()).data?.value; if (v) all = JSON.parse(v); } catch { /* по умолчанию */ }
  return { ...LIM_DEF.default, ...(all.default || {}), ...(PROV[pid]?.paid ? PAID_LIM : {}), ...(all[pid] || LIM_DEF[pid] || {}) };
}
const kyivDay = () => { const p = kyivParts(); return `${p.year}-${p.month}-${p.day}`; };
async function usageToday(me: string) { const { data } = await db.from("ai_assistant_usage").select("questions,requests,blocked").eq("user_email", me).eq("day", kyivDay()).maybeSingle(); return data || { questions: 0, requests: 0, blocked: 0 }; }

// ---------- телефоны ----------
function normPhone(raw?: string | null) {
  const d = String(raw || "").replace(/\D/g, ""); if (!d) return null;
  let x = d; if (x.length === 10 && x.startsWith("0")) x = "38" + x; if (x.length === 9) x = "380" + x;
  if (x.length === 12 && x.startsWith("380")) return `+380 ${x.slice(3, 5)} ${x.slice(5, 8)} ${x.slice(8, 10)} ${x.slice(10)}`;
  return x.length >= 10 && x.length <= 13 ? "+" + x : null;
}
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
class Masker {
  map = new Map<string, string>(); back = new Map<string, string>(); on: boolean;
  constructor(on: boolean) { this.on = on; }
  text(t: string) { if (!this.on || !t) return t; return t.replace(PHONE_RE, (raw) => { const d = raw.replace(/\D/g, ""); if (d.length < 9 || d.length > 13 || /^\s*\d{4}-\d{2}-\d{2}/.test(raw)) return raw; const n = normPhone(raw) || raw;
    if (!this.map.has(n)) { const k = `[ТЕЛ${this.map.size + 1}]`; this.map.set(n, k); this.back.set(k, n); } return this.map.get(n)!; }); }
  unmask(v: any): any { if (!this.on) return v; if (typeof v === "string") return v.replace(/\[ТЕЛ\d+\]/g, (k) => this.back.get(k) || k); if (Array.isArray(v)) return v.map((x) => this.unmask(x)); if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.unmask(x)])); return v; }
}

// ---------- инструменты ----------
const TOOLS = [
  { name: "find_clients", description: "Найти клиентов менеджера по имени, телефону, ЖК, тексту заметки или этапу. Всегда вызывай, прежде чем что-то делать с клиентом по имени.", parameters: { type: "object", properties: { query: { type: "string", description: "имя, часть телефона, ЖК или слово из заметки" }, stage: { type: "string", enum: STAGES }, limit: { type: "integer" } } } },
  { name: "get_client", description: "Подробно о клиенте: запрос, бюджет, этап, следующий контакт, заметка, последние записи истории.", parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] } },
  { name: "my_agenda", description: "Дела менеджера: просроченные и ближайшие звонки, встречи, показы, задачи и следующие контакты клиентов.", parameters: { type: "object", properties: { days: { type: "integer", description: "на сколько дней вперёд, по умолчанию 1 (сегодня)" } } } },
  { name: "match_newbuilds", description: "Подобрать свободные квартиры в новостройках агентства под клиента (по его карточке; можно уточнить условия).", parameters: { type: "object", properties: { client_id: { type: "integer" }, first: { type: "number", description: "первый взнос, $" }, monthly: { type: "number", description: "платёж в месяц, $" }, budget: { type: "number", description: "бюджет, $" }, rooms: { type: "integer" }, district: { type: "string" }, floor_from: { type: "integer" }, floor_to: { type: "integer" } }, required: ["client_id"] } },
  { name: "propose_create_client", description: "Предложить менеджеру создать нового клиента (создастся только после его подтверждения).", parameters: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" }, request: { type: "string", description: "что ищет клиент, своими словами" }, budget: { type: "number" }, currency: { type: "string", enum: ["USD", "UAH", "EUR"] }, rooms: { type: "integer" }, district: { type: "string" }, payment: { type: "string", enum: ["installment", "cash", "mortgage", "unknown"] }, next_at: { type: "string", description: "следующее действие, 'YYYY-MM-DD HH:MM' по Киеву" }, next_type: { type: "string", enum: EV_TYPES }, next_title: { type: "string" } }, required: ["name"] } },
  { name: "propose_update_client", description: "Предложить изменить клиента: этап, бюджет, добавить заметку, следующий контакт (выполнится после подтверждения).", parameters: { type: "object", properties: { id: { type: "integer" }, stage: { type: "string", enum: STAGES }, budget: { type: "number" }, currency: { type: "string", enum: ["USD", "UAH", "EUR"] }, note: { type: "string", description: "текст, который допишется в заметку клиента" }, next_at: { type: "string", description: "'YYYY-MM-DD HH:MM' по Киеву" }, next_type: { type: "string", enum: EV_TYPES }, next_title: { type: "string" } }, required: ["id"] } },
  { name: "propose_event", description: "Предложить запланировать звонок / встречу / показ / задачу по клиенту в календаре (после подтверждения).", parameters: { type: "object", properties: { client_id: { type: "integer" }, type: { type: "string", enum: EV_TYPES }, at: { type: "string", description: "'YYYY-MM-DD HH:MM' по Киеву" }, title: { type: "string" } }, required: ["client_id", "type", "at"] } },
];
const short = (t: unknown, n = 600) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };

type Ctx = { user: any; me: string; prof: any; mask: Masker; proposals: any[] };
async function runTool(name: string, a: any, c: Ctx) {
  const u = c.user;
  if (name === "find_clients") {
    const q = String(a.query || "").trim(); const lim = Math.min(Number(a.limit) || 8, 15);
    let rq = u.from("leads").select("id,name,phone,stage,next_contact_at,manager_name,notes,updated_at").order("updated_at", { ascending: false }).limit(lim);
    if (a.stage) rq = rq.eq("stage", a.stage);
    if (q) { const d = q.replace(/\D/g, ""); const s = q.replace(/[%_,()]/g, " ");
      rq = d.length >= 5 ? rq.ilike("phone", `%${d.slice(-7).split("").join("%")}%`) : rq.or(`name.ilike.%${s}%,notes.ilike.%${s}%`); }
    const { data, error } = await rq; if (error) return { error: error.message };
    return { clients: (data || []).map((l: any) => ({ id: l.id, name: l.name, phone: c.mask.text(l.phone || ""), stage: l.stage, next_contact: fmtKyiv(l.next_contact_at), manager: l.manager_name, about: c.mask.text(short(String(l.notes || "").replace(/^Ответственный менеджер:[^\n]*\n?/, ""), 160)) })) };
  }
  if (name === "get_client") {
    const id = Number(a.id); const { data: l } = await u.from("leads").select("*").eq("id", id).maybeSingle(); if (!l) return { error: "Клиент не найден или нет доступа" };
    const [{ data: p }, { data: h }, { data: ev }] = await Promise.all([u.from("lead_match_profiles").select("budget,currency,rooms_min,district,complex_name,payment_type,first_payment,monthly_payment,floor_from,floor_to").eq("lead_id", id).maybeSingle(),
      u.from("lead_history").select("kind,text,author_name,created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(8),
      u.from("calendar").select("event_type,title,start_at,status").eq("lead_id", id).neq("status", "done").order("start_at").limit(5)]);
    return { id: l.id, name: l.name, phone: c.mask.text(l.phone || ""), stage: l.stage, source: l.source, manager: l.manager_name, created: fmtKyiv(l.created_at), next_contact: fmtKyiv(l.next_contact_at),
      request: p || null, notes: c.mask.text(short(l.notes, 1500)), planned: (ev || []).map((e: any) => ({ type: e.event_type, title: e.title, at: fmtKyiv(e.start_at) })),
      history: (h || []).map((x: any) => ({ at: fmtKyiv(x.created_at), who: x.author_name, text: c.mask.text(short(x.text, 220)) })) };
  }
  if (name === "my_agenda") {
    const days = Math.min(Math.max(Number(a.days) || 1, 1), 14); const now = new Date(); const p = kyivParts(now);
    const end = kyivToIso(`${p.year}-${p.month}-${p.day} 23:59`)!; const endD = new Date(new Date(end).getTime() + (days - 1) * 86400000).toISOString();
    const from = new Date(now.getTime() - 14 * 86400000).toISOString();
    const [{ data: ev }, { data: ls }] = await Promise.all([
      u.from("calendar").select("event_type,title,start_at,status,client_name,lead_id").ilike("manager_email", c.me).neq("status", "done").gte("start_at", from).lte("start_at", endD).order("start_at").limit(40),
      u.from("leads").select("id,name,stage,next_contact_at").ilike("manager_email", c.me).not("next_contact_at", "is", null).gte("next_contact_at", from).lte("next_contact_at", endD).not("stage", "in", '("Сделка","Отказ")').order("next_contact_at").limit(40)]);
    const nowIso = now.toISOString();
    return { now: fmtKyiv(nowIso), events: (ev || []).map((e: any) => ({ type: e.event_type, title: e.title, client: e.client_name, client_id: e.lead_id, at: fmtKyiv(e.start_at), overdue: e.start_at < nowIso })),
      next_contacts: (ls || []).map((l: any) => ({ client_id: l.id, client: l.name, stage: l.stage, at: fmtKyiv(l.next_contact_at), overdue: l.next_contact_at < nowIso })) };
  }
  if (name === "match_newbuilds") {
    const over: any = { with_bare: true }; for (const k of ["first", "monthly", "budget", "rooms", "district", "floor_from", "floor_to"]) if (a[k] != null && a[k] !== "") over[k] = a[k];
    const { data, error } = await u.rpc("nb_match_lead", { p_lead: Number(a.client_id), p_over: over, p_limit: 12 }); if (error) return { error: error.message };
    if (!data?.length) return { found: 0, hint: "Нет подходящих: нужен хотя бы первый взнос, платёж или бюджет (или рассрочка + район/комнаты)." };
    return { found: data.length, units: data.map((x: any) => ({ complex: x.complex, district: x.district, no: x.unit_no, section: x.section, floor: x.floor, rooms: x.rooms, area: x.area, price: x.price_full, price_installment: x.price_inst, first_payment: x.first_pay, months: x.months, monthly: x.monthly, renovated: x.renovated })),
      note: "Отправить подборку клиенту менеджер может из карточки клиента → «Новостройки под клиента»." };
  }
  // предложения — ничего не меняют, только показываются менеджеру с кнопкой «Да»
  if (name.startsWith("propose_")) {
    const args = c.mask.unmask(a); const pid = `P${Date.now().toString(36)}${c.proposals.length}`;
    if (name === "propose_create_client") { args.phone = args.phone ? normPhone(args.phone) || args.phone : null;
      if (args.phone) { const { data: dup } = await db.rpc("lead_find_by_phone", { p_agency: c.prof.agency_id, p_last9: String(args.phone).replace(/\D/g, "").slice(-9) }); if (dup?.[0]) args.duplicate = { id: dup[0].id, name: dup[0].name }; } }
    if (name !== "propose_create_client") { const id = Number(args.id || args.client_id); const { data: l } = await u.from("leads").select("id,name").eq("id", id).maybeSingle(); if (!l) return { error: "Клиент не найден или нет доступа" }; args.client_name = l.name; }
    const kind = name.replace("propose_", ""); c.proposals.push({ id: pid, kind, args });
    return { ok: true, proposal_id: pid, status: "Показано менеджеру — ждёт подтверждения. Не говори, что уже сделано.", ...(args.duplicate ? { warning: `Клиент с этим телефоном уже есть: ${args.duplicate.name} (id ${args.duplicate.id})` } : {}) };
  }
  return { error: "нет такого инструмента" };
}

// ---------- вызов модели ----------
// ChatGPT через Make: у модуля нет «инструментов», поэтому просим ответ строго в JSON {say, calls}
async function callMake(model: string, system: string, msgs: any[]) {
  const st = Object.fromEntries(((await db.from("crm_private_settings").select("key,value").in("key", ["make_ai_url", "make_ai_secret"])).data || []).map((r: any) => [r.key, r.value]));
  if (!st.make_ai_url) throw new Error("Сценарий Make для помощника не настроен");
  const names = new Map<string, string>();
  const lines = msgs.map((m: any) => {
    if (m.role === "user") return `Менеджер: ${m.content}`;
    if (m.role === "assistant") { (m.tool_calls || []).forEach((x: any) => names.set(x.id, x.function.name));
      return m.tool_calls?.length ? `Помощник вызвал: ${m.tool_calls.map((x: any) => `${x.function.name}(${x.function.arguments})`).join("; ")}` : `Помощник: ${m.content}`; }
    if (m.role === "tool") return `Результат ${names.get(m.tool_call_id) || "инструмента"}: ${m.content}`;
    return ""; }).join("\n");
  const prompt = `${system}

ИНСТРУМЕНТЫ (вызываются через поле calls):
${TOOLS.map((t) => `- ${t.name}: ${t.description} Параметры: ${JSON.stringify(t.parameters.properties)}`).join("\n")}

ФОРМАТ ОТВЕТА — строго ОДИН JSON-объект, без markdown и пояснений вокруг:
{"say": "текст для менеджера", "calls": [{"tool": "имя_инструмента", "args": {...}}]}
Нужны данные или действие — заполни calls (say может быть пустым). Получил результаты и всё готово — calls: [] и ответ в say.

ДИАЛОГ:
${lines}

Твой JSON:`;
  const r = await fetch(st.make_ai_url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: st.make_ai_secret, model, prompt }) });
  const t = (await r.text()).trim();
  if (!r.ok || !t || /^accepted$/i.test(t)) throw new Error(r.status === 429 ? "Make: слишком много запросов, подождите минуту" : `Make не ответил (${r.status}): ${t.slice(0, 160)}`);
  let j: any = null; const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { j = JSON.parse(t.slice(a, b + 1)); } catch { j = null; } }
  if (!j) return { text: t, calls: [], raw: { role: "assistant", content: t } };
  const calls = (Array.isArray(j.calls) ? j.calls : []).filter((c: any) => c && TOOLS.some((x) => x.name === (c.tool || c.name)))
    .map((c: any, i: number) => ({ id: `mk_${Date.now()}_${i}`, name: c.tool || c.name, args: c.args || c.arguments || {} }));
  const text = String(j.say ?? j.reply ?? "");
  return { text, calls, raw: { role: "assistant", content: text, tool_calls: calls.map((x: any) => ({ id: x.id, type: "function", function: { name: x.name, arguments: JSON.stringify(x.args) } })) } };
}
// содержимое сообщения: строка или части [{type:"text",text},{type:"image",data:"data:image/…;base64,…"}]
const textOf = (c: any) => typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x?.type === "text").map((x: any) => x.text).join("\n") : "";
function toOpenAI(c: any) {
  if (!Array.isArray(c)) return c;
  if (!c.some((x: any) => x?.type === "image")) return textOf(c);
  return c.map((x: any) => x.type === "image" ? { type: "image_url", image_url: { url: x.data } } : { type: "text", text: x.text || "" });
}
function toAnthropic(c: any) {
  if (!Array.isArray(c)) return c || "…";
  return c.map((x: any) => { if (x.type !== "image") return { type: "text", text: x.text || "…" };
    const m = String(x.data || "").match(/^data:([^;]+);base64,(.+)$/); return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : { type: "text", text: "[картинка]" }; });
}
// модель не умеет инструменты — повторяем запрос без них (обычный чат)
const NO_TOOLS_ERR = /tool|function.?call|not support.*(tool|function)|does not support/i;
async function callModel(pid: string, key: string, model: string, system: string, msgs0: any[], opt: { tools: boolean; base?: string | null } = { tools: true }) {
  const useTools = opt.tools && !PROV[pid]?.noTools;
  if (pid === "make") return callMake(model, system, msgs0.map((m) => ({ ...m, content: textOf(m.content) || m.content })));
  const msgs = msgs0.map((m) => m.role === "user" ? { ...m, content: toOpenAI(m.content) } : m);
  if (pid === "vercel") {
    const st = Object.fromEntries(((await db.from("crm_private_settings").select("key,value").in("key", ["vercel_ai_url", "vercel_ai_secret"])).data || []).map((r: any) => [r.key, r.value]));
    const r = await fetch(st.vercel_ai_url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret: st.vercel_ai_secret, model, messages: [{ role: "system", content: system }, ...msgs], ...(useTools ? { tools: TOOLS.map((t) => ({ type: "function", function: t })) } : {}) }) });
    const t = await r.text();
    if (!r.ok) throw new Error(/customer_verification_required/.test(t) ? "Vercel просит один раз привязать карту, чтобы включить бесплатные $5 в месяц (деньги не списываются): Vercel → AI Gateway → Add credit card"
      : r.status === 429 ? "Бесплатный лимит Vercel на сейчас исчерпан — подождите минуту" : /free|tier|not available/i.test(t) ? `Эта модель не входит в бесплатный тариф Vercel — выберите другую в настройках помощника (${t.slice(0, 120)})` : `Vercel AI: ошибка ${r.status}: ${t.slice(0, 200)}`);
    const m = JSON.parse(t).choices?.[0]?.message || {};
    return { text: m.content || "", calls: (m.tool_calls || []).map((x: any, i: number) => ({ id: x.id || `call_${i}_${Date.now()}`, name: x.function?.name, args: (() => { try { return JSON.parse(x.function?.arguments || "{}"); } catch { return {}; } })() })), raw: m };
  }
  const p = provOf(pid, opt.base);
  if (p.kind === "openai") {
    const send = (tools: boolean) => fetch(`${p.base}/chat/completions`, { method: "POST", headers: hdr(p, key), body: JSON.stringify({ model, messages: [{ role: "system", content: system }, ...msgs], ...(tools ? { tools: TOOLS.map((t) => ({ type: "function", function: t })), tool_choice: "auto" } : {}) }) });
    let r = await send(useTools); let t = await r.text();
    if (!r.ok && useTools && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 429 && NO_TOOLS_ERR.test(t)) { r = await send(false); t = await r.text(); }
    if (!r.ok) throw new Error(r.status === 429 ? "Лимит запросов у провайдера исчерпан (429). Подождите или проверьте баланс/бесплатные токены." : r.status === 401 ? "Ключ больше не работает (401)" : r.status === 402 ? "У сервиса закончился баланс (402) — пополните баланс API" : /image|vision|multimodal/i.test(t) && msgs.some((m: any) => Array.isArray(m.content)) ? "Эта модель не принимает фото — выберите модель с поддержкой картинок или отправьте текстом" : `Ошибка модели ${r.status}: ${t.slice(0, 200)}`);
    const j = JSON.parse(t); const m = j.choices?.[0]?.message || {};
    let text = m.content || "";
    if (Array.isArray(j.citations) && j.citations.length) text += "\n\nИсточники:\n" + j.citations.slice(0, 8).map((u: string, i: number) => `${i + 1}. ${u}`).join("\n");
    return { text, calls: (m.tool_calls || []).map((x: any, i: number) => ({ id: x.id || `call_${i}_${Date.now()}`, name: x.function?.name, args: (() => { try { return JSON.parse(x.function?.arguments || "{}"); } catch { return {}; } })() })), raw: m };
  }
  // Anthropic: переводим формат сообщений
  const am: any[] = [];
  for (const m of msgs0) {
    if (m.role === "tool") { const last = am[am.length - 1]; const block = { type: "tool_result", tool_use_id: m.tool_call_id, content: m.content };
      if (last && last.role === "user" && Array.isArray(last.content) && last.content[0]?.type === "tool_result") last.content.push(block); else am.push({ role: "user", content: [block] }); continue; }
    if (m.role === "assistant" && m.tool_calls?.length) { am.push({ role: "assistant", content: [...(m.content ? [{ type: "text", text: m.content }] : []), ...m.tool_calls.map((x: any) => ({ type: "tool_use", id: x.id, name: x.function.name, input: JSON.parse(x.function.arguments || "{}") }))] }); continue; }
    am.push({ role: m.role, content: m.role === "user" ? toAnthropic(m.content) : (m.content || "…") });
  }
  const r = await fetch(`${p.base}/messages`, { method: "POST", headers: hdr(p, key), body: JSON.stringify({ model, max_tokens: 4000, system, messages: am, ...(useTools ? { tools: TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}) }) });
  const t = await r.text(); if (!r.ok) throw new Error(r.status === 429 ? "Лимит запросов у провайдера исчерпан (429)" : r.status === 401 ? "Ключ больше не работает (401)" : /credit balance/i.test(t) ? "На балансе Anthropic API нет средств — пополните в console.anthropic.com (подписка Claude Pro сюда не входит)" : `Ошибка модели ${r.status}: ${t.slice(0, 200)}`);
  const j = JSON.parse(t); const content = j.content || [];
  const calls = content.filter((b: any) => b.type === "tool_use").map((b: any) => ({ id: b.id, name: b.name, args: b.input || {} }));
  const text = content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
  return { text, calls, raw: { role: "assistant", content: text, tool_calls: calls.map((x: any) => ({ id: x.id, type: "function", function: { name: x.name, arguments: JSON.stringify(x.args) } })) } };
}

// ---------- выполнение подтверждённого предложения (от имени менеджера) ----------
async function exec(pr: any, c: Ctx) {
  const u = c.user; const a = pr?.args || {}; const who = c.prof.full_name || c.me;
  const hist = (lead_id: number, text: string) => u.from("lead_history").insert({ agency_id: c.prof.agency_id, lead_id, kind: "event", text, author_name: who, author_email: c.me });
  const addEvent = async (lead_id: number, client: string, type: string, at: string, title?: string) => {
    const iso = kyivToIso(at); if (!iso) return null;
    const { error } = await u.from("calendar").insert({ title: title || `${type} — ${client}`, event_type: EV_TYPES.includes(type) ? type : "Задача", lead_id, start_at: iso, end_at: new Date(new Date(iso).getTime() + 3600000).toISOString(),
      reminder_before: 60, manager_name: who, manager_email: c.me, status: "planned", client_name: client, sound: "classic", created_by: c.prof.id });
    if (error) throw new Error(error.message); return iso; };
  const profileUpsert = async (lead_id: number, f: any) => { const row: any = { lead_id, agency_id: c.prof.agency_id, updated_by: c.me, updated_at: new Date().toISOString() };
    for (const [k, v] of Object.entries(f)) if (v != null && v !== "") row[k] = v; if (Object.keys(row).length <= 4) return;
    const { error } = await u.from("lead_match_profiles").upsert(row, { onConflict: "lead_id" }); if (error) throw new Error(error.message); };
  if (pr.kind === "create_client") {
    const phone = a.phone ? normPhone(a.phone) : null;
    const notes = `Ответственный менеджер: ${who}\n${a.request ? `Запрос: ${a.request}\n` : ""}(создано через AI-помощника)`;
    const nextIso = a.next_at ? kyivToIso(a.next_at) : null;
    const { data: l, error } = await u.from("leads").insert({ agency_id: c.prof.agency_id, name: String(a.name || "Без имени").slice(0, 120), phone, source: "AI-помощник", stage: "Новый Лид", notes, manager_id: c.prof.id, manager_name: c.prof.full_name || null, manager_email: c.me, next_contact_at: nextIso }).select("id,name").maybeSingle();
    if (error || !l) throw new Error(error?.message || "Клиент не создан");
    await profileUpsert(l.id, { budget: a.budget, currency: a.currency || (a.budget ? "USD" : null), rooms_min: a.rooms, rooms_max: a.rooms, district: a.district, payment_type: a.payment, filled_from: "assistant" });
    if (nextIso) await addEvent(l.id, l.name, a.next_type || "Звонок", a.next_at, a.next_title);
    await hist(l.id, `🤖 Клиент создан AI-помощником${a.request ? `: ${a.request}` : ""}`);
    return { ok: true, lead_id: l.id, text: `Клиент «${l.name}» создан` };
  }
  if (pr.kind === "update_client") {
    const id = Number(a.id); const { data: l } = await u.from("leads").select("id,name,notes").eq("id", id).maybeSingle(); if (!l) throw new Error("Клиент не найден или нет доступа");
    const upd: any = { updated_at: new Date().toISOString() }; const done: string[] = [];
    if (a.stage && STAGES.includes(a.stage)) { upd.stage = a.stage; done.push(`этап: ${a.stage}`); }
    if (a.note) { upd.notes = `${l.notes || ""}\n${a.note}`.trim(); done.push("заметка"); }
    if (a.next_at) { const iso = kyivToIso(a.next_at); if (iso) { upd.next_contact_at = iso; done.push(`след. контакт: ${a.next_at}`); } }
    const { error } = await u.from("leads").update(upd).eq("id", id); if (error) throw new Error(error.message);
    if (a.budget) { await profileUpsert(id, { budget: a.budget, currency: a.currency || "USD" }); done.push(`бюджет: ${a.budget} ${a.currency || "USD"}`); }
    if (a.next_at && a.next_type) await addEvent(id, l.name, a.next_type, a.next_at, a.next_title);
    await hist(id, `🤖 AI-помощник: ${done.join("; ")}${a.note ? ` — ${a.note}` : ""}`);
    return { ok: true, lead_id: id, text: `«${l.name}»: ${done.join("; ") || "без изменений"}` };
  }
  if (pr.kind === "event") {
    const id = Number(a.client_id); const { data: l } = await u.from("leads").select("id,name,next_contact_at").eq("id", id).maybeSingle(); if (!l) throw new Error("Клиент не найден или нет доступа");
    const iso = await addEvent(id, l.name, a.type, a.at, a.title); if (!iso) throw new Error("Не понял дату");
    if (!l.next_contact_at || new Date(l.next_contact_at) < new Date() || iso < l.next_contact_at) await u.from("leads").update({ next_contact_at: iso, updated_at: new Date().toISOString() }).eq("id", id);
    await hist(id, `🤖 ${a.type}: ${a.at}${a.title ? ` — ${a.title}` : ""}`);
    return { ok: true, lead_id: id, text: `${a.type} с «${l.name}» — ${a.at}` };
  }
  throw new Error("Неизвестное действие");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const b = await req.json().catch(() => null); if (!b) return json({ ok: false, error: "нужен JSON" }, 400);
  const auth = req.headers.get("Authorization") || "";
  const user = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: meRaw } = await user.rpc("crm_my_email"); const me = String(meRaw || "").toLowerCase();
  if (!me) return json({ ok: false, error: "Нужно войти в CRM" }, 401);
  const { data: prof } = await db.from("users").select("id,agency_id,full_name,email,role").ilike("email", me).maybeSingle();
  if (!prof) return json({ ok: false, error: "Сотрудник не найден" }, 403);
  const row = (await db.from("ai_assistant_keys").select("*").eq("user_email", me).maybeSingle()).data;
  const log = (kind: string, text: string, lead_id?: number) => db.from("ai_assistant_log").insert({ agency_id: prof.agency_id, user_email: me, kind, text: text.slice(0, 2000), lead_id: lead_id ?? null });
  const providers = Object.entries(PROV).map(([id, p]) => ({ id, label: p.label }));

  try {
    if (b.action === "status") { const lim = row ? await limitsFor(row.provider) : null; const u = row ? await usageToday(me) : null;
      return json({ ok: true, usage: lim ? { questions: u!.questions, requests: u!.requests, q_day: lim.q_day, r_day: lim.r_day } : null, is_admin: isAdminRole(prof.role), providers, connected: !!row, provider: row?.provider || null, provider_label: row ? (row.provider === "custom" && row.base_url ? `${PROV.custom.label.split(" (")[0]}: ${row.base_url.replace(/^https?:\/\//, "").split("/")[0]}` : PROV[row.provider]?.label) : null, model: row?.model || null, base_url: row?.base_url || null, crm_tools: row ? row.crm_tools !== false : true, paid: row ? !!PROV[row.provider]?.paid : false, key_hint: row?.key_hint || null, hide_phones: row ? row.hide_phones : true, last_ok_at: row?.last_ok_at || null, last_error: row?.last_error || null }); }
    if (b.action === "team_usage") { // сводка по команде — только директор / тех
      if (!isAdminRole(prof.role)) return json({ ok: false, error: "Только для директора" }, 403);
      const day = kyivDay(); const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
      const [{ data: us }, { data: ks }, { data: ppl }] = await Promise.all([
        db.from("ai_assistant_usage").select("user_email,day,questions,requests,blocked,provider").eq("agency_id", prof.agency_id).gte("day", since),
        db.from("ai_assistant_keys").select("user_email,provider,model").eq("agency_id", prof.agency_id),
        db.from("users").select("email,full_name").eq("agency_id", prof.agency_id)]);
      const name = new Map((ppl || []).map((x: any) => [String(x.email || "").toLowerCase(), x.full_name]));
      const emails = new Set([...(ks || []).map((k: any) => k.user_email), ...(us || []).map((x: any) => x.user_email)]);
      const rows = [...emails].map((e) => { const mine = (us || []).filter((x: any) => x.user_email === e); const t = mine.find((x: any) => x.day === day); const k = (ks || []).find((x: any) => x.user_email === e);
        return { email: e, name: name.get(e) || e, provider: k ? PROV[k.provider]?.label || k.provider : "не подключён", today_q: t?.questions || 0, today_r: t?.requests || 0, blocked: t?.blocked || 0, week_q: mine.reduce((a: number, x: any) => a + x.questions, 0) }; })
        .sort((a, b) => b.today_q - a.today_q || b.week_q - a.week_q);
      return json({ ok: true, day, rows });
    }
    if (b.action === "save_key") {
      const pid = String(b.provider || ""); if (!PROV[pid]) return json({ ok: false, error: "Выберите сервис" });
      const base = pid === "custom" ? String(b.base_url || "").trim().replace(/\/+$/, "").replace(/\/chat\/completions$/, "") : null;
      // свой сервер (например, Ollama / LM Studio через туннель) может работать без ключа
      const key = pid === "make" || pid === "vercel" ? `${pid}-agency` : String(b.key || "").trim() || (pid === "custom" ? "none" : "");
      if (pid !== "make" && pid !== "vercel" && pid !== "custom" && key.length < 20) return json({ ok: false, error: "Ключ слишком короткий — скопируйте его целиком" });
      let lm = await listModels(pid, key, base);
      const typed = String(b.model || "").trim().slice(0, 120);
      if (!lm.ok && pid === "custom" && typed && /^https?:\/\//.test(base || "")) { // нет списка моделей — проверяем вписанную модель коротким запросом
        const t = await fetch(`${base}/chat/completions`, { method: "POST", headers: hdr(provOf(pid, base), key), body: JSON.stringify({ model: typed, messages: [{ role: "user", content: "ok" }], max_tokens: 1 }) }).catch(() => null);
        lm = t && t.ok ? { ok: true, models: [typed] } : { ok: false, models: [], error: t ? `Сервис ответил ошибкой ${t.status}: ${(await t.text()).slice(0, 160)}` : "Сервис не отвечает по этому адресу" }; }
      if (!lm.ok) return json({ ok: false, error: lm.error });
      const model = typed && (lm.models.includes(typed) || pid === "custom" || pid === "openrouter") ? typed : pickModel(pid, lm.models);
      if (!model) return json({ ok: false, error: "У этого ключа нет доступных моделей" });
      await db.from("ai_assistant_keys").upsert({ user_email: me, user_id: prof.id, agency_id: prof.agency_id, provider: pid, model, key_enc: await enc(key), base_url: base, key_hint: pid === "make" ? "тариф Make агентства" : pid === "vercel" ? "бесплатные $5/мес Vercel" : key === "none" ? "без ключа" : `${key.slice(0, 6)}…${key.slice(-4)}`, hide_phones: b.hide_phones !== false, updated_at: new Date().toISOString(), last_ok_at: new Date().toISOString(), last_error: null }, { onConflict: "user_email" });
      await log("action", `Подключён ${PROV[pid].label}, модель ${model}`);
      return json({ ok: true, provider: pid, model, models: lm.models.slice(0, 200) });
    }
    if (b.action === "models") { if (!row) return json({ ok: false, error: "Помощник не подключён" }); const lm = await listModels(row.provider, await dec(row.key_enc), row.base_url); return json({ ok: lm.ok, models: lm.models.slice(0, 300), error: lm.error }); }
    if (b.action === "settings") { if (!row) return json({ ok: false, error: "Помощник не подключён" });
      const upd: any = { updated_at: new Date().toISOString() }; if (typeof b.hide_phones === "boolean") upd.hide_phones = b.hide_phones; if (typeof b.crm_tools === "boolean") upd.crm_tools = b.crm_tools; if (b.model) upd.model = String(b.model).slice(0, 120);
      await db.from("ai_assistant_keys").update(upd).eq("user_email", me); return json({ ok: true }); }
    if (b.action === "disconnect") { await db.from("ai_assistant_keys").delete().eq("user_email", me); await log("action", "Помощник отключён"); return json({ ok: true }); }

    const ctx: Ctx = { user, me, prof, mask: new Masker(row ? row.hide_phones : true), proposals: [] };
    if (b.action === "exec") { const r = await exec(b.proposal, ctx); await log("action", r.text, r.lead_id); return json(r); }

    if (b.action === "chat") {
      if (!row) return json({ ok: false, error: "Подключите свой ChatGPT (или другой сервис) в настройках помощника" });
      const lim = await limitsFor(row.provider); const u0 = await usageToday(me);
      if (u0.questions >= lim.q_day || u0.requests >= lim.r_day) { await db.rpc("ai_usage_bump", { p_email: me, p_day: kyivDay(), p_agency: prof.agency_id, p_provider: row.provider, p_q: 0, p_r: 0, p_b: 1 });
        return json({ ok: false, limit: true, error: `Дневной лимит помощника исчерпан (${u0.questions} из ${lim.q_day} вопросов). Завтра снова заработает; срочное — сделайте вручную в карточке клиента.` }); }
      const { count: lastMin } = await db.from("ai_assistant_log").select("id", { count: "exact", head: true }).eq("user_email", me).eq("kind", "chat").gte("created_at", new Date(Date.now() - 60000).toISOString());
      if ((lastMin || 0) >= lim.q_min) return json({ ok: false, limit: true, error: "Слишком часто — подождите минуту и спросите снова" });
      const key = await dec(row.key_enc); const p = kyivParts();
      const uk = b.lang === "uk"; const crm = typeof b.crm === "boolean" ? b.crm : row.crm_tools !== false;
      const paid = !!PROV[row.provider]?.paid;
      const system = `Ты — полноценный ИИ-ассистент (как ChatGPT, Claude или Gemini) для сотрудника агентства недвижимости Pride (Одесса, Украина). Сотрудник: ${prof.full_name || me}.
Сейчас ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}, ${p.weekday} (время Киева). Отвечай на языке собеседника${uk ? " (по умолчанию — по-украински)" : ""}.
Помогай с ЛЮБЫМИ задачами, не только с CRM: отвечай на вопросы, пиши и редактируй тексты (объявления, посты, письма, сообщения клиентам, сценарии звонков), переводи, считай (ипотека, рассрочка, комиссии, площади), объясняй законы и процедуры, разбирай фото и документы, советуй, как вести переговоры. Пиши так подробно, как нужно для задачи; используй markdown: заголовки, списки, **жирный**, таблицы.${crm ? `
У тебя есть доступ к CRM агентства через инструменты — используй их, когда вопрос касается клиентов, дел, календаря или подбора новостроек.
Правила для CRM:
- Данные о клиентах бери ТОЛЬКО из инструментов, ничего не выдумывай. Клиента по имени сначала ищи через find_clients; если нашлось несколько — спроси, какой.
- Любое изменение (создать клиента, сменить этап, бюджет, заметку, следующий контакт, запланировать звонок/встречу/показ/задачу) — только через propose_*. Сотрудник подтвердит кнопкой. Никогда не пиши, что уже сделал — пиши «Подтвердите».
- Ничего не удаляй. Даты передавай как 'YYYY-MM-DD HH:MM' по Киеву («завтра в 11» → дата завтра 11:00; «в пятницу» — ближайшая пятница; время не названо — 10:00).
- Валюта по умолчанию — доллары. «70 тысяч» = 70000. Этапы: ${STAGES.join(", ")}.
- Телефоны могут быть скрыты метками вида [ТЕЛ1] — используй метку как есть, это нормально.
- Для подбора квартир в новостройках — match_newbuilds; покажи 3–5 лучших вариантов кратко: ЖК, комнаты, м², этаж, цена, ПВ и платёж.` : `
Доступ к CRM сейчас выключен сотрудником: данных о клиентах у тебя нет — не выдумывай их; если нужно, попроси вставить текст или включить «CRM» в чате.`}`;
      const maxLen = paid ? 60000 : 12000; const nImg = row.provider === "make" ? 0 : 4;
      const cleanContent = (c: any) => {
        if (!Array.isArray(c)) return ctx.mask.text(String(c || "").slice(0, maxLen));
        let imgs = 0; const parts = c.filter((x: any) => x && (x.type === "text" || (x.type === "image" && /^data:image\/(png|jpe?g|webp|gif);base64,/.test(String(x.data || "")) && String(x.data).length < 4_500_000 && imgs++ < nImg)))
          .map((x: any) => x.type === "text" ? { type: "text", text: ctx.mask.text(String(x.text || "").slice(0, maxLen)) } : { type: "image", data: x.data });
        return parts.length ? parts : "";
      };
      const raw = (Array.isArray(b.messages) ? b.messages : []).slice(row.provider === "github" ? -6 : paid ? -30 : -16).filter((m: any) => m && (m.role === "user" || m.role === "assistant") && m.content);
      // картинки отправляем только в последних двух сообщениях — так дешевле и быстрее
      const hist = raw.map((m: any, i: number) => { const c = cleanContent(m.content); const old = i < raw.length - 2;
        return { role: m.role, content: Array.isArray(c) && (old || m.role !== "user") ? (textOf(c) + (c.some((x: any) => x.type === "image") ? " [фото]" : "")) : c }; }).filter((m: any) => m.content && (typeof m.content !== "string" || m.content.trim()));
      if (!hist.length || hist[hist.length - 1].role !== "user") return json({ ok: false, error: "Пустое сообщение" });
      const msgs: any[] = [...hist]; let reply = ""; let reqs = 0; const steps = Math.max(2, Math.min(Number(lim.steps) || 6, 6));
      try {
      for (let i = 0; i < steps; i++) {
        reqs++; const r = await callModel(row.provider, key, String(b.model || row.model), system, msgs, { tools: crm, base: row.base_url });
        if (!r.calls.length) { reply = r.text; break; }
        msgs.push(row.provider === "anthropic" || row.provider === "make" ? r.raw : { role: "assistant", content: r.text || null, tool_calls: r.raw.tool_calls });
        for (const call of r.calls) { const out = await runTool(call.name, call.args || {}, ctx).catch((e) => ({ error: (e as Error).message }));
          msgs.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out).slice(0, row.provider === "github" ? 3500 : 12000) }); }
        if (i === steps - 1) reply = r.text || (ctx.proposals.length ? "Готово — проверьте предложения ниже." : "Запрос получился слишком длинным — уточните, пожалуйста, одним коротким вопросом.");
      }
      } finally { await db.rpc("ai_usage_bump", { p_email: me, p_day: kyivDay(), p_agency: prof.agency_id, p_provider: row.provider, p_q: 1, p_r: reqs, p_b: 0 }); }
      await db.from("ai_assistant_keys").update({ last_ok_at: new Date().toISOString(), last_error: null }).eq("user_email", me);
      await log("chat", `${textOf(hist[hist.length - 1].content).slice(0, 300)} → ${reply.slice(0, 300)}`);
      return json({ ok: true, model: String(b.model || row.model), reply: ctx.mask.unmask(reply), proposals: ctx.proposals, usage: { questions: u0.questions + 1, requests: u0.requests + reqs, q_day: lim.q_day, r_day: lim.r_day } });
    }
    return json({ ok: false, error: "неизвестное действие" }, 400);
  } catch (e) {
    const msg = (e as Error).message || String(e);
    if (row && b.action === "chat") await db.from("ai_assistant_keys").update({ last_error: msg.slice(0, 300) }).eq("user_email", me);
    await log("error", msg);
    return json({ ok: false, error: msg });
  }
});

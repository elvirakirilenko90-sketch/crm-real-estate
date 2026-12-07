// mgr-bot v3 (07.12.2026; v3: кнопка открывает CRM внутри Telegram (Mini App) сразу в нужной карточке и входит без пароля;
//   v2: сам подключает webhook после появления токена) — Telegram-бот менеджеров: уведомления со звуком о новых лидах, автоподборе и событиях календаря.
// Секрет: MGR_BOT_TOKEN (Supabase → Edge Functions → Secrets; токен вводит владелец, в коде/чате его нет).
// Вызовы:
//   POST от Telegram (webhook, заголовок X-Telegram-Bot-Api-Secret-Token = crm_private_settings.mgr_bot_webhook_secret):
//        /start → кнопка «Поделиться номером» → менеджер найден в users по телефону → mgr_tg_links; /stop — отключить.
//   POST {action:"setup"} + x-cron-secret — подключить webhook и команды бота.
//   POST {action:"send"}  + x-cron-secret — каждую минуту (pg_cron): напоминания календаря → очередь, отправка очереди mgr_tg_outbox.
//   POST {action:"webapp_login", init} (из CRM, открытой в Telegram) — проверка подписи Telegram → одноразовый вход менеджера.
// Очередь наполняют триггеры БД (mgr_tg_on_lead / _on_matching / _on_object_match / _on_calendar).
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get("MGR_BOT_TOKEN") || "";
const CRM = "https://crm-real-estate-qcco.vercel.app/";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 1), { status: s, headers: { "Content-Type": "application/json; charset=utf-8" } });
const setting = async (k: string) => (await db.from("crm_private_settings").select("value").eq("key", k).maybeSingle()).data?.value || "";
const tg = (m: string, body: unknown) => fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  .then((r) => r.json()).catch((e) => ({ ok: false, description: String(e) }));
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const openBtn = { inline_keyboard: [[{ text: "Відкрити CRM", web_app: { url: CRM } }]] };
// кнопка под уведомлением: CRM открывается внутри Telegram сразу в нужном месте (?go=lead:123 / event:45)
const goOf = (r: any) => { const ev = String(r.dedupe || "").match(/^(?:event|reminder):(\d+)/);
  return ev ? `event:${ev[1]}` : r.lead_id ? `lead:${r.lead_id}` : ""; };
const btnFor = (r: any) => { const go = goOf(r);
  return { inline_keyboard: [[{ text: go.startsWith("event") ? "Відкрити подію в CRM" : go ? "Відкрити клієнта в CRM" : "Відкрити CRM", web_app: { url: go ? `${CRM}?go=${go}` : CRM } }]] }; };
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST,OPTIONS" };

// Вход в CRM из Telegram Mini App: проверяем подпись initData ключом бота (алгоритм Telegram), находим менеджера по привязке
// и выдаём одноразовую ссылку входа (magic link, token_hash) — CRM обменивает её на сессию. Пароль не нужен и не передаётся.
async function hmac(key: ArrayBuffer | Uint8Array, data: string) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data)));
}
async function webappLogin(init: string) {
  const p = new URLSearchParams(init); const hash = p.get("hash") || ""; p.delete("hash");
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), TOKEN);
  const calc = [...await hmac(secret, dcs)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (!hash || calc !== hash) return { ok: false, error: "bad signature" };
  if (Date.now() / 1000 - Number(p.get("auth_date") || 0) > 86400) return { ok: false, error: "expired" };
  const tgId = Number(JSON.parse(p.get("user") || "{}")?.id || 0); if (!tgId) return { ok: false, error: "no user" };
  const { data: link } = await db.from("mgr_tg_links").select("user_id").eq("chat_id", tgId).eq("active", true).maybeSingle();
  if (!link) return { ok: false, error: "not linked" };
  const { data: u } = await db.from("users").select("email, status, access").eq("id", link.user_id).maybeSingle();
  if (!u?.email || u.access === false || u.status === "blocked") return { ok: false, error: "no access" };
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: u.email });
  if (error || !data?.properties?.hashed_token) return { ok: false, error: error?.message || "no link" };
  return { ok: true, token_hash: data.properties.hashed_token, email: u.email };
}

// напоминания старше 15 мин и прочее старше 6 ч не досылаем (например, пока бот не был подключён)
const MAX_AGE: Record<string, number> = { reminder: 15 * 60000 };
const DEFAULT_AGE = 6 * 3600000;

async function linkByContact(msg: any) {
  const c = msg.contact;
  // только свой номер (кнопка «Поделиться номером»), не чужой контакт
  if (!c || c.user_id !== msg.from?.id) return tg("sendMessage", { chat_id: msg.chat.id, text: "Натисніть кнопку «📱 Поділитися номером» нижче — потрібен ваш власний номер." });
  const d = digits(c.phone_number).slice(-9);
  const { data: users } = await db.from("users").select("id, full_name, phone, status");
  const u = (users || []).find((x: any) => d.length === 9 && digits(x.phone).slice(-9) === d && (x.status || "active") === "active");
  if (!u) return tg("sendMessage", { chat_id: msg.chat.id, text: "Не знайшла цей номер серед співробітників CRM. Попросіть адміністратора перевірити телефон у вашому профілі CRM.", reply_markup: { remove_keyboard: true } });
  await db.from("mgr_tg_links").delete().eq("chat_id", msg.chat.id).neq("user_id", u.id); // один Telegram — один сотрудник
  await db.from("mgr_tg_links").upsert({ user_id: u.id, chat_id: msg.chat.id, tg_username: msg.from?.username || null, linked_at: new Date().toISOString(), active: true }, { onConflict: "user_id" });
  return tg("sendMessage", { chat_id: msg.chat.id, parse_mode: "HTML", reply_markup: { remove_keyboard: true },
    text: `✅ Готово, <b>${String(u.full_name || "").replace(/[<>&]/g, "")}</b>!\nСюди приходитимуть зі звуком:\n• нові ліди, передані вам;\n• автопідбір і нові об'єкти для ваших лідів;\n• нагадування календаря і події, які вам поставили.\n\nНе вимикайте звук у цьому чаті. Вимкнути сповіщення: /stop` });
}

async function onUpdate(up: any) {
  const msg = up.message; if (!msg?.chat || msg.chat.type !== "private") return;
  if (msg.contact) return linkByContact(msg);
  const t = String(msg.text || "").trim();
  if (t === "/stop") {
    await db.from("mgr_tg_links").update({ active: false }).eq("chat_id", msg.chat.id);
    return tg("sendMessage", { chat_id: msg.chat.id, text: "Сповіщення вимкнено. Увімкнути знову: /start" });
  }
  const { data: link } = await db.from("mgr_tg_links").select("user_id").eq("chat_id", msg.chat.id).maybeSingle();
  if (link && t === "/start") { await db.from("mgr_tg_links").update({ active: true }).eq("chat_id", msg.chat.id);
    return tg("sendMessage", { chat_id: msg.chat.id, text: "Сповіщення увімкнено ✅", reply_markup: openBtn }); }
  if (link) return tg("sendMessage", { chat_id: msg.chat.id, text: "Я надсилаю сповіщення з CRM. Працювати з лідами — у CRM.", reply_markup: openBtn });
  return tg("sendMessage", { chat_id: msg.chat.id, text: "Вітаю! Це бот сповіщень CRM агентства Прайд.\nЩоб отримувати сповіщення, натисніть кнопку нижче — бот знайде вас у CRM за номером телефону.",
    reply_markup: { keyboard: [[{ text: "📱 Поділитися номером", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
}

async function sendQueue() {
  await db.rpc("mgr_tg_due_reminders");
  const { data: rows } = await db.from("mgr_tg_outbox").select("*").eq("status", "new").order("created_at").limit(60);
  if (!rows?.length) return { sent: 0 };
  const { data: users } = await db.from("users").select("id, email");
  const { data: links } = await db.from("mgr_tg_links").select("user_id, chat_id").eq("active", true);
  const chatOf = new Map<string, number>();
  for (const l of links || []) { const u = (users || []).find((x: any) => x.id === l.user_id); if (u?.email) chatOf.set(String(u.email).toLowerCase(), l.chat_id); }
  let sent = 0;
  for (const r of rows) {
    const done = (status: string, error: string | null = null) => db.from("mgr_tg_outbox").update({ status, error, sent_at: status === "sent" ? new Date().toISOString() : null }).eq("id", r.id);
    if (Date.now() - Date.parse(r.created_at) > (MAX_AGE[r.kind] ?? DEFAULT_AGE)) { await done("expired"); continue; }
    const chat = chatOf.get(String(r.user_email).toLowerCase());
    if (!chat) { await done("no_chat"); continue; } // менеджер ещё не подключил бота
    // disable_notification:false — сообщение приходит со звуком (звук — по настройкам Telegram у менеджера)
    const res: any = await tg("sendMessage", { chat_id: chat, text: r.body, parse_mode: "HTML", disable_notification: false, disable_web_page_preview: true, reply_markup: btnFor(r) });
    if (res?.ok) { await done("sent"); sent++; }
    else if (res?.error_code === 429) break; // лимит Telegram — остальное в следующую минуту
    else if (res?.error_code === 403) { await db.from("mgr_tg_links").update({ active: false }).eq("chat_id", chat); await done("blocked", res.description); } // менеджер заблокировал бота
    else await done("error", String(res?.description || "ошибка").slice(0, 300));
    await new Promise((x) => setTimeout(x, 60));
  }
  return { sent, checked: rows.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const hook = req.headers.get("x-telegram-bot-api-secret-token");
    if (hook) {
      const s = await setting("mgr_bot_webhook_secret");
      if (!s || hook !== s || !TOKEN) return json({ ok: false }, 403);
      await onUpdate(await req.json().catch(() => ({})));
      return json({ ok: true });
    }
    const body0: any = req.headers.get("x-cron-secret") ? null : await req.clone().json().catch(() => null);
    if (body0?.action === "webapp_login") {
      if (!TOKEN) return new Response(JSON.stringify({ ok: false }), { status: 503, headers: { ...CORS, "Content-Type": "application/json" } });
      const r = await webappLogin(String(body0.init || ""));
      return new Response(JSON.stringify(r), { status: r.ok ? 200 : 403, headers: { ...CORS, "Content-Type": "application/json" } });
    }
    const cron = await setting("feed_sync_secret");
    if (!cron || req.headers.get("x-cron-secret") !== cron) return json({ error: "forbidden" }, 403);
    if (!TOKEN) return json({ ok: false, error: "Нет секрета MGR_BOT_TOKEN в Supabase" });
    const body: any = await req.json().catch(() => ({}));
    // бот подключается сам при первом запуске после того, как владелец добавила MGR_BOT_TOKEN
    if (body.action === "send" && !(await setting("mgr_bot_webhook_secret"))) body.action = "setup";
    if (body.action === "setup") {
      const me: any = await tg("getMe", {}); if (!me?.ok) return json({ ok: false, step: "getMe", telegram: me });
      const s = (await setting("mgr_bot_webhook_secret")) || crypto.randomUUID().replace(/-/g, "");
      const wh: any = await tg("setWebhook", { url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mgr-bot`, secret_token: s, allowed_updates: ["message"], drop_pending_updates: true });
      // секрет сохраняем только после успешного setWebhook — иначе следующий запуск попробует снова
      if (wh?.ok) await db.from("crm_private_settings").upsert({ key: "mgr_bot_webhook_secret", value: s }, { onConflict: "key" });
      await tg("setMyCommands", { commands: [{ command: "start", description: "Підключити / увімкнути сповіщення" }, { command: "stop", description: "Вимкнути сповіщення" }] });
      await tg("setMyDescription", { description: "Сповіщення CRM агентства Прайд: нові ліди, автопідбір, нагадування календаря. Натисніть «Почати» і поділіться номером." });
      // кнопка «CRM» рядом с полем ввода — открыть CRM в Telegram без пароля
      await tg("setChatMenuButton", { menu_button: { type: "web_app", text: "CRM", web_app: { url: CRM } } });
      return json({ ok: !!wh?.ok, bot: me.result.username, webhook: wh });
    }
    if (body.action === "send") return json({ ok: true, ...(await sendQueue()) });
    return json({ error: "action: setup | send" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});

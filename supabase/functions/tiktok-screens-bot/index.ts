// tiktok-screens-bot v6 (08.12.2026; v6: источник лида на выбор — TikTok / Instagram / Facebook: кнопки внизу чата
//   (запоминается для сотрудника, tg_bot_prefs) или слово в подписи к скриншоту («інста», «фб», «тікток») — только для этого скриншота;
// v5.1 (08.12.2026; v5.1: исправлено «0 0988527104» → +988527104 — сначала украинский номер, лишние обрывки по краям отбрасываются; v5: номер ищется и в первом сообщении / на обрезанном скриншоте, больше форматов номера, OCR-путаница букв и цифр, журнал промахов tg_bot_misses; v4 28.11.2026: v4: со скриншота — только имя, логин и сообщения клиента, служебное выбрасывается (extract.ts); дата по умолчанию — сегодня; v3: дата лида задним числом — в подписи «12.10» / «12.10.2025», в тексте «дата 12.10.2025») — Telegram-бот: менеджер присылает скриншот переписки / комментария TikTok
// (или текст) → бесплатное распознавание (Vercel /api/ocr, Tesseract) → если есть телефон или Telegram-@ник →
// лид в lead-inbox (platform "tiktok") → «Нераспределённые лиды». Без платного ИИ.
// Секреты: TIKTOK_BOT_TOKEN — Supabase → Edge Functions → Secrets (ставит владелец, в код и БД не попадает).
// crm_private_settings: tg_leads_webhook_secret — сверка заголовка X-Telegram-Bot-Api-Secret-Token;
//                       tg_leads_setup_key — разовый ключ для ?a=setup (удаляется после установки вебхука).
// Доступ: только сотрудники из users (поле telegram = @ник отправителя).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { extract, type Line } from "./extract.ts";
const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get("TIKTOK_BOT_TOKEN") || "";
const OCR_URL = "https://crm-real-estate-qcco.vercel.app/api/ocr";
const AG = 1;
const setting = async (k: string) => (await db.from("crm_private_settings").select("value").eq("key", k).maybeSingle()).data?.value || "";
const tg = (method: string, body: unknown) => fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
// v6: площадки (источник в CRM задаёт lead-inbox: «Тик-Ток рабочий» / «Инстаграм рабочий» / «Фейсбук рабочий»)
const PLAT: Record<string, { name: string; btn: string; src: string }> = {
  tiktok: { name: "TikTok", btn: "🎵 TikTok", src: "Тик-Ток рабочий" },
  instagram: { name: "Instagram", btn: "📸 Instagram", src: "Инстаграм рабочий" },
  facebook: { name: "Facebook", btn: "📘 Facebook", src: "Фейсбук рабочий" },
};
const KB = { keyboard: [[{ text: PLAT.tiktok.btn }, { text: PLAT.instagram.btn }, { text: PLAT.facebook.btn }]], resize_keyboard: true, is_persistent: true, input_field_placeholder: "Скриншот або текст заявки" };
// слово-площадка в подписи/тексте: «інста», «инстаграм», «ig», «фб», «facebook», «тікток», «tt»
const PLAT_RE: [RegExp, string][] = [
  [/(?<![\p{L}\d])(інст\p{L}*|инст\p{L}*|insta\p{L}*|ig)(?![\p{L}\d])/giu, "instagram"],
  [/(?<![\p{L}\d])(фейсбук\p{L}*|фб|facebook|fb)(?![\p{L}\d])/giu, "facebook"],
  [/(?<![\p{L}\d])(т[іи]к-?т[оа]к\p{L}*|tik-?tok|тт|tt)(?![\p{L}\d])/giu, "tiktok"],
];
function platOf(s: string): { plat: string | null; rest: string } {
  for (const [re, p] of PLAT_RE) { re.lastIndex = 0; if (re.test(s)) { re.lastIndex = 0; return { plat: p, rest: s.replace(re, " ").replace(/\s{2,}/g, " ").trim() }; } }
  return { plat: null, rest: s };
}
const say = (chat: number, text: string, reply?: number, kb = false) => tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true, ...(reply ? { reply_parameters: { message_id: reply, allow_sending_without_reply: true } } : {}), ...(kb ? { reply_markup: KB } : {}) });
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));

// --- номера телефонов (v5, 08.12.2026): форматы шире, чем в meta-webhook ---
// 0XXXXXXXXX, 380XXXXXXXXX, +380…, +38 (0XX) XXX-XX-XX, 8 0XX… (старый формат), XX XXX XX XX (без 0, код оператора UA),
// 00… и +… — иностранные. Ищем сначала в каждой строке отдельно (чтобы цифры соседней строки не склеились с номером),
// потом во всём тексте (номер, перенесённый на 2 строки).
const UA_OP = /^(39|50|63|66|67|68|73|89|91|92|93|94|95|96|97|98|99)/;
// v5.1: сначала — украинский номер (в т.ч. если к нему прилип лишний обрывок слева/справа: «0 0988527104» → 0988527104),
// и только потом — иностранный (+… / 00…). Раньше «0 0988527104» читалось как 00… → «+988527104» (ошибка).
function normUa(d: string, plus: boolean): string | null {
  if (d.length === 10 && d.startsWith("0") && UA_OP.test(d.slice(1))) return "+38" + d;
  if (d.length === 12 && d.startsWith("380") && UA_OP.test(d.slice(3))) return "+" + d;
  if (d.length === 11 && d.startsWith("80") && UA_OP.test(d.slice(2))) return "+3" + d;
  if (d.length === 9 && !plus && UA_OP.test(d)) return "+380" + d;
  return null;
}
function normPhone(raw: string): string | null {
  const t = raw.trim(), plus = t.startsWith("+"), d = t.replace(/\D/g, "");
  const ua = normUa(d, plus); if (ua) return ua;
  // лишние группы цифр по краям (обрывки соседних слов/значков): пробуем без первой и/или последней группы
  const g = t.split(/[ \t]+/).filter(Boolean);
  for (let i = 0; i <= Math.min(2, g.length - 1); i++) for (let j = g.length; j >= Math.max(i + 1, g.length - 2); j--) {
    if (i === 0 && j === g.length) continue;
    const s = g.slice(i, j).join(" "), dd = s.replace(/\D/g, ""); if (dd.length < 9) continue;
    const r = normUa(dd, s.startsWith("+")); if (r) return r;
  }
  // украинские номера без кода оператора из списка (городские и т.п.)
  if (d.length === 10 && d.startsWith("0")) return "+38" + d;
  if (d.length === 12 && d.startsWith("380")) return "+" + d;
  // иностранные: только с «+» или «00», 11–13 цифр после кода
  if (plus && d.length >= 11 && d.length <= 13) return "+" + d;
  if (!plus && /^00[1-9]/.test(d) && d.length >= 13 && d.length <= 15) return "+" + d.slice(2);
  return null;
}
function phones(t: string) {
  const re = /(?<!\d)\+?\d[\d \t\-().]{7,24}\d/g, re2 = /(?<!\d)\+?\d[\d\s\-().]{7,24}\d/g;
  const out: string[] = [];
  for (const line of t.split("\n")) for (const m of line.match(re) || []) { const p = normPhone(m); if (p) out.push(p); }
  if (!out.length) for (const m of t.match(re2) || []) { const p = normPhone(m.replace(/\s*\n\s*/g, " ")); if (p) out.push(p); }
  return [...new Set(out)];
}
function tgNick(t: string) {
  const re = /(^|[^\w.@])@([A-Za-z][A-Za-z0-9_]{4,31})(?![\w.@])/g; let m: RegExpExecArray | null;
  while ((m = re.exec(t))) return m[2];
  return null;
}
// OCR путает цифры с похожими буквами: O→0, l/I/|→1, З→3, б→6, B/В→8, S→5, Z→2, g→9.
// Меняем только в «словах», где уже есть ≥2 цифры и почти всё остальное — похожие буквы (обычный текст не трогаем).
const LOOK: Record<string, string> = { O: "0", o: "0", "О": "0", "о": "0", l: "1", I: "1", "|": "1", "З": "3", "з": "3", "б": "6", "Б": "6", B: "8", "В": "8", S: "5", Z: "2", g: "9" };
// кусок, похожий на номер: цифры и похожие буквы (с пробелами, скобками, дефисами), не внутри слова; цифр — не меньше половины
const NUMISH = /(?<![\p{L}\d])\+?\(?[\dOoОоlI|ЗзбБBВSZg][\dOoОоlI|ЗзбБBВSZg \-().]{6,24}[\dOoОоlI|ЗзбБBВSZg](?![\p{L}\d])/gu;
const fixOcr = (t: string) => t.replace(NUMISH, (s) => {
  const core = s.replace(/[^\p{L}\d|]/gu, ""), dig = (core.match(/\d/g) || []).length;
  if (dig < 4 || dig / core.length < 0.5) return s;
  // v5.1: буквы меняем только в «словах», где есть настоящая цифра; одиночная «о»/«О» (обрывок аватарки, предлог) остаётся буквой
  return s.split(/(\s+)/).map((w) => /\d/.test(w) ? [...w].map((c) => LOOK[c] ?? c).join("") : w).join("");
});
// служебные строки скриншота (время, батарея, «Повідомлення», «Надіслати»…) — убираем из текста заявки
const JUNK = /^(\d{1,2}[:.]\d{2}.*|lte|4g|5g|wi-?fi|\d{1,3}%|повідомлення|сообщение|message|надіслати|отправить|send|активн.*|online|в мережі|в сети)$/i;
const clean = (t: string) => t.split("\n").map((s) => s.trim()).filter((s) => s.length > 1 && !JUNK.test(s)).join("\n").slice(0, 1500);

// дата лида задним числом. В подписи к скриншоту — просто «12.10» или «12.10.2025»; в обычном тексте — «дата 12.10.2025»
// (без слова «дата» цифры в тексте клиента не трогаем). Год не указан → текущий (если получилось будущее — прошлый).
const DATE_RE = /(?:^|[^\d.])(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?![\d.])/;
function pickDate(s: string, needWord: boolean): { date: string | null; rest: string } {
  const re = needWord ? new RegExp("дата[:\\s]*" + DATE_RE.source.replace("(?:^|[^\\d.])", ""), "i") : DATE_RE;
  const m = s.match(re); if (!m) return { date: null, rest: s };
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Kiev" });
  const d = +m[1], mo = +m[2]; let y = m[3] ? +m[3] : +today.slice(0, 4); if (y < 100) y += 2000;
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return { date: null, rest: s };
  let iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!m[3] && iso > today) iso = `${y - 1}${iso.slice(4)}`;
  if (isNaN(Date.parse(iso)) || iso > today || iso < "2015-01-01") return { date: null, rest: s };
  return { date: iso, rest: s.replace(m[0], " ").trim() };
}
const ua = (iso: string) => iso.split("-").reverse().join(".");

async function ocr(fileId: string) {
  const f: any = await tg("getFile", { file_id: fileId });
  const path = f?.result?.file_path; if (!path) throw new Error("Telegram не отдал файл");
  const buf = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${TOKEN}/${path}`)).arrayBuffer());
  let b = ""; for (let i = 0; i < buf.length; i += 0x8000) b += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const r = await fetch(OCR_URL, { method: "POST", headers: { "Content-Type": "application/json", "x-ocr-client": "pride-crm" }, body: JSON.stringify({ image: btoa(b) }) });
  const j: any = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(j.error || `OCR ${r.status}`);
  return { text: String(j.text || ""), lines: (Array.isArray(j.lines) ? j.lines : []) as Line[], aspect: Number(j.h) && Number(j.w) ? Number(j.h) / Number(j.w) : 0 };
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  // разовая установка вебхука: ?a=setup&key=<tg_leads_setup_key>
  if (req.method === "GET" && u.searchParams.get("a") === "setup") {
    const key = await setting("tg_leads_setup_key");
    if (!key || u.searchParams.get("key") !== key) return new Response("forbidden", { status: 403 });
    if (!TOKEN) return new Response("Нет секрета TIKTOK_BOT_TOKEN", { status: 400 });
    const secret = await setting("tg_leads_webhook_secret");
    const r = await tg("setWebhook", { url: `${URL_}/functions/v1/tiktok-screens-bot`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
    const me: any = await tg("getMe", {});
    await tg("setMyCommands", { commands: [{ command: "start", description: "Як користуватися" }] });
    if (r?.ok) await db.from("crm_private_settings").delete().eq("key", "tg_leads_setup_key");
    return new Response(JSON.stringify({ webhook: r, bot: me?.result?.username }), { headers: { "Content-Type": "application/json" } });
  }
  if (req.method !== "POST") return new Response("ok");
  if (req.headers.get("x-telegram-bot-api-secret-token") !== await setting("tg_leads_webhook_secret")) return new Response("forbidden", { status: 403 });
  const up = await req.json().catch(() => ({}));
  const msg = up.message; if (!msg || msg.chat?.type !== "private") return new Response("ok");
  const chat = msg.chat.id, mid = msg.message_id;
  const uname = String(msg.from?.username || "").toLowerCase();

  // только сотрудники агентства
  const staff = ((await db.from("users").select("email,full_name,telegram").eq("agency_id", AG)).data || [])
    .find((x: any) => uname && String(x.telegram || "").trim().replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, "").toLowerCase() === uname);
  if (!staff) { await say(chat, "Цей бот — для співробітників Pride. Додайте свій Telegram-нік у профіль CRM і напишіть ще раз.", mid); return new Response("ok"); }

  // v6: выбранная площадка этого сотрудника (по умолчанию TikTok)
  const pref = ((await db.from("tg_bot_prefs").select("platform").eq("chat_id", chat).maybeSingle()).data?.platform as string) || "tiktok";
  // кнопка площадки внизу чата → запоминаем
  const btn = Object.entries(PLAT).find(([, v]) => String(msg.text || "").trim() === v.btn || String(msg.text || "").trim().toLowerCase() === "/" + v.name.toLowerCase());
  if (btn) {
    await db.from("tg_bot_prefs").upsert({ chat_id: chat, platform: btn[0], updated_at: new Date().toISOString() });
    await say(chat, `✅ Джерело: <b>${btn[1].name}</b>\nНаступні скриншоти підуть у CRM як «${btn[1].src}».\n\nДля одного скриншота можна вказати інше джерело в підписі: <code>інста</code>, <code>фб</code> або <code>тікток</code>.`, mid, true);
    return new Response("ok");
  }
  if (msg.text?.startsWith("/start")) {
    await say(chat, `Зараз джерело: <b>${PLAT[pref].name}</b> — змінити кнопками внизу (🎵 TikTok / 📸 Instagram / 📘 Facebook).\n\n` + "Надішліть сюди <b>скриншот</b> переписки або коментаря (можна кілька) — я знайду номер телефону чи Telegram-@нік і створю лід у CRM («Нераспределённые лиды»).\n\nБез номера чи @ніка лід не створюю. Можна надіслати й просто текст.\nУ підписі до скриншоту можна вказати акаунт TikTok, напр. <code>@pride_tt</code>.\n\n📅 <b>Старий лід?</b> Напишіть дату в підписі до скриншоту: <code>12.10</code> або <code>12.10.2025</code> (у тексті — <code>дата 12.10.2025</code>). Без дати — сьогоднішня.", undefined, true);
    return new Response("ok");
  }

  const photo = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : (msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : null);
  // дату вырезаем из подписи/текста, чтобы её цифры не склеились с номером телефона
  // v6: площадка — слово в подписи/тексте (только для этого сообщения), иначе выбранная кнопкой
  const pc = platOf(String(msg.text || msg.caption || "")); const plat = pc.plat || pref; const P = PLAT[plat];
  const dt = pickDate(pc.rest, !photo);
  // @аккаунт TikTok из подписи — наш, а не ник клиента: из текста убираем
  const extraText = photo ? dt.rest.replace(/@[\w.]{3,40}/g, " ").trim() : dt.rest;
  let ex: ReturnType<typeof extract> | null = null, raw = "", ocrLines: Line[] = [];
  if (photo) {
    try { const o = await ocr(photo); raw = o.text; ocrLines = o.lines; if (o.lines.length) ex = extract(o.lines, o.aspect); }
    catch (e) { await say(chat, `⚠️ Не вдалося прочитати скриншот (${esc((e as Error).message)}). Спробуйте ще раз або надішліть текстом.`, mid); return new Response("ok"); }
  }
  // где искать телефон / Telegram-ник: сообщения клиента → всё, кроме наших ответов → v5: все строки скриншота, кроме наших
  // ответов (шапка, «служебные» — номер мог попасть туда) → (старый OCR) весь текст
  const msgText = ex ? fixOcr(ex.searchText) : "";
  const tries = ex ? [msgText + "\n" + extraText, fixOcr(ex.fallbackText) + "\n" + extraText, fixOcr(ex.allText) + "\n" + extraText] : [fixOcr(raw + "\n" + extraText)];
  let ph: string[] = [], nick: string | null = null;
  for (const t of tries) { ph = phones(t); nick = tgNick(t); if (ph.length || nick) break; }
  // текст заявки: только сообщения клиента (+ то, что дописали в подписи)
  const body = ex ? [msgText, extraText].filter(Boolean).join("\n").slice(0, 1500) : clean(fixOcr(raw + "\n" + extraText));
  if (!ph.length && !nick) {
    // v5: что прочитал бот — в журнал (для разбора, почему номер не найден); картинку не сохраняем, только file_id Telegram
    await db.from("tg_bot_misses").insert({ chat_id: chat, message_id: mid, file_id: photo, sender: staff.full_name || staff.email, ocr_text: raw.slice(0, 8000), lines: ocrLines.slice(0, 300), caption: String(msg.caption || msg.text || "").slice(0, 500) }).then(() => null, () => null);
    const seen = (ex ? [msgText, fixOcr(ex.allText)].find((x) => x.trim()) || "" : body).slice(0, 700);
    await say(chat, "Номера телефону чи Telegram-@ніка не знайшов — лід не створено." + (seen ? `\n\nЩо я прочитав:\n<code>${esc(seen)}</code>\n\nМожна надіслати скриншот ще раз із номером у підписі (або скриншот «як файл» — без стиснення Telegram читається чіткіше).` : ""), mid);
    return new Response("ok");
  }

  const caption = pc.rest.match(/@([\w.]{3,40})/)?.[1] || "";
  // имя — как подписан клиент в TikTok; нет имени (точка, эмодзи) — его логин; нет и логина — «Клієнт TikTok»
  const login = ex?.login || "";
  const nameLine = ex?.name || (login ? "@" + login : "Клієнт " + P.name);
  // дата лида: из подписи, иначе сегодня (Киев)
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Kiev" });
  const leadDate = dt.date || today;
  const item = { platform: plat, account: caption || `${P.name} (скриншот)`, kind: "dm", external_id: `tgshot:${chat}:${mid}`,
    from_id: ph[0] ? ph[0].replace(/\D/g, "").slice(-9) : null, nick: login || (ph.length ? "" : nick), name: nameLine, phone: ph[0] || null,
    text: `${body}${nick && login ? `\nTelegram: @${nick}` : ""}\n— надіслав: ${staff.full_name || staff.email} (скриншот з ${P.name})`,
    at: dt.date ? `${dt.date}T12:00:00+02:00` : new Date((msg.date || Date.now() / 1000) * 1000).toISOString(), lead_date: leadDate };
  const r = await fetch(`${URL_}/functions/v1/lead-inbox`, { method: "POST", headers: { "Content-Type": "application/json", "x-inbox-key": await setting("lead_inbox_key") }, body: JSON.stringify(item) }).then((x) => x.json()).catch(() => null);
  const res = r?.results?.[0] || {};
  const who = (nameLine ? nameLine + ", " : "") + (ph[0] || "@" + nick);
  const msgs: Record<string, string> = {
    inbox_new: `✅ Лід створено: <b>${esc(who)}</b>\nДжерело: ${P.src} → «Нераспределённые лиды».`,
    inbox_appended: `➕ Цей клієнт уже чекає в «Нераспределённых» — дописав повідомлення до нього (<b>${esc(who)}</b>).`,
    appended: `➕ Клієнт <b>${esc(who)}</b> уже є в CRM — дописав повідомлення в його картку.`,
    created: `✅ Лід створено і відразу призначено менеджеру: <b>${esc(who)}</b>.`,
    repeat: "Цей скриншот уже оброблено.",
  };
  await say(chat, (msgs[res.result] || `⚠️ CRM відповіла: ${esc(res.result || "помилка")} ${esc(res.why || "")}`) + `\n🔖 Джерело: ${P.name}${pc.plat ? " (з підпису)" : ""} · 📅 Дата ліда: ${ua(leadDate)}` + (body ? `\n💬 ${esc(body.split("\n").slice(0, 3).join(" / ").slice(0, 220))}` : "") + (ph.length > 1 ? `\nІнші номери на скриншоті: ${esc(ph.slice(1).join(", "))}` : ""), mid, true);
  return new Response("ok");
});

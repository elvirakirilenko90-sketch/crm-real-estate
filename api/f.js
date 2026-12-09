// /api/f?p=<bucket>/<path> — отдаёт файл CRM из закрытого Telegram-канала (решение владельца 01.12: лента новостей
// и старые презентации хранятся в Telegram, а не в Supabase). Интерфейс CRM не меняется: в базе вместо ссылки Supabase
// стоит ссылка на этот адрес.
// 1) по bucket/path ищем file_id в таблице tg_files (чтение открыто, file_id без ключа бота бесполезен);
// 2) getFile → скачиваем у Telegram и отдаём потоком; ключ бота (TG_FILES_BOT_TOKEN, Vercel → Environment Variables) наружу не попадает;
// 3) ответ кэшируется на CDN Vercel на год — повторные открытия не ходят в Telegram;
// 4) файла нет в Telegram (ещё не перенесён или больше 20 МБ) → перенаправляем на прежнюю ссылку Supabase.
// 07.12.2026: &d=<id файла Google Drive> — картинка ЖК, взятая с Диска застройщика: сначала берём её прямо с Диска
// (оригинал, без пересжатия), при сбое Диска — копию из Telegram, затем Supabase. CDN Vercel кэширует Диск на 30 дней.
// 07.12.2026 вечер (после очистки Supabase): порядок — сначала копия из Telegram (это тот же файл 1600 px, что был в CRM;
// Диск =w2000 в 1,5 раза тяжелее и при пачке запросов Google притормаживает), Диск — запасной путь. Telegram при пачке
// запросов отвечает 429 «подождите» — ждём и повторяем, а не уходим на Supabase (там файла после очистки уже нет).
import { Readable } from "node:stream";

const SB = "https://stvinrjyfuskqddcxzjv.supabase.co";
const SB_KEY = "sb_publishable_MA2mF2cPre1gGnfUfjhKuA_BsD61g5A"; // публичный ключ (тот же, что во фронтенде)
const TOKEN = process.env.TG_FILES_BOT_TOKEN || "";

export const config = { maxDuration: 30 };

// картинка с Google Drive (файл открыт «всем, у кого есть ссылка»). =w1600 — ширина до 1600 px, как у копий в CRM (меньше не увеличивает):
// оригиналы застройщиков бывают по 6 МБ и грузятся на телефоне 15+ с; 2000 px — то же качество, что было в CRM и PDF
async function fromDrive(id, res) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(id)) return false;
  const f = await fetch(`https://lh3.googleusercontent.com/d/${id}=w1600`, { redirect: "follow" }).catch(() => null);
  const type = f?.headers.get("content-type") || "";
  if (!f || !f.ok || !f.body || !/^image\//.test(type)) return false;
  res.status(200);
  res.setHeader("Content-Type", type);
  const len = f.headers.get("content-length"); if (len) res.setHeader("Content-Length", len);
  // застройщик может заменить картинку на Диске — обновится в CRM не позже чем через 30 дней
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400");
  Readable.fromWeb(f.body).pipe(res);
  return true;
}

// 09.12.2026: файл есть в Telegram, но Telegram не ответил — на Supabase отправляем, только если копия там ещё есть
// (после очистки её нет, и вместо файла открывался JSON «Object not found»); иначе 503 — браузер / просмотр в CRM повторит.
async function toFallback(res, fallback) {
  const h = await fetch(fallback, { method: "HEAD" }).catch(() => null);
  if (h && h.ok) return res.redirect(302, fallback);
  res.setHeader("Retry-After", "2"); res.setHeader("Cache-Control", "no-store");
  return res.status(503).send("Файл временно недоступен — обновите страницу через пару секунд.");
}

export default async function handler(req, res) {
  // картинки собираются в PDF через canvas (crossOrigin) — разрешаем чтение с любого адреса
  res.setHeader("Access-Control-Allow-Origin", "*");
  // браузер не угадывает тип файла (в хранилище бывают .html — они не должны выполняться на нашем домене)
  res.setHeader("X-Content-Type-Options", "nosniff");
  const p = String(req.query.p || "").replace(/^\/+/, "");
  const m = p.match(/^(news-media|presentations|property-media)\/(.+)$/);
  if (!m) return res.status(400).send("bad path");
  const [, bucket, path] = m;
  const fallback = `${SB}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
  try {
    const drive = req.query.d && !req.headers.range ? String(req.query.d) : null;
    const q = `${SB}/rest/v1/tg_files?select=file_id,mime&verified=eq.true&bucket=eq.${encodeURIComponent(bucket)}&path=eq.${encodeURIComponent(path)}&limit=1`;
    const row = (await (await fetch(q, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } })).json().catch(() => null))?.[0];
    if (!row || !TOKEN) { if (drive && await fromDrive(drive, res)) return; return res.redirect(302, fallback); }
    // getFile с повтором: при 429 Telegram говорит, сколько секунд подождать
    let g = null;
    for (let i = 0; i < 4; i++) {
      g = await (await fetch(`https://api.telegram.org/bot${TOKEN}/getFile?file_id=${encodeURIComponent(row.file_id)}`)).json().catch(() => null);
      if (g?.ok) break;
      await new Promise((r) => setTimeout(r, Math.min(5, Number(g?.parameters?.retry_after) || 1) * 1000));
    }
    if (!g?.ok) { if (drive && await fromDrive(drive, res)) return; return await toFallback(res, fallback); }
    // видео на iPhone (Safari) просит файл кусками (Range) — передаём запрос куска в Telegram и отдаём 206
    const range = req.headers.range;
    let f = null;
    for (let i = 0; i < 3 && !(f && (f.ok || f.status === 206)); i++) {
      if (i) await new Promise((r) => setTimeout(r, 800 * i));
      f = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${g.result.file_path}`, range ? { headers: { Range: range } } : {}).catch(() => null);
    }
    if (!f || !(f.ok || f.status === 206) || !f.body) { if (drive && await fromDrive(drive, res)) return; return await toFallback(res, fallback); }
    res.status(f.status);
    // в браузере показываем только картинки (кроме svg), видео, аудио и PDF; остальное — скачиванием
    const type = row.mime || f.headers.get("content-type") || "application/octet-stream";
    const inline = /^(image\/(?!svg)|video\/|audio\/|application\/pdf)/i.test(type);
    // 09.12.2026: документы Office / CSV / текст отдаём со своим типом (скачиванием) — иначе iPhone не открывает их
    // («octet-stream» + sandbox: Safari показывает «Не удаётся открыть файл»). Они не исполняются в браузере.
    const doc = !inline && /^(application\/(vnd\.openxmlformats-officedocument\.|vnd\.ms-|msword|vnd\.oasis\.opendocument\.|rtf|zip)|text\/(csv|plain))/i.test(type);
    res.setHeader("Content-Type", inline || doc ? type : "application/octet-stream");
    if (!inline && !doc) res.setHeader("Content-Security-Policy", "sandbox");
    res.setHeader("Accept-Ranges", "bytes");
    if (f.status === 206 && f.headers.get("content-range")) res.setHeader("Content-Range", f.headers.get("content-range"));
    const len = f.headers.get("content-length") || (f.status === 200 && g.result.file_size ? String(g.result.file_size) : "");
    if (len) res.setHeader("Content-Length", len);
    // целый файл кэшируем на CDN на год; кусок (206) не кэшируем на CDN, чтобы кусок не отдали вместо целого файла
    res.setHeader("Cache-Control", f.status === 206 ? "private, max-age=3600" : "public, max-age=31536000, s-maxage=31536000, immutable");
    // &n= — исходное имя файла (лента: «Актуальні ціни з 05.10.26.xlsx» вместо «129-0.xlsx»); расширение — как у файла в хранилище
    const ext = (path.match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0];
    let nm = String(req.query.n || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim().slice(0, 150);
    if (nm && ext && !nm.toLowerCase().endsWith(ext.toLowerCase())) nm += ext;
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nm || path.split("/").pop() || "file")}`);
    Readable.fromWeb(f.body).pipe(res);
  } catch (e) {
    return res.redirect(302, fallback);
  }
}

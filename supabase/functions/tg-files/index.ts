// tg-files v6 (07.12.2026 вечер: действие purge — удаление из Supabase перенесённых файлов по команде владельца «чисть»; v5 07.12.2026: ссылки на картинки ЖК переключаются на /api/f; v4 01.12.2026: v4: после копирования файла ленты ссылка в CRM переключается на /api/f; v3: webp не превращается в стикер; v2: пауза между отправками — у Telegram лимит ~20 сообщений в минуту в канал, retry_after при 429) — хранение файлов CRM в закрытом Telegram-канале (решение владельца).
// Шаг 1 (этот файл): копирование файлов ленты новостей и презентаций из Supabase Storage в канал, с проверкой.
// Из Supabase удаляет только действием purge (команда владельца «чисть» 07.12.2026) и только файлы с проверенной копией в Telegram.
// Секрет: TG_FILES_BOT_TOKEN (Supabase → Edge Functions → Secrets). Ключ вызова: crm_private_settings.tg_files_key.
//   GET ?a=setup&key=…            — проверить бота, найти канал (по последнему посту в канале), сохранить tg_files_chat_id
//   GET ?a=copy&key=…&limit=5     — скопировать до N файлов, ещё не скопированных (до 20 МБ), и проверить копии
//   GET ?a=status&key=…           — сколько скопировано / осталось
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get("TG_FILES_BOT_TOKEN") || "";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 1), { status: s, headers: { "Content-Type": "application/json; charset=utf-8" } });
const setting = async (k: string) => (await db.from("crm_private_settings").select("value").eq("key", k).maybeSingle()).data?.value || "";
const saveSetting = (k: string, v: string) => db.from("crm_private_settings").upsert({ key: k, value: v }, { onConflict: "key" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tg = (m: string, body: unknown) => fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch((e) => ({ ok: false, description: String(e) }));

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const key = await setting("tg_files_key");
  if (!key || u.searchParams.get("key") !== key) return json({ error: "forbidden" }, 403);
  if (!TOKEN) return json({ error: "Нет секрета TG_FILES_BOT_TOKEN в Supabase" }, 400);
  const a = u.searchParams.get("a");

  if (a === "setup") {
    const me: any = await tg("getMe", {});
    if (!me?.ok) return json({ ok: false, step: "getMe", telegram: me });
    const up: any = await tg("getUpdates", { allowed_updates: ["channel_post", "my_chat_member"], limit: 100 });
    const chats = new Map<string, any>();
    for (const x of up?.result || []) {
      const c = x.channel_post?.chat || x.my_chat_member?.chat;
      if (c?.type === "channel") chats.set(String(c.id), c);
    }
    const list = [...chats.values()];
    if (list.length === 1) { await saveSetting("tg_files_chat_id", String(list[0].id)); await saveSetting("tg_files_chat_title", list[0].title || ""); }
    // права бота в канале
    const adm: any = list.length === 1 ? await tg("getChatMember", { chat_id: list[0].id, user_id: me.result.id }) : null;
    return json({ ok: list.length === 1, bot: me.result.username, channels: list.map((c) => ({ id: c.id, title: c.title })), bot_status: adm?.result?.status, can_post: adm?.result?.can_post_messages,
      hint: list.length ? undefined : "Бот не видит канал: добавьте бота в канал администратором и напишите в канал любое сообщение" });
  }

  const chat = await setting("tg_files_chat_id");
  if (!chat) return json({ error: "Канал не настроен — сначала ?a=setup" }, 400);

  if (a === "status") {
    const { count: done } = await db.from("tg_files").select("id", { count: "exact", head: true }).eq("verified", true);
    const { data: left } = await db.rpc("tg_files_pending", { p_limit: 200 });
    return json({ chat, copied: done, left_at_least: (left || []).length });
  }

  if (a === "copy") {
    const limit = Math.min(20, Math.max(1, Number(u.searchParams.get("limit") || 5)));
    const { data: todo, error } = await db.rpc("tg_files_pending", { p_limit: limit, p_bucket: u.searchParams.get("bucket") || null });
    if (error) return json({ error: error.message }, 500);
    const out: any[] = [];
    const t0 = Date.now();
    for (const f of todo || []) {
      if (Date.now() - t0 > 110000) break; // не упираемся в лимит времени функции
      if (out.length) await sleep(3200); // ≤ ~18 сообщений в минуту
      try {
        const { data: blob, error: de } = await db.storage.from(f.bucket).download(f.path);
        if (de || !blob) throw new Error("скачать из Supabase: " + (de?.message || "нет файла"));
        const fd = new FormData();
        fd.append("chat_id", chat);
        fd.append("disable_notification", "true");
        fd.append("disable_content_type_detection", "true"); // webp/gif не превращать в стикер/анимацию — храним файл как есть
        fd.append("caption", `${f.bucket}/${f.path}`.slice(0, 1000));
        fd.append("document", new File([blob], f.path.split("/").pop() || "file", { type: f.mime || blob.type || "application/octet-stream" }));
        let r: any = await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, { method: "POST", body: fd }).then((x) => x.json());
        if (r?.error_code === 429) { // Telegram просит подождать — ждём и пробуем один раз ещё
          const wait = Math.min(60, Number(r.parameters?.retry_after || 20));
          if (Date.now() - t0 + wait * 1000 > 120000) { out.push({ path: `${f.bucket}/${f.path}`, error: `лимит Telegram, повторить через ${wait} с` }); break; }
          await sleep(wait * 1000 + 500);
          r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, { method: "POST", body: fd }).then((x) => x.json());
        }
        if (!r?.ok) throw new Error("Telegram: " + (r?.description || "ошибка"));
        // документ (фото Telegram может положить как document или как animation/video)
        const m = r.result; const d = m.document || m.sticker || m.video || m.animation || m.audio || (m.photo ? m.photo[m.photo.length - 1] : null);
        if (!d?.file_id) throw new Error("Telegram не вернул file_id");
        // проверка: бот может получить файл обратно, размер совпадает
        const g: any = await tg("getFile", { file_id: d.file_id });
        const verified = !!g?.ok && (!f.size || !g.result.file_size || Number(g.result.file_size) === Number(f.size));
        // upsert: файл, пересохранённый под тем же именем, копируется заново и запись обновляется
        await db.from("tg_files").upsert({ bucket: f.bucket, path: f.path, size: f.size, mime: f.mime, file_id: d.file_id, file_unique_id: d.file_unique_id, message_id: m.message_id, verified, created_at: new Date().toISOString() }, { onConflict: "bucket,path" });
        // лента новостей: сразу переключаем ссылку в CRM на копию в Telegram (старая ссылка — в tg_files_url_backup)
        if (verified && f.bucket === "news-media") {
          const oldUrl = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/news-media/${f.path}`, newUrl = `https://crm-real-estate-qcco.vercel.app/api/f?p=news-media/${f.path}`;
          const { data: rows } = await db.from("news_media").select("id").eq("media_url", oldUrl);
          for (const x of rows || []) {
            await db.from("tg_files_url_backup").insert({ tbl: "news_media", row_id: x.id, col: "media_url", old_value: oldUrl, new_value: newUrl });
            await db.from("news_media").update({ media_url: newUrl }).eq("id", x.id);
          }
          if ((rows || []).length) await db.from("tg_files").update({ urls_rewritten: true }).eq("bucket", f.bucket).eq("path", f.path);
        }
        // v5 (07.12.2026): картинки ЖК и PDF подборок — ссылки в настройках ЖК и в подборках клиентов → /api/f (с Диска / из Telegram)
        if (verified && f.bucket === "presentations") {
          const { data: n } = await db.rpc("tg_rewrite_urls", { p_bucket: f.bucket, p_path: f.path });
          if (Number(n) > 0) await db.from("tg_files").update({ urls_rewritten: true }).eq("bucket", f.bucket).eq("path", f.path);
        }
        out.push({ path: `${f.bucket}/${f.path}`, size: f.size, verified });
      } catch (e) { out.push({ path: `${f.bucket}/${f.path}`, error: (e as Error).message }); }
    }
    return json({ ok: true, copied: out.filter((x) => x.verified).length, results: out });
  }
  // v6 (07.12.2026, команда владельца «чисть»): убрать из Supabase Storage файлы, у которых есть проверенная копия в Telegram.
  //   GET ?a=purge&key=…&bucket=property-media&limit=100[&dry=1]
  // Кандидаты — SQL tg_purge_candidates (копия проверена, файл не менялся после копирования, ссылок CRM на адрес Supabase нет).
  // Перед удалением каждый файл ещё раз запрашивается у Telegram (getFile); не ответил — файл не трогаем. Архив: «Загрузки», crm-backup-2026-12-07-*.zip.
  if (a === "purge") {
    const bucket = String(u.searchParams.get("bucket") || "");
    if (!["property-media", "presentations", "news-media"].includes(bucket)) return json({ error: "bucket?" }, 400);
    const limit = Math.min(300, Math.max(1, Number(u.searchParams.get("limit") || 100)));
    const { data: cand, error } = await db.rpc("tg_purge_candidates", { p_bucket: bucket, p_limit: limit });
    if (error) return json({ error: error.message }, 500);
    const { data: rows } = await db.from("tg_files").select("path,file_id,size").eq("bucket", bucket).in("path", (cand || []).map((c: any) => c.path));
    const byPath = new Map((rows || []).map((r: any) => [r.path, r]));
    const ok: string[] = [], skipped: any[] = []; const t0 = Date.now();
    for (const c of cand || []) {
      if (Date.now() - t0 > 90000) break;
      const r: any = byPath.get(c.path);
      const g: any = r?.file_id ? await tg("getFile", { file_id: r.file_id }) : null;
      if (g?.ok && (!r.size || !g.result.file_size || Number(g.result.file_size) === Number(r.size))) ok.push(c.path);
      else skipped.push({ path: c.path, why: g?.description || "нет копии" });
    }
    if (u.searchParams.get("dry")) return json({ ok: true, dry: true, would_remove: ok.length, skipped });
    let removed = 0;
    for (let i = 0; i < ok.length; i += 100) {
      const part = ok.slice(i, i + 100);
      const { data: del, error: de } = await db.storage.from(bucket).remove(part);
      if (de) return json({ ok: false, removed, error: de.message, skipped });
      removed += (del || []).length;
      await db.from("tg_files").update({ purged_at: new Date().toISOString() }).eq("bucket", bucket).in("path", part);
    }
    const { data: more } = await db.rpc("tg_purge_candidates", { p_bucket: bucket, p_limit: 1 });
    return json({ ok: true, removed, skipped, more: (more || []).length > 0 });
  }
  return json({ error: "a=setup|status|copy|purge" }, 400);
});

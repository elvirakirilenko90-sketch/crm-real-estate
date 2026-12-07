// nb-floorpos v2 (07.12.2026; v2 — А10: стояк по месту квартиры на этаже): «Розташування на поверсі» для Акварель-7 и Акварель-10 (2 черга).
// В PDF застройщика (поквартирный лист) есть схема «Розміщення квартири на плані поверху» с выделенной квартирой.
// Схему вырезает браузер администратора (pdf.js, высокое разрешение), эта функция:
//   GET  ?a=list&key=…&source_id=4|5  — какие PDF обработать (file_id, имя, номера квартир, этажи)
//   GET  ?a=pdf&key=…&id=<file_id>    — отдаёт PDF с Диска (только файлы, которые уже есть в настройках ЖК)
//   POST ?a=save&key=… {source_id, file_id, png (base64), w, h, d, box} — сохраняет схему в хранилище CRM и
//        прописывает квартирам этого листа meta.unit_plans.by_key[unit_key] = {img, d, box, w, h, layout}.
//        layout = прежняя планировка квартиры (её не убираем — она остаётся во вкладке «Квартира»).
// Ключ: crm_private_settings.floorpos_key. Ничего не удаляет; прежние by_key других квартир не трогает.
import { createClient } from "jsr:@supabase/supabase-js@2";
const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(URL_, KEY, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (compatible; CRMBot/1.0)" };

async function sourceOf(id: number) { const { data } = await db.from("nb_sources").select("id,meta").eq("id", id).maybeSingle(); return data; }
// листы ЖК: А7 — unit_plans.exact (номера квартир + этажи), А10 — unit_plans.items 2-й очереди (секции 1–2, стояк)
function jobsOf(src: any) {
  const up = src?.meta?.unit_plans || {};
  if (src.id === 4) return (up.exact || []).filter((x: any) => x.file_id && /\.pdf$/i.test(x.name || "")).map((x: any) => ({ file_id: x.file_id, name: x.name, nos: x.nos, floors: x.floors, sheet: x.sheet, img: x.img }));
  if (src.id === 5) return (up.items || []).filter((x: any) => x.file_id && /\.pdf$/i.test(x.name || "") && /^А10_С[12]_/i.test(x.name || "")).map((x: any) => ({ file_id: x.file_id, name: x.name, section: x.section, stoyak: x.stoyak, no: x.no, floor: x.floor, area: x.area, img: x.img }));
  return [];
}
// какие квартиры относятся к листу
async function unitsFor(src: any, job: any) {
  const { data } = await db.from("nb_units").select("id,unit_key,unit_no,floor,area,section").eq("nb_source_id", src.id);
  const all = data || [];
  if (src.id === 4) {
    const re = (() => { try { return new RegExp(job.sheet, "i"); } catch { return null; } })(); if (!re) return [];
    return all.filter((u: any) => re.test(u.unit_key) && /^\d+$/.test(String(u.unit_no)) && (job.nos || []).includes(Number(u.unit_no)) && (!Array.isArray(job.floors) || job.floors.includes(Number(u.floor))));
  }
  // А10, 2 черга: та же секция, тот же стояк. Номер стояка — номер квартиры на этаже; на листе пример (кв. job.no, этаж job.floor).
  // Квартиры стояка: номер = job.no + (этаж − job.floor) × квартир на этаже; квартир на этаже — по числу листов секции.
  // v2: номера в шахматке сквозные по ЖК (секция 2 начинается с 64), на листе — номер в секции. Поэтому стояк = место квартиры
  // на этаже: (номер − первый номер этажа в секции) + 1; дополнительно площадь ±3% от листа.
  // в шахматке под секцией 2 повторяются номера секции 1 (1–63) — их не берём
  const other = new Set(all.filter((u: any) => Number(u.section) < Number(job.section) && /^\d+$/.test(String(u.unit_no))).map((u: any) => Number(u.unit_no)));
  const sec = all.filter((u: any) => String(u.section) === String(job.section) && /^\d+$/.test(String(u.unit_no)) && u.floor != null && Number(u.floor) >= 2 && !other.has(Number(u.unit_no)));
  // первый номер этажа: от нижнего жилого этажа секции (в шахматке встречаются чужие номера на верхних этажах)
  const f0 = Math.min(...sec.map((u: any) => Number(u.floor))); const base = sec.filter((u: any) => Number(u.floor) === f0).map((u: any) => Number(u.unit_no));
  if (!base.length) return []; const n0 = Math.min(...base), per = base.length;
  return sec.filter((u: any) => Number(u.unit_no) === n0 + (Number(u.floor) - f0) * per + Number(job.stoyak) - 1 && (!job.area || !u.area || Math.abs(Number(u.area) - job.area) / job.area <= 0.03));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url);
  const { data: k } = await db.from("crm_private_settings").select("value").eq("key", "floorpos_key").maybeSingle();
  if (!k?.value || u.searchParams.get("key") !== k.value) return json({ error: "forbidden" }, 403);
  const a = u.searchParams.get("a");
  if (a === "list") {
    const src = await sourceOf(Number(u.searchParams.get("source_id"))); if (!src) return json({ error: "no source" }, 404);
    return json({ ok: true, jobs: jobsOf(src) });
  }
  if (a === "pdf") {
    const id = String(u.searchParams.get("id") || "");
    const ok = [4, 5].some(() => true) && (await Promise.all([4, 5].map(sourceOf))).some((s) => jobsOf(s).some((j: any) => j.file_id === id));
    if (!ok) return json({ error: "unknown file" }, 404);
    let r = await fetch(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, { headers: UA, redirect: "follow" });
    if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) r = await fetch(`https://drive.google.com/uc?export=download&id=${id}&confirm=t`, { headers: UA, redirect: "follow" });
    if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) return json({ error: "drive " + r.status }, 502);
    return new Response(r.body, { headers: { ...CORS, "Content-Type": "application/pdf" } });
  }
  if (a === "save" && req.method === "POST") {
    const b = await req.json();
    const src = await sourceOf(Number(b.source_id)); if (!src) return json({ error: "no source" }, 404);
    const jobs = jobsOf(src); const job = jobs.find((j: any) => j.file_id === b.file_id); if (!job) return json({ error: "unknown file" }, 404);
    if (src.id === 5) job.perFloor = jobs.filter((j: any) => String(j.section) === String(job.section)).length;
    const box = (b.box || []).map(Number); if (box.length !== 4 || !/^[MLZ0-9 .\-]{8,4000}$/.test(String(b.d || ""))) return json({ error: "bad geometry" }, 400);
    const units = await unitsFor(src, job); if (!units.length) return json({ ok: false, error: "no units", job: job.name });
    const bin = Uint8Array.from(atob(String(b.png)), (c) => c.charCodeAt(0)); if (bin.length < 2000 || bin.length > 4e6) return json({ error: "bad png" }, 400);
    const path = `nb/${src.id}/floorpos-${b.file_id}.png`;
    const up = await fetch(`${URL_}/storage/v1/object/presentations/${path}`, { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "image/png", "x-upsert": "true", "cache-control": "31536000" }, body: bin });
    if (!up.ok) return json({ error: "upload " + up.status }, 500);
    const img = `${URL_}/storage/v1/object/public/presentations/${path}?v=${Date.now().toString(36)}`;
    const { data: fresh } = await db.from("nb_sources").select("meta").eq("id", src.id).maybeSingle(); const meta = fresh?.meta || {};
    const bk = { ...(meta.unit_plans?.by_key || {}) };
    for (const x of units) bk[x.unit_key] = { img, d: String(b.d), box, w: Number(b.w), h: Number(b.h), layout: job.img, src: "floorpos", file: job.name };
    await db.from("nb_sources").update({ meta: { ...meta, unit_plans: { ...(meta.unit_plans || {}), by_key: bk } } }).eq("id", src.id);
    return json({ ok: true, units: units.map((x: any) => x.unit_no), img });
  }
  return json({ error: "a=list|pdf|save" }, 400);
});

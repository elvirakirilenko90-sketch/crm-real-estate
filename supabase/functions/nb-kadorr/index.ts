// Кадор: наличие квартир из закрытого Telegram-чата «Обновления кадор и другие» — кодом, без ИИ.
// Когда вызывается:
//   • менеджер открыл дом Кадора / делает презентацию (CRM, вход по сессии) — сверка не чаще раза в 2 минуты;
//   • по расписанию (pg_cron, заголовок x-cron-secret) — каждые 15 минут.
// Что делает: в каждой теме чата берёт самый свежий файл (xlsx / docx). Файлы те же, что в прошлый раз, — больше ничего.
// Появился новый файл — разбирает его по домам и обновляет nb_units: новые, цены, бронь (жёлтая заливка / «аванс»),
// исчезнувшие из файла → sold (строки не удаляются). Нового дома ещё нет в CRM — создаёт его сам.
// Форматы:
//   xlsx «с ремонтом»  — заголовок дома «60 Жемчужина (Сахарова)», колонки по названиям, условия рассрочки внизу листа;
//   xlsx «без ремонта» — заголовок дома, затем № | м² | $/м² | сумма;
//   xlsx «64 Жемчужина» — один дом: Этаж | секция | № | (комнаты / тип ремонта) | м² | $/м² | сумма | «квартиры с ремонтом»;
//   docx «70 Жемчужина» — таблица: этаж | секция | № | тип | м² | цена м² при 100% и при каждом ПВ.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { TelegramClient, Api } from "npm:telegram@2.26.22";
import { StringSession } from "npm:telegram@2.26.22/sessions/index.js";
import bigInt from "npm:big-integer@1.6.52";
import * as XLSX from "npm:xlsx@0.18.5";
import JSZip from "npm:jszip@3.10.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CHANNEL = "5921266245", AGENCY = 1;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const setting = async (k: string) => (await db.from("crm_private_settings").select("value").eq("key", k).maybeSingle()).data?.value || "";
const errText = (e: any) => String(e?.errorMessage || e?.message || e).slice(0, 300);

type Kind = "r" | "n" | "d"; // с ремонтом | без ремонта | строящийся (docx)
type Unit = { house: number; street: string; kind: Kind; seg: string; no: string; section: string; floor: number | null; rooms: number | null; area: number | null; pm2: number | null;
  total: number | null; type: string; note: string; status: string; byPct?: Record<string, number>; reno?: boolean };
type Parsed = { kind: Kind; units: Unit[]; houses: number[]; bad: string[]; terms: any; pcts?: number[] };

// ---------- разбор файлов ----------
const num = (v: any): number | null => { if (typeof v === "number") return isFinite(v) ? v : null; const s = String(v ?? "").replace(/[\s$]/g, "");
  if (!s) return null; const t = /,\d{3}(\D|$)/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, "") : s.replace(",", "."); const n = Number(t); return isFinite(n) ? n : null; };
const HOUSE = /^\s*(\d{1,3})\s*-?\s*(?:а|я|ая)?\s*(?:жемчужин|перлин)[^\s(]*\s*(?:\(([^)]+)\))?/i;
const UNIT = /^[.\s]*(\d{1,2})\s*-\s*(\d{1,2})\s*-\s*(\d[\d./]*)\s*(?:\(([^)]*)\))?\s*(.*)$/;
const BUSY = /аванс|авнас|брон|задат|резерв/i;
const segOf = (t: string) => /базов|стандарт/i.test(t) ? "base" : "prem"; // тип не указан / «тип 6» и т.п. — осторожно: как премиум

function parseXlsx(buf: Uint8Array, name: string): Parsed {
  const wb = XLSX.read(buf, { type: "array", cellStyles: true, sheetRows: 3000 });
  const units: Unit[] = [], bad: string[] = [], houses = new Set<number>(), terms: any = {};
  const all = wb.SheetNames.map((n: string) => { const ws: any = wb.Sheets[n]; const r = XLSX.utils.decode_range(ws["!ref"] || "A1"); const rows: any[][] = [];
    for (let i = r.s.r; i <= r.e.r; i++) { const row: any[] = []; for (let c = 0; c <= Math.min(r.e.c, 25); c++) row.push(ws[XLSX.utils.encode_cell({ r: i, c })] || null); rows.push(row); } return rows; });
  const txt = (c: any) => String(c?.w ?? c?.v ?? "").trim();
  const flat = all.flat().map((row) => row.map(txt));
  const reno = flat.some((r) => r.some((c) => /тип\s+ремонт/i.test(c))) || (!/без\s*_?ремонт/i.test(name.replace(/_/g, " ")) && /с\s+ремонт|з\s+ремонт/i.test(name.replace(/_/g, " ")));
  const kind: Kind = reno ? "r" : "n"; const krasnova = /краснов/i.test(name);
  for (const rows of all) {
    let house = 0, street = ""; let col: Record<string, number> = reno ? { no: 0, floor: 1, rooms: 2, area: 3, pm2: 4, total: 5, type: 6, ready: 7 } : { no: 0, area: 1, pm2: 2, total: 3 };
    for (const row of rows) {
      const t = row.map(txt), a = t[0]; const line = t.filter(Boolean).join(" "); if (!line) continue;
      const h = a.match(HOUSE);
      if (h && t.slice(1).filter(Boolean).length === 0) { house = Number(h[1]); street = (h[2] || "").trim() || (krasnova ? "Краснова" : ""); houses.add(house); continue; }
      if (/номер/i.test(a) && t.some((x) => /метраж|площ|м\.?\s*кв/i.test(x))) { const m: Record<string, number> = { no: 0 };
        t.forEach((x, i) => { if (!i) return; if (/этаж|поверх/i.test(x)) m.floor = i; else if (/комнат|кімнат/i.test(x)) m.rooms = i; else if (/метраж|площ/i.test(x)) m.area = i; else if (/за\s*1|м\.?\s*кв/i.test(x)) m.pm2 = i;
          else if (/общ|сумм|цена|ціна/i.test(x)) m.total = i; else if (/тип/i.test(x)) m.type = i; else if (/оконч|срок|сроок|готов/i.test(x)) m.ready = i; });
        col = m; continue; }
      // условия рассрочки внизу листа
      if (!UNIT.test(a) && /рассрочк|розстрочк|взнос|внесок|остаток|залишок/i.test(line)) {
        const mo = line.match(/до\s*(\d{1,3})\s*мес/i); if (mo) terms.months = Number(mo[1]);
        const pv = line.match(/(?:взнос|внесок)[^\d%]*(\d{1,2})\s*%/i); if (pv) terms[/премиум|преміум/i.test(line) && !/базов|стандарт/i.test(line) ? "prem" : "base"] = Number(pv[1]);
        const rt = line.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:в\s*год|годов|річн|на\s*рік)/i); if (rt && !pv) terms.rate = Number(rt[1].replace(",", "."));
        continue; }
      const m = a.match(UNIT);
      if (!m) { if (/\d+\s*-\s*\d+/.test(a)) bad.push(a); continue; }
      if (!house) { bad.push(a); continue; }
      const g = (k: string) => col[k] == null ? "" : t[col[k]] || ""; const v = (k: string) => col[k] == null ? null : num(row[col[k]]?.v);
      const area = v("area"), pm2 = v("pm2"), type = g("type"), ready = g("ready").replace(/(\d{2}),(\d{2}),(\d{4})/, "$1.$2.$3");
      const last = Math.max(...Object.values(col)); const extra = t.slice(last + 1).filter((x) => x && x !== "0").join(" ");
      const tot = v("total"); const total = tot && tot > 0 ? Math.round(tot) : area && pm2 ? Math.round(area * pm2) : null;
      const yellow = /FFFF00$/i.test(String(row[0]?.s?.fgColor?.rgb || ""));
      const roomsRaw = g("rooms"); const rooms = /евро|євро/i.test(roomsRaw + " " + type) ? 2 : num(roomsRaw);
      const status = yellow || BUSY.test(extra) ? "reserved" : area && pm2 ? "free" : "noprice";
      const note = [reno && `Ремонт: ${type || "тип не вказано"}`, reno && ready && (/готов/i.test(ready) ? "готова" : `готовність ${ready}`), m[5].trim(), extra].filter(Boolean).join(" · ");
      units.push({ house, street, kind, seg: reno ? segOf(type) : "x", no: `${m[1]}-${m[2]}-${m[3]}${m[4] ? ` (${m[4].trim()})` : ""}`, section: m[1], floor: Number(m[2]), rooms, area, pm2, total, type: "apartment", note, status });
    }
  }
  return { kind, units, houses: [...houses], bad, terms };
}

// Прайс одного дома (64 Жемчужина): номер дома — из имени файла или темы, строка квартиры начинается с этажа.
// Колонка «кол-во комнат» у квартир с ремонтом содержит тип ремонта; «квартиры с ремонтом» — в последней колонке.
function parseHouseXlsx(buf: Uint8Array, name: string, topic: string): Parsed | null {
  const house = Number((name.match(/^\s*(\d{1,3})\s*[жп]/i) || topic.match(/^\s*(\d{1,3})\s*(?:жемч|перл)/i) || [])[1]) || 0; if (!house) return null;
  const wb = XLSX.read(buf, { type: "array", cellStyles: true, sheetRows: 3000 }); const units: Unit[] = [], bad: string[] = [], terms: any = {};
  for (const sn of wb.SheetNames) { const ws: any = wb.Sheets[sn]; const r = XLSX.utils.decode_range(ws["!ref"] || "A1"); let col: Record<string, number> | null = null;
    for (let i = r.s.r; i <= r.e.r; i++) { const row: any[] = []; for (let c = 0; c <= Math.min(r.e.c, 25); c++) row.push(ws[XLSX.utils.encode_cell({ r: i, c })] || null);
      const t = row.map((c) => String(c?.w ?? c?.v ?? "").trim()); const line = t.filter(Boolean).join(" "); if (!line) continue;
      if (!col) { if (!t.some((x) => /номер/i.test(x)) || !t.some((x) => /метраж|площ/i.test(x))) continue; const m: Record<string, number> = {};
        t.forEach((x, k) => { if (/номер/i.test(x)) m.no = k; else if (/комнат|кімнат/i.test(x)) m.rooms = k; else if (/метраж|площ/i.test(x)) m.area = k; else if (/за\s*(?:1\s*)?м/i.test(x)) m.pm2 = k; else if (/общ|сумм|загальн/i.test(x)) m.total = k; });
        if (m.no == null || m.area == null || m.pm2 == null) return null; col = m; continue; }
      const m = t[col.no].match(UNIT); if (!m) { readTerms(line, terms); if (/\d+\s*-\s*\d+\s*-/.test(t[col.no])) bad.push(t[col.no]); continue; }
      const area = num(row[col.area]?.v), pm2 = num(row[col.pm2]?.v), tot = col.total == null ? null : num(row[col.total]?.v), type = col.rooms == null ? "" : t[col.rooms];
      const last = Math.max(...Object.values(col)); const extra = t.slice(last + 1).filter((x) => x && x !== "0").join(" "); const reno = /с\s*ремонт|з\s*ремонт/i.test(extra) || /стандарт|базов|прем|тип/i.test(type);
      const yellow = /FFFF00$/i.test(String(row[col.no]?.s?.fgColor?.rgb || "")); const rm = type.match(/^(\d)\s*(?:к|$)/i); const rest = extra.replace(/квартир\S*\s+[сз]\s+ремонт\S*/i, "").trim();
      units.push({ house, street: "", kind: "d", reno, seg: reno ? segOf(type) : "x", no: `${m[1]}-${m[2]}-${m[3]}${m[4] ? ` (${m[4].trim()})` : ""}`, section: m[1], floor: Number(m[2]), rooms: rm ? Number(rm[1]) : null, area: area == null ? null : Math.round(area * 100) / 100, pm2: pm2 || null,
        total: tot && tot > 0 ? Math.round(tot) : area && pm2 ? Math.round(area * pm2) : null, type: "apartment", status: yellow || BUSY.test(extra) ? "reserved" : area && pm2 ? "free" : "noprice",
        note: [reno && `Ремонт: ${type || "тип не вказано"}`, m[5].trim(), rest].filter(Boolean).join(" · ") }); } }
  return units.length ? { kind: "d", units, houses: [house], bad, terms } : null;
}
// условия рассрочки из текстовой строки файла
function readTerms(line: string, terms: any) {
  if (!/рассрочк|розстрочк|взнос|внесок|остаток|залишок/i.test(line)) return;
  const mo = line.match(/до\s*(\d{1,3})\s*мес/i); if (mo) terms.months = Number(mo[1]);
  const pv = line.match(/(?:взнос|внесок)[^\d%]*(\d{1,2})\s*%/i); if (pv) terms[/премиум|преміум/i.test(line) && !/базов|стандарт/i.test(line) ? "prem" : "base"] = Number(pv[1]);
  const rt = line.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:в\s*год|годов|річн|на\s*рік)/i); if (rt && !pv) terms.rate = Number(rt[1].replace(",", "."));
}

async function parseDocx(buf: Uint8Array, name: string, topic: string): Promise<Parsed> {
  const zip = await JSZip.loadAsync(buf); const xml = await zip.file("word/document.xml")!.async("string");
  const dec = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const text = (s: string) => dec(s.replace(/<\/w:p>/g, " ").replace(/<w:(?:tab|br)[^>]*>/g, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  const house = Number((text(xml).match(/(\d{1,3})\s*(?:жемчужин|перлин)/i) || name.match(/^(\d{1,3})\s*[жп]/i) || topic.match(/(\d{1,3})/) || [])[1]) || 0;
  const units: Unit[] = [], bad: string[] = []; let pcts: number[] = [], pIdx: number[] = [], fullIdx = 5;
  for (const tr of xml.split(/<w:tr[ >]/).slice(1)) {
    const body = tr.split("</w:tr>")[0]; const cells = body.split(/<w:tc[ >]/).slice(1).map((c) => text("<" + c));
    if (cells.some((c) => /при\s*100/i.test(c))) { pcts = []; pIdx = []; cells.forEach((c, i) => { if (/при\s*100/i.test(c)) { fullIdx = i; return; } const m = c.match(/^(\d{1,2})\s*%$/); if (m) { pcts.push(Number(m[1])); pIdx.push(i); } }); continue; }
    const fl = (cells[0] || "").match(/(\d{1,2})\s*(?:этаж|поверх)/i); if (!fl) continue;
    const sec = ((cells[1] || "").match(/\d+/) || [])[0] || "", no = (cells[2] || "").trim(), type = cells[3] || "";
    const area = num(cells[4]), pm2 = num(cells[fullIdx]); const byPct: Record<string, number> = {};
    pcts.forEach((p, k) => { const x = num(cells[pIdx[k]]); if (x) byPct[String(p)] = x; });
    if (!no || !area || !sec) { bad.push(cells.join("|").slice(0, 80)); continue; }
    const office = /офис|офіс|помещ|приміщ|коммер|комер/i.test(type); const rm = type.match(/^(\d)\s*к/i);
    const busy = /w:fill="FFFF00"|w:highlight w:val="yellow"|<w:strike\/>/i.test(body) || BUSY.test(cells.slice(pIdx.length ? Math.max(...pIdx) + 1 : 10).join(" "));
    units.push({ house, street: "", kind: "d", seg: office ? "o" : "x", no, section: sec, floor: Number(fl[1]), rooms: office ? null : rm ? Number(rm[1]) : /студ|смарт/i.test(type) ? 0 : null, area, pm2, total: pm2 ? Math.round(area * pm2) : null,
      type: office ? "commercial" : "apartment", note: office ? "офісне приміщення" : "", status: busy ? "reserved" : pm2 ? "free" : "noprice", byPct });
  }
  if (!house) bad.push("не найден номер дома");
  return { kind: "d", units: house ? units : [], houses: house ? [house] : [], bad, terms: {}, pcts };
}

// ---------- условия рассрочки ----------
const TERMS = [12, 24, 36, 48, 60, 72, 84];
function renoPlan(t: any) {
  const steps = [...new Set([...TERMS.filter((m) => m < t.months), t.months])];
  const v = (q: string, pct: number, label: string) => steps.map((m) => ({ first_pct: pct, months: m, annual_rate: t.rate, queue: q, queue_label: label }));
  return { seg_chips: true, default_idx: steps.length - 1, variants: [...v("base", t.base, "Базовий / Стандарт"), ...v("prem", t.prem, "Преміум")],
    note: `Квартири з ремонтом: розстрочка до ${t.months} міс., залишок під ${t.rate}% річних. Перший внесок: «базовий» і «стандарт» — від ${t.base}%, «преміум» (і якщо тип ремонту не вказано) — від ${t.prem}%.` };
}
// inst (meta.kadorr.installment) — решение владелицы 28.12: { months: [...], grace: 12, rate: 9 }: год без процентов, остаток под 9% годовых
function docPlan(units: Unit[], pcts: number[], inst: any = null) {
  // удорожание по каждому ПВ — для фильтров; точная цена м² квартиры при этом ПВ — из файла (nb_units.price_increase_note)
  const variants = pcts.map((p) => { const k = units.filter((u) => u.pm2 && u.byPct?.[p]).map((u) => u.byPct![p] / u.pm2! - 1).sort((a, b) => a - b); return { first_pct: p, markup_pct: Math.round((k[Math.floor(k.length / 2)] || 0) * 10000) / 100 }; });
  if (inst?.months?.length) { const all = variants.flatMap((v) => inst.months.map((m: number) => ({ ...v, months: m, ...(m > (inst.grace || 0) && inst.rate ? { annual_rate: inst.rate, ...(inst.grace ? { grace_months: inst.grace } : {}) } : {}) })));
    return { variants: all, default_idx: all.length - 1, note: inst.note || undefined }; }
  return { variants, default_idx: Math.max(0, variants.length - 1), note: "Ціна м² залежить від першого внеску — береться з прайсу забудовника для кожної квартири. Строк розстрочки в прайсі не вказано." };
}
// условия, указанные в самом прайсе дома (64): один ПВ на все квартиры, срок — ступенями до максимального
function housePlan(t: any) {
  const steps = [...new Set([...TERMS.filter((m) => m < t.months), t.months])];
  return { variants: steps.map((m) => ({ first_pct: t.base, months: m, ...(t.rate ? { annual_rate: t.rate } : {}) })), default_idx: steps.length - 1, note: `Розстрочка до ${t.months} міс., перший внесок від ${t.base}%${t.rate ? `, залишок під ${t.rate}% річних` : ""} (з прайсу забудовника).` };
}
const RULES = [{ key: "^kd\\|r\\|base\\|", queue: "base" }, { key: "^kd\\|r\\|prem\\|", queue: "prem" }];
function calcOf(u: Unit, plan: any) {
  if (u.status !== "free" || u.total == null) return null; let vs: any[] = plan?.variants || [];
  if (vs.some((v) => v.queue)) vs = vs.filter((v) => v.queue === u.seg);
  const def = plan?.variants?.[plan?.default_idx || 0]; const min = Math.min(...vs.map((v) => Number(v.first_pct) || 0));
  const v = vs.find((x) => x.first_pct === def?.first_pct && x.months === def?.months) || vs.filter((x) => (Number(x.first_pct) || 0) === min).sort((a, b) => (Number(b.months) || 0) - (Number(a.months) || 0))[0] || {};
  const pct = Number(v.first_pct) || 0, m = Number(v.months) || 0, r = (Number(v.annual_rate) || 0) / 1200;
  const exact = u.byPct?.[String(pct)]; const price = exact ? u.area! * exact : u.total * (1 + (Number(v.markup_pct) || 0) / 100) + (u.area || 0) * (Number(v.markup_m2) || 0);
  // с льготным периодом (grace_months) monthly — платёж первых месяцев (без процентов), monthly2 — после них
  const g = r && Number(v.grace_months) > 0 ? Number(v.grace_months) : 0;
  const first = price * pct / 100, rest = price - first; const mon = m > 0 && rest > 0 ? (r && !g ? rest * r / (1 - Math.pow(1 + r, -m)) : rest / m) : null;
  return { base: Math.round(u.total), price: Math.round(price), first_pct: pct, first: Math.round(first), rest: Math.round(rest), months: m || null, monthly: mon == null ? null : Math.round(mon), full_price: Math.round(u.total), variants: vs.length,
    ...(g && m > g && rest > 0 ? { grace: g, months2: m - g, monthly2: Math.round(rest * (m - g) / m * r / (1 - Math.pow(1 + r, -(m - g)))) } : {}) };
}

// ---------- дома в CRM ----------
const streetOf = (house: number, street: string) => /сахаров/i.test(street) ? "Сахарова" : /краснов/i.test(street) || (house >= 60 && house <= 68 && house !== 64) ? "Краснова" : street;
const districtOf = (house: number, street: string) => /Сахарова/.test(street) ? "Пересыпский" : /Краснова/.test(street) || house === 64 ? "Хаджибейский" : house === 70 ? "Киевский" : house === 9 ? "Приморский" : null;
async function ensureSource(srcs: any[], house: number, street: string, kind: Kind) {
  const found = srcs.find((s) => Number(s.meta?.kadorr?.house) === house); if (found) return found;
  const st = streetOf(house, street), building = kind === "d" || house === 64 || house === 70; const district = districtOf(house, st);
  const row = { agency_id: AGENCY, category: "apartments", kind: "tg_private", title: `${house} Перлина${st ? ` (${st})` : ""}`, url: `https://t.me/c/${CHANNEL}`, handle: CHANNEL, active: true,
    meta: { branch: building ? "building" : "done", ...(district ? { district } : {}), ...(building ? {} : { payment: "both" }), unit_word: "section", kadorr: { house, street: st } } };
  const { data, error } = await db.from("nb_sources").insert(row).select("*").single(); if (error) throw new Error(error.message);
  srcs.push(data); return data;
}

async function storeHouse(src: any, units: Unit[], covered: Set<string>, terms: any, pcts: number[] | null, file: string, trigger: string, own: any = null) {
  const now = new Date().toISOString(); const { data: fr } = await db.from("nb_sources").select("meta").eq("id", src.id).single(); const meta: any = fr?.meta || src.meta || {};
  // условия меняем, только если они изменились в файле — правки администратора в калькуляторе не затираются
  const hasReno = units.some((u) => u.kind === "r"); if (meta.kadorr?.installment) own = null; // условия задала владелица — файл их не перебивает
  const sig = hasReno && terms ? JSON.stringify(terms) : own ? "own:" + JSON.stringify(own) : pcts?.length ? "pct:" + pcts.join() : null;
  if (sig && sig !== meta.kadorr?.terms) { const months = meta.plan?.variants?.[0]?.months, text = meta.plan?.client_text; meta.plan = hasReno ? renoPlan(terms) : own ? housePlan(own) : docPlan(units.filter((u) => u.kind === "d"), pcts!, meta.kadorr?.installment);
    if (!hasReno && !own && months && !meta.kadorr?.installment) meta.plan.variants.forEach((v: any) => v.months = months); // срок, который вписал администратор, сохраняем
    if (text) meta.plan.client_text = text; // описание для презентации сохраняем
    if (hasReno) meta.queue_rules = RULES; meta.kadorr = { ...meta.kadorr, terms: sig };
    const d = meta.plan.variants[meta.plan.default_idx]; meta.first_pct = d.first_pct; if (d.months) meta.months = d.months; }
  const { data: old } = await db.from("nb_units").select("id,unit_key,unit_no,total_price,status,price_history,condition,first_seen_at").eq("nb_source_id", src.id).limit(5000);
  const bare = (k: string) => k.replace(/^kd\|(\w)\|\w+\|/, "$1|"); const oldBy = new Map((old || []).map((o: any) => [bare(o.unit_key), o]));
  let nNew = 0, nSold = 0, nChanged = 0; const seen = new Set<string>(); const ins: any[] = [], upd: any[] = [];
  for (const u of units) {
    const key = `kd|${u.kind}|${u.seg}|${u.no}`, b = bare(key); if (seen.has(b)) continue; seen.add(b);
    const o: any = oldBy.get(b); const c = calcOf(u, meta.plan); let hist = o?.price_history || [];
    if (o && u.total != null && o.total_price != null && Number(o.total_price) !== u.total) { hist = [...hist, { at: now, from: Number(o.total_price), to: u.total }].slice(-20); nChanged++; }
    if (!o && u.status === "free") nNew++; if (o?.status === "free" && u.status !== "free") nSold++;
    const row: any = { agency_id: AGENCY, nb_source_id: src.id, unit_key: key, unit_no: u.no, complex_name: src.title, developer: "KADORR", section: u.section, floor: u.floor, rooms: u.rooms, area: u.area, price_m2: u.pm2, total_price: u.total, currency: "USD",
      property_type: u.type, note: u.note || null, status: u.status, availability: u.status === "free" ? "available" : u.status === "reserved" ? "reserved" : "unknown", condition: u.kind === "r" || u.reno ? "reno" : u.kind === "n" || u.reno === false ? "none" : null,
      price_increase_note: u.byPct && Object.keys(u.byPct).length ? Object.entries(u.byPct).map(([p, x]) => `${p}:${x}`).join(";") : null, has_price_increase: u.kind !== "n", calc: c, price_history: hist, first_payment_pct: c?.first_pct ?? null,
      first_payment_amount: c?.first ?? null, installment_months: c?.months ?? null, monthly_payment: c?.monthly ?? null, last_seen_at: now, sold_at: null, sheet_file: file.slice(0, 200), source: "Telegram (Кадор)", district: meta.district || null, updated_at: now };
    if (o) upd.push({ id: o.id, ...row, first_seen_at: o.first_seen_at }); else ins.push({ ...row, first_seen_at: now });
  }
  for (let i = 0; i < upd.length; i += 300) { const { error } = await db.from("nb_units").upsert(upd.slice(i, i + 300), { onConflict: "id" }); if (error) throw new Error(error.message); }
  for (let i = 0; i < ins.length; i += 300) { const { error } = await db.from("nb_units").insert(ins.slice(i, i + 300)); if (error) throw new Error(error.message); }
  // нет в новом файле — продана (строка остаётся в базе). Только для видов файлов, которые сейчас прочитаны полностью
  const gone = (old || []).filter((o: any) => o.status !== "sold" && !seen.has(bare(o.unit_key)) && covered.has(bare(o.unit_key)[0])).map((o: any) => o.id);
  if (gone.length) { nSold += gone.length; const { error } = await db.from("nb_units").update({ status: "sold", availability: "sold", sold_at: now, calc: null, updated_at: now }).in("id", gone); if (error) throw new Error(error.message); }
  const { data: cur } = await db.from("nb_units").select("status,condition").eq("nb_source_id", src.id).neq("status", "sold").limit(5000); const n = (f: (x: any) => boolean) => (cur || []).filter(f).length;
  const free = n((x) => x.status === "free"); meta.renovation = n((x) => x.condition === "reno" && x.status === "free") > 0;
  meta.kadorr = { ...meta.kadorr, free_reno: n((x) => x.status === "free" && x.condition === "reno"), free_bare: n((x) => x.status === "free" && x.condition !== "reno"), reserved: n((x) => x.status === "reserved"), noprice: n((x) => x.status === "noprice"), file };
  meta.sync = { at: now, ok: true, file, free, new: nNew, sold: nSold, changed: nChanged, trigger };
  await db.from("nb_sources").update({ meta, last_error: null, last_checked_at: now }).eq("id", src.id);
  if (nNew || nSold || nChanged) await db.from("nb_sync_log").insert({ agency_id: AGENCY, source_id: src.id, trigger, file_name: file.slice(0, 200), ok: true, units_free: free, units_new: nNew, units_sold: nSold, price_changed: nChanged });
  return { house: meta.kadorr.house, free, new: nNew, sold: nSold, changed: nChanged, reserved: meta.kadorr.reserved, noprice: meta.kadorr.noprice };
}

// ---------- Telegram ----------
const fileName = (m: any) => (m?.media?.document?.attributes || []).find((a: any) => a.fileName)?.fileName || "";
const topicOf = (m: any) => Number(m.replyTo?.replyToTopId || (m.replyTo?.forumTopic ? m.replyTo?.replyToMsgId : 0) || m.replyTo?.replyToMsgId || 1);
const stem = (n: string) => n.toLowerCase().replace(/\.\w+$/, "").replace(/[^a-zа-яіїєґ]+/g, "");
async function run(trigger: string, opt: { force?: boolean; dry?: boolean }) {
  const st: any = JSON.parse((await setting("kadorr_state")) || "{}"); const now = Date.now();
  if (!opt.force && !opt.dry && now - (Date.parse(st.checked || 0) || 0) < 120e3) return { ok: true, skipped: "recent", checked: st.checked, error: st.error || null };
  // Лента новостей читает Telegram той же сессией в :05 и :35 — одновременно с двух адресов нельзя, Telegram сбросит вход
  const half = (now / 60e3) % 30; if (half > 4.5 && half < 8) return { ok: true, skipped: "busy", checked: st.checked };
  // один запуск одновременно
  const iso = new Date(now).toISOString(); await db.from("crm_private_settings").upsert({ key: "kadorr_lock", value: "0" }, { onConflict: "key", ignoreDuplicates: true });
  const { data: got } = await db.from("crm_private_settings").update({ value: new Date(now + 90e3).toISOString() }).eq("key", "kadorr_lock").lt("value", iso).select("key");
  if (!got?.length) return { ok: true, skipped: "busy", checked: st.checked };
  let client: TelegramClient | undefined;
  try {
    const { data: acc } = await db.from("telegram_accounts").select("session,status").eq("agency_id", AGENCY).maybeSingle();
    if (!acc?.session || acc.status !== "connected") throw new Error("Telegram-аккаунт агентства не подключён (Ещё → Источники ленты)");
    client = new TelegramClient(new StringSession(acc.session), Number(await setting("tg_api_id")), await setting("tg_api_hash"), { connectionRetries: 2, timeout: 20 });
    client.setLogLevel("none" as any); await client.connect();
    let hash = st.access_hash;
    if (!hash) { for await (const d of client.iterDialogs({ limit: 600 })) { const e: any = (d as any).entity; if (e && String(e.id) === CHANNEL) { hash = String(e.accessHash); break; } } }
    if (!hash) throw new Error("Аккаунт агентства не состоит в чате Кадора");
    const peer = new Api.InputPeerChannel({ channelId: bigInt(CHANNEL), accessHash: bigInt(hash) });
    const msgs: any[] = [...await client.getMessages(peer, { limit: 100 }) as any[]];
    // файл темы мог уйти глубже 100 последних сообщений — проверяем его по номеру (если удалён из чата, не вернётся)
    const missing = (st.files || []).map((f: any) => Number(f.id)).filter((id: number) => !msgs.some((m) => m?.id === id));
    if (missing.length) msgs.push(...(await client.getMessages(peer, { ids: missing }) as any[]).filter(Boolean));
    const topics: Record<number, string> = { ...(st.topics || {}) };
    for (const m of [...msgs].sort((a, b) => a.id - b.id)) if (m.action?.title) topics[m.action.className === "MessageActionTopicCreate" ? m.id : topicOf(m)] = m.action.title;
    const docs = msgs.filter((m) => /\.(xlsx|xls|docx)$/i.test(fileName(m).trim())).sort((a, b) => b.id - a.id);
    const groups = new Map<number, any[]>(); for (const m of docs) { const t = topicOf(m); if (!groups.has(t)) groups.set(t, []); if (groups.get(t)!.length < 3) groups.get(t)!.push(m); }
    const sig = [...groups.values()].flat().map((m) => `${m.id}:${m.editDate || 0}`).sort().join(",");
    const save = (x: any) => db.from("crm_private_settings").upsert({ key: "kadorr_state", value: JSON.stringify({ ...st, access_hash: hash, topics, checked: new Date().toISOString(), ...x }) });
    if (sig === st.sig && !opt.force && !opt.dry) { await save({ error: st.warn || null }); await db.rpc("kadorr_touch"); return { ok: true, changed: false, checked: iso }; }
    if (!docs.length) throw new Error("В чате нет файлов Excel / Word");
    // разбор: по теме — самый свежий файл; более старый добавляем, только если он дополняет свежий (другой файл в те же сутки
    // или в свежем меньше половины домов старого — например, прислали только Сахарова)
    const used: { m: any; p: Parsed; name: string; topic: number }[] = []; const errors: string[] = [];
    for (const [topic, list] of groups) { let top: { m: any; p: Parsed } | null = null; const have = new Set<number>();
      for (const m of list) { const name = fileName(m).trim();
        if (top && stem(name) === stem(fileName(top.m)) && top.p.houses.length >= 2) continue;
        let p: Parsed; try { const buf = new Uint8Array(await client.downloadMedia(m, {}) as Uint8Array); p = /\.docx$/i.test(name) ? await parseDocx(buf, name, topics[topic] || "") : parseXlsx(buf, name); if (!p.units.length && !/\.docx$/i.test(name)) p = parseHouseXlsx(buf, name, topics[topic] || "") || p; }
        catch (e) { errors.push(`${name}: ${errText(e)}`); continue; }
        if (!p.units.length) { errors.push(`${name}: не нашли квартир`); continue; }
        if (p.bad.length) errors.push(`${name}: не разобраны строки ${p.bad.slice(0, 5).join("; ")}`);
        if (!top) { top = { m, p }; p.houses.forEach((h) => have.add(h)); used.push({ m, p, name, topic }); continue; }
        const extra = p.houses.filter((h) => !have.has(h)); if (!extra.length || p.kind !== top.p.kind) { if (p.kind !== top.p.kind && extra.length) { extra.forEach((h) => have.add(h)); used.push({ m, p: { ...p, houses: extra, units: p.units.filter((u) => extra.includes(u.house)) }, name, topic }); } continue; }
        if (top.m.date - m.date < 86400 || have.size < p.houses.length / 2) { extra.forEach((h) => have.add(h)); used.push({ m, p: { ...p, houses: extra, units: p.units.filter((u) => extra.includes(u.house)) }, name, topic }); }
      } }
    // дом + вид файла → самый свежий файл
    used.sort((a, b) => b.m.id - a.m.id); const taken = new Set<string>(); const byHouse = new Map<number, { units: Unit[]; files: Set<string>; pcts: number[] | null; own?: any }>(); let terms: any = null;
    for (const x of used) { if (!terms && x.p.kind === "r" && x.p.terms?.months && x.p.terms.base && x.p.terms.rate != null) terms = { months: x.p.terms.months, rate: x.p.terms.rate, base: x.p.terms.base, prem: x.p.terms.prem ?? x.p.terms.base };
      for (const h of x.p.houses) { const k = `${h}|${x.p.kind}`; if (taken.has(k)) continue; taken.add(k); if (!byHouse.has(h)) byHouse.set(h, { units: [], files: new Set(), pcts: null });
        const g = byHouse.get(h)!; g.units.push(...x.p.units.filter((u) => u.house === h)); g.files.add(x.name); if (x.p.pcts?.length) g.pcts = x.p.pcts; if (x.p.kind === "d" && x.p.terms?.months && x.p.terms.base) g.own = x.p.terms; } }
    if (opt.dry) return { ok: true, dry: true, topics, errors, terms, files: used.map((x) => ({ topic: x.topic, id: x.m.id, name: x.name, kind: x.p.kind, houses: x.p.houses.map((h) => { const u = x.p.units.filter((y) => y.house === h); const n = (s: string) => u.filter((y) => y.status === s).length; return `${h}: всего ${u.length}, своб ${n("free")}, бронь ${n("reserved")}, без цены ${n("noprice")}`; }), pcts: x.p.pcts })), sample: used.flatMap((x) => x.p.units.filter((_, i) => i % 23 === 0)) };
    if (!terms) terms = st.terms || null;
    const { data: srcs0 } = await db.from("nb_sources").select("*").eq("agency_id", AGENCY).not("meta->kadorr", "is", null); const srcs = srcs0 || [];
    // «нет в файле = продана» — только для видов файлов, которые прочитаны, и если ни один файл не сломан
    const covered = new Set<string>(errors.some((e) => !/не разобраны строки/.test(e)) ? [] : used.map((x) => x.p.kind));
    const results: any[] = [];
    for (const h of [64, 70]) await ensureSource(srcs, h, "", "d"); // строящиеся есть в списке всегда, даже пока файла нет
    for (const [h, g] of byHouse) { const src = await ensureSource(srcs, h, g.units.find((u) => u.street)?.street || "", g.units[0]?.kind || "r"); results.push(await storeHouse(src, g.units, covered, terms, g.pcts, [...g.files].join(", "), trigger, g.own || null)); }
    if (covered.size) for (const s of srcs) if (!byHouse.has(Number(s.meta?.kadorr?.house)) && s.meta?.sync && s.meta?.branch !== "building") results.push(await storeHouse(s, [], covered, null, null, s.meta.sync.file || "", trigger));
    const warn = errors.join(" | ").slice(0, 500) || null;
    await save({ sig, terms, files: used.map((x) => ({ topic: x.topic, id: x.m.id, name: x.name })), warn, error: warn }); await db.rpc("kadorr_touch");
    return { ok: true, changed: true, checked: iso, results, warn };
  } catch (e) {
    const error = errText(e); await db.from("crm_private_settings").upsert({ key: "kadorr_state", value: JSON.stringify({ ...st, checked: new Date().toISOString(), error }) });
    return { ok: false, error, checked: st.checked };
  } finally { try { await client?.disconnect(); await client?.destroy(); } catch { /* */ } await db.from("crm_private_settings").update({ value: "0" }).eq("key", "kadorr_lock"); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let body: any = {}; try { body = await req.json(); } catch { /* */ }
  const cron = req.headers.get("x-cron-secret");
  if (cron) { const sec = await setting("feed_sync_secret"); if (!sec || cron !== sec) return json({ error: "forbidden" }, 403); return json(await run("cron", { force: !!body.force, dry: !!body.dry })); }
  const auth = req.headers.get("Authorization") || ""; if (!auth.startsWith("Bearer ")) return json({ error: "Нужен вход в CRM" }, 401);
  const user = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const [{ data: isTech }, { data: agencyId }] = await Promise.all([user.rpc("crm_is_tech"), user.rpc("crm_agency_id")]);
  if (!isTech && Number(agencyId) !== AGENCY) return json({ error: "Нет доступа" }, 403);
  return json(await run("manager", {}));
});

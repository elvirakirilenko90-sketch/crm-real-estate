// v30 (08.12.2026): Грінвіч — «коммерция» в шахматке это тип помещения, а не статус (свободные помещения 1-го этажа больше не считаются проданными).
// v29 (08.12.2026): цвет статуса по легенде — с допуском на почти одинаковые оттенки (А10: проданные залиты 990000 вместо 980000);
//   variant.no_first_disc — сегмент без скидки на ПВ.
// v28 (07.12.2026 вечер): ручные картинки ЖК (manual) не стираются при обновлении материалов с Диска.
// v27 (07.12.2026): формат pk_codes (Удобний: 3-23-1 без колонки подписей); цвета статусов ЖК (meta.status_colors).
// Новобудови: еженедельное обновление наличия квартир и расчёт рассрочки по условиям каждого ЖК.
//
// Откуда берём квартиры (по ссылке nb_sources):
//   • Google Drive — CRM сама находит в папке ЖК файл-прайс / шахматку (или файл, который указал администратор);
//   • загруженный файл (action "upload") — Excel / CSV, который администратор прислал с телефона.
// Форматы: обычная таблица (строка = квартира) и «шахматка» (блоки «№ квартиры / Площадь / Цена 1 кв.м / Общая стоим.»).
// Квартира без цены в шахматке считается проданной / в брони (застройщики так её и «закрывают»).
//
// Условия рассрочки ЖК — nb_sources.meta.plan:
//   variants[] — варианты: first_pct (ПВ %), months (срок) или until («до даты» — срок пересчитывается сам),
//                markup_m2 (удорожание $/м²), markup_pct (удорожание %), annual_rate (% годовых на остаток)
//   default_idx — вариант по умолчанию; first_disc_from / first_disc_pct — «при ПВ от X% скидка Y% на сумму ПВ»
//   full_disc_pct — скидка при 100% оплате; note — как считать (текст для менеджеров)
// Ничего не удаляем: квартира, которой больше нет в прайсе, получает статус «sold» и дату.
//
// Визуализации и планировки из папки ЖК копируются в хранилище CRM — для презентаций без названия ЖК.
//
// Действия: sync {source_id} · upload {source_id, name, b64} · recalc {source_id} · media {source_id}
// По расписанию: заголовок x-cron-secret, за вызов — один ЖК (дольше всех не обновлявшийся).
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UA = { "User-Agent": "Mozilla/5.0 (compatible; CRMBot/1.0)", "Accept-Language": "uk,ru;q=0.9,en;q=0.8" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// ---------- числа ----------
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").replace(/\u00a0/g, " ").replace(/[^\d.,\-\s]/g, "").trim().replace(/\s+/g, "");
  if (!s || s === "-") return null;
  let n = s;
  if (s.includes(",") && s.includes(".")) n = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) n = /,\d{1,2}$/.test(s) && (s.match(/,/g) || []).length === 1 ? s.replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(".")) n = (s.match(/\./g) || []).length > 1 ? s.replace(/\./g, "") : s;
  const x = parseFloat(n);
  return Number.isFinite(x) ? x : null;
}
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.round(n); };

// ---------- квартира ----------
type Unit = { key: string; no: string; section: string | null; floor: number | null; rooms: number | null; area: number | null; pm2: number | null; total: number | null; note: string | null; type: string; free: boolean };
function roomsOf(t: string): number | null {
  const s = t.toLowerCase();
  if (/студ/.test(s)) return 0;
  // «2к квартира», «1ком», «3х к», «1-но к», «2-х кімн.» (\b в JS не работает с кириллицей — границы пишем явно)
  const m = s.match(/(?:^|[^\d])([1-6])\s*-?\s*(?:х|х\.|но|ти|ох|ух)?\s*(?:к(?![а-яіїє]{4})|ком|кім|кк)/) || s.match(/^([1-6])$/);
  return m ? Number(m[1]) : null;
}
const typeOf = (t: string) => /коммерц|комерц|нежил|нежитл|офис|офіс|паркинг|паркінг|кладов|комор/i.test(t) ? "commercial" : "apartment";
const BUSY = /продан|sold|брон|резерв|reserved|аванс|зайнят|занят|инвест|інвест|не\s*прода/i;

// ---------- цвета ячеек: статус по легенде шахматки («Свободно / Бронь / Аванс / Продано») ----------
// Многие застройщики отмечают бронь и продажу заливкой ячейки. Ищем на листе легенду, запоминаем цвет каждого статуса,
// затем у каждой квартиры смотрим цвет её номера / цены. Если легенды нет — статус определяется по тексту и цене, как раньше.
type St = (r: number, c: number) => "free" | "busy" | null;
const LEG_FREE = /^(свободн|вільн|в\s*продаж|в\s*наявн|наявн|доступн|продается|продається)/i;
const LEG_BUSY = /^(бронь|броня|заброн|резерв|аванс|продан|продаж$|продажа$|100\s*%|инвест|інвест|не\s*прода|оформл|договор|догов|внесено)/i;
function fillOf(cell: any): string | null {
  const s = cell?.s; if (!s) return null;
  const f = s.fgColor || s.bgColor; if (!f) return null;
  if (s.patternType && s.patternType === "none") return null;
  // цвета темы 0/1 без оттенка — это обычный белый фон и чёрный, не статус
  if (!f.rgb && f.theme != null && Number(f.theme) <= 1 && !f.tint) return null;
  const key = f.rgb ? String(f.rgb).slice(-6).toUpperCase() : f.theme != null ? `T${f.theme}:${Math.round((f.tint || 0) * 100)}` : null;
  return key && key !== "FFFFFF" && key !== "000000" ? key : null;
}
// v27: meta.status_colors = {free: ["92D050", …], reserved: ["FFFF00"]} — цвета статусов, заданные для ЖК (Удобний: зелёный = в продаже,
// жёлтый = бронь, без заливки = продано; в легенде застройщика подписана только бронь). Если задан цвет свободных —
// свободна только квартира этого цвета, любая другая заливка или её отсутствие = не в продаже.
function colorTools(ws: any, sc?: any): { st: St; legend: Record<string, string> } {
  const ref = ws?.["!ref"]; if (!ref) return { st: () => null, legend: {} };
  const rg = XLSX.utils.decode_range(ref);
  const at = (r: number, c: number) => { const R = r + rg.s.r, C = c + rg.s.c; return ws["!data"]?.[R]?.[C] ?? (Array.isArray(ws) ? ws[R]?.[C] : undefined) ?? ws[XLSX.utils.encode_cell({ r: R, c: C })]; };
  const free = Array.isArray(sc?.free) ? sc.free.map((x: string) => String(x).toUpperCase()) : [];
  if (free.length) {
    const busy = [...(sc.reserved || []), ...(sc.busy || []), ...(sc.sold || [])].map((x: string) => String(x).toUpperCase());
    const legend: Record<string, string> = {}; free.forEach((k: string) => legend[k] = "free"); busy.forEach((k: string) => legend[k] = "busy");
    return { st: (r, c) => { const col = fillOf(at(r, c)); return col && free.includes(col) ? "free" : "busy"; }, legend };
  }
  const votes: Record<string, { free: number; busy: number }> = {};
  const H = Math.min(rg.e.r - rg.s.r + 1, 1500), W = Math.min(rg.e.c - rg.s.c + 1, 60);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const cell = at(r, c); const t = String(cell?.w ?? cell?.v ?? "").trim(); if (!t || t.length > 30) continue;
    const kind = LEG_FREE.test(t) ? "free" : LEG_BUSY.test(t) ? "busy" : null; if (!kind) continue;
    // цвет у самой подписи или у соседней ячейки-образца
    const col = fillOf(cell) || fillOf(at(r, c - 1)) || fillOf(at(r, c + 1)); if (!col) continue;
    (votes[col] ||= { free: 0, busy: 0 })[kind]++;
  }
  const legend: Record<string, string> = {};
  for (const [k, v] of Object.entries(votes)) { if (v.free > v.busy * 2) legend[k] = "free"; else if (v.busy > v.free * 2) legend[k] = "busy"; }
  // v29: почти тот же цвет = тот же статус (А10: «Продано» в легенде 980000, а часть проданных залита 990000 — на глаз не отличить)
  const near = (col: string) => { if (legend[col]) return legend[col]; if (!/^[0-9A-F]{6}$/.test(col)) return null;
    for (const k of Object.keys(legend)) { if (!/^[0-9A-F]{6}$/.test(k)) continue; let d = 0; for (let i = 0; i < 6; i += 2) d += Math.abs(parseInt(col.slice(i, i + 2), 16) - parseInt(k.slice(i, i + 2), 16)); if (d <= 24) return legend[k]; }
    return null; };
  const st: St = (r, c) => { if (!Object.keys(legend).length) return null; const col = fillOf(at(r, c)); const v = col ? near(col) : null; return v ? v as any : null; };
  return { st, legend };
}
// Итоговый статус квартиры: цвет по легенде главнее текста; свободной считаем только квартиру с ценой
const decide = (textFree: boolean, hasPrice: boolean, colors: ("free" | "busy" | null)[]) => {
  const c = colors.find((x) => x); if (c === "busy") return false; if (c === "free") return hasPrice; return textFree;
};

// ---------- формат 1: шахматка ----------
const L_NO = /^(№\s*(квартир|кв|прим)|номер\s*(квартир|кв)|№$)/i;
const L_AREA = /^(площ|s\s*,?\s*м|метраж)/i;
const L_PM2 = /(цена|ціна|вартість|стоим).*(м2|м²|кв\.?\s*м|1\s*м)|^\$\s*\/\s*м/i;
const L_TOTAL = /(общая|загальна|итог|повна|полная|заг\.)|^(стоим|вартість|цена|ціна)\.?$/i;
const L_NOTE = /^(примеч|примітк|прим\.|тип|комнат|кімнат)/i;
const L_ROW = /^(этаж|поверх|стояк|секц|свободно|бронь|резерв|аванс|продан|продаж)/i;
function parseChess(rows: string[][], st: St = () => null): Unit[] & { textMarked?: number } {
  const out: Unit[] & { textMarked?: number } = []; const seen = new Set<string>(); let textMarked = 0;
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  for (let r = 0; r < rows.length; r++) {
    for (let lc = 0; lc < (rows[r] || []).length; lc++) {
      if (!L_NO.test(cell(r, lc))) continue;
      // строки блока ниже в той же колонке
      const at: Record<string, number> = {};
      for (let k = r + 1; k <= r + 7 && k < rows.length; k++) {
        const t = cell(k, lc);
        if (L_NO.test(t)) break;
        if (L_AREA.test(t) && at.area == null) at.area = k;
        else if (L_PM2.test(t) && at.pm2 == null) at.pm2 = k;
        else if (L_TOTAL.test(t) && at.total == null) at.total = k;
        else if (L_NOTE.test(t) && at.note == null) at.note = k;
      }
      if (at.area == null && at.total == null && at.pm2 == null) continue;
      // этаж — слева от подписи в этой строке
      let floor: number | null = null;
      for (let c = lc - 1; c >= Math.max(0, lc - 3) && floor == null; c--) { const m = cell(r, c).match(/(этаж|поверх)\s*(-?\d+)/i); if (m) floor = Number(m[2]); }
      // секция — ближайшая надпись выше
      let section: string | null = null;
      for (let k = r; k >= Math.max(0, r - 90) && !section; k--) {
        for (let c = Math.max(0, lc - 3); c <= lc + 14 && !section; c++) {
          const m = cell(k, c).match(/(?:секц\w*|секція|section|будинок|дом|буд\.?)\s*№?\s*(\d+)|(\d+)\s*секц/i);
          if (m) section = m[1] || m[2];
        }
      }
      for (let c = lc + 1; c < (rows[r] || []).length; c++) {
        const no = cell(r, c);
        if (!no) continue;
        if (L_NO.test(no) || L_ROW.test(no) || /продан/i.test(no)) { if (/этаж|поверх/i.test(no)) break; continue; }
        const area = at.area != null ? num(cell(at.area, c)) : null;
        const pm2 = at.pm2 != null ? num(cell(at.pm2, c)) : null;
        let total = at.total != null ? num(cell(at.total, c)) : null;
        // статус текстом прямо в ячейке цены («Продана», «РЕЗЕРВ») — застройщик ведёт статусы текстом
        const tTxt = at.total != null ? cell(at.total, c) : "", pTxt = at.pm2 != null ? cell(at.pm2, c) : "";
        if ((tTxt && num(tTxt) == null && BUSY.test(tTxt)) || (pTxt && num(pTxt) == null && BUSY.test(pTxt))) textMarked++;
        if ((total == null || total < 1000) && area && pm2) total = Math.round(area * pm2);
        const note = at.note != null ? cell(at.note, c) || null : null;
        if (area == null && total == null && pm2 == null && !note) continue;
        const sec = section || (no.match(/^(\d+)[.\-]/) || [])[1] || null;
        const fl = floor ?? (no.match(/(\d+)\.(\d+)\.(\d+)$/) ? Number(no.match(/(\d+)\.(\d+)\.(\d+)$/)![2]) : null);
        const key = `${sec || ""}|${no}`;
        if (seen.has(key)) continue; seen.add(key);
        const free = decide(!!(total || pm2) && !BUSY.test(note || ""), !!(total || pm2), [st(r, c), at.total != null ? st(at.total, c) : null, at.pm2 != null ? st(at.pm2, c) : null, at.area != null ? st(at.area, c) : null]);
        out.push({ key, no, section: sec, floor: fl, rooms: roomsOf(note || ""), area, pm2, total, note, type: typeOf(note || no), free });
      }
    }
  }
  out.textMarked = textMarked;
  return out;
}

// ---------- формат 4: шахматка «по этажам» (Times): строка «2 поверх | 1-2-1 | 1-2-2 …», ниже «Площа», «Вартість м²», «Заг. вартість» ----------
// Включается только для ЖК с meta.chess = "floor_rows", чтобы не влиять на разбор других шахматок.
const FL_ROW = /^(-?\d+)\s*(?:поверх|этаж)/i;
function parseFloorRows(rows: string[][], st: St = () => null): Unit[] {
  const out: Unit[] = []; const seen = new Set<string>();
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  for (let r = 0; r < rows.length; r++) {
    const m = cell(r, 0).match(FL_ROW); if (!m) continue;
    const floor = Number(m[1]); const at: Record<string, number> = {};
    for (let k = r + 1; k <= r + 4 && k < rows.length; k++) {
      const t = cell(k, 0); if (FL_ROW.test(t)) break;
      if (L_AREA.test(t) && at.area == null) at.area = k; else if (L_PM2.test(t) && at.pm2 == null) at.pm2 = k; else if (L_TOTAL.test(t) && at.total == null) at.total = k;
    }
    if (at.area == null) continue;
    for (let c = 1; c < (rows[r] || []).length; c++) {
      const no = cell(r, c); if (!no || FL_ROW.test(no)) continue;
      const area = num(cell(at.area, c)); const pm2 = at.pm2 != null ? num(cell(at.pm2, c)) : null;
      let total = at.total != null ? num(cell(at.total, c)) : null;
      if ((total == null || total < 1000) && area && pm2) total = Math.round(area * pm2);
      const office = /^оф/i.test(no); const sec = (no.match(/(\d+)-\d+-/) || [])[1] || null;
      const key = `${sec || ""}|${no}`; if (seen.has(key)) continue; seen.add(key);
      const hasPrice = !!(total && total >= 5000);
      const free = decide(hasPrice, hasPrice, [st(r, c), at.total != null ? st(at.total, c) : null, at.pm2 != null ? st(at.pm2, c) : null, st(at.area, c)]);
      out.push({ key, no, section: sec, floor, rooms: null, area, pm2: pm2 ?? (total && area ? Math.round(total / area) : null), total: total || null, note: office ? "Офіс" : null, type: office || floor <= 1 ? "commercial" : "apartment", free });
    }
  }
  return out;
}

// ---------- формат 5: шахматка «пары» (Грінвіч, Degas): строка «6 ЭТАЖ | 1.601 | 2-комн | 1.602 | Продано …»,
// ниже «площадь | м2», «цена | цена м²», «Планировка» (ссылка на PDF планировки квартиры). Статус — текстом рядом с номером:
// «Продано / Инвесторская / коммерция» — не в продаже, тип квартиры («1-комн», «смарт») — свободна.
// Под шахматкой — калькулятор: «Первый взнос в %» → цена м² для каждого ПВ и сроки 12/24/36 — из него берём условия рассрочки.
// Включается только для ЖК с meta.chess = "dot_pairs".
const DOT_NO = /^\d{1,2}\.\d{3}(?:\s*\/\s*\d{1,2}[.,]\d{3})?$/;
const DOT_FL = /^(-?\d{1,2})\s*(?:этаж|поверх)/i;
// «коммерция» — тип помещения, а не статус: свободна она или продана, видно по слову «Продано» (Грінвіч, 08.12.2026)
const DOT_BUSY = /продан|инвест|бронь|резерв|не\s*прод/i;
type DotCalc = { base_pm2: number; months: number[]; rows: { pct: number; pm2: number }[]; gifts: string[] };
// Состояние разбора — своё у каждого запроса (раньше было общим на модуль: при одновременном обновлении нескольких ЖК
// запросы перебивали друг другу формат шахматки — 02.12.2026 так «пропали» свободные квартиры Грінвіча и Times).
type Ctx = { chess: string; links: Record<string, string>; calc: DotCalc | null; budget: number; sc?: any };
const newCtx = (src: any): Ctx => ({ chess: String(src?.meta?.chess || ""), links: {}, calc: null, budget: 1200, sc: src?.meta?.status_colors || null });
function linkAt(ws: any, r: number, c: number): string | null {
  if (!ws) return null; const rg = XLSX.utils.decode_range(ws["!ref"] || "A1"); const R = r + rg.s.r, C = c + rg.s.c;
  const cell = ws["!data"]?.[R]?.[C] ?? ws[XLSX.utils.encode_cell({ r: R, c: C })];
  const t = String(cell?.l?.Target || ""); return (t.match(/\/d\/([A-Za-z0-9_-]{20,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{20,})/) || [])[1] || null;
}
function parseDots(rows: string[][], ws: any, ctx: Ctx): Unit[] {
  const out: Unit[] = []; const seen = new Set<string>();
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  for (let r = 0; r < rows.length; r++) {
    let floor: number | null = null;
    for (let c = 0; c < 4 && floor == null; c++) { const m = cell(r, c).match(DOT_FL); if (m) floor = Number(m[1]); }
    if (floor == null) continue;
    const row = rows[r] || [];
    for (let c = 0; c < row.length; c++) {
      const no = cell(r, c).replace(/\s+/g, ""); if (!DOT_NO.test(no)) continue;
      // статус / тип — ближайшая текстовая ячейка справа (у объединённых квартир «2.605/2.606» через пустую)
      let status = ""; for (let k = c + 1; k <= c + 2 && !status; k++) { const t = cell(r, k); if (t && !DOT_NO.test(t.replace(/\s+/g, ""))) status = t; }
      const num1 = (rr: number) => { for (let k = c; k <= c + 1; k++) { const n = num(cell(rr, k)); if (n != null) return n; } return null; };
      const area = num1(r + 1); const total = num(cell(r + 2, c));
      let pm2: number | null = null; for (let k = c + 1; k <= c + 2 && pm2 == null; k++) { const n = num(cell(r + 2, k)); if (n != null && n >= 100 && n < 5000) pm2 = n; }
      const plan = linkAt(ws, r + 3, c) || linkAt(ws, r + 3, c + 1);
      const sec = (no.match(/^(\d{1,2})\./) || [])[1] || null;
      const key = `${sec || ""}|${no}`; if (seen.has(key)) continue; seen.add(key);
      const busy = !status || DOT_BUSY.test(status); const hasPrice = !!(total && total >= 5000);
      if (plan) ctx.links[no] = plan;
      out.push({ key, no, section: sec, floor, rooms: /смарт|студ/i.test(status) ? 0 : roomsOf(status), area: area || null, pm2: pm2 ?? (total && area ? Math.round(total / area) : null), total: hasPrice ? total : null,
        note: status || null, type: /коммерц|комерц/i.test(status) || floor <= 0 && /коммерц/i.test(status) ? "commercial" : "apartment", free: !busy && hasPrice });
    }
  }
  // калькулятор: строка «Цена м2 при 100%», строка сроков (12 / 24 / 36), строки «… | 40% | …» с ценой м² и подарками
  let base: number | null = null; const months: number[] = []; const calcRows: { pct: number; pm2: number }[] = []; const gifts: string[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    const bi = row.findIndex((x) => /цена\s*м2\s*при\s*100/i.test(String(x))); if (bi >= 0) for (let k = bi + 1; k < bi + 6 && base == null; k++) { const n = num(row[k]); if (n && n > 100) base = n; }
    if (!months.length) { const ms = row.map((x) => String(x).trim()).filter((x) => /^(6|12|18|24|30|36|48|60)$/.test(x)).map(Number); if (ms.length >= 2 && row.some((x) => String(x).trim() === "") ) { const r2 = (rows[r + 1] || []).join(" "); if (/месяц|місяц/i.test(r2)) months.push(...ms); } }
    const pi = row.findIndex((x) => /^\d{2,3}\s*%$/.test(String(x).trim()));
    if (pi > 0 && base) { const pct = Number(String(row[pi]).replace(/\D/g, "")); const pm2 = (() => { for (let k = pi - 1; k >= Math.max(0, pi - 3); k--) { const n = num(row[k]); if (n && n > 100 && n < 5000) return n; } return null; })();
      if (pm2 && pct > 0 && pct < 100 && !calcRows.some((x) => x.pct === pct)) calcRows.push({ pct, pm2 });
      for (const x of row) { const t = String(x).trim(); if (/подар/i.test(t) && !gifts.includes(`${pct}%: ${t}`)) gifts.push(`${pct}%: ${t}`); } }
    for (const x of row) { const t = String(x).trim(); if (/^\(\+\).*подар/i.test(t) && !gifts.includes(t)) gifts.push(t); }
  }
  if (base && calcRows.length && months.length && !ctx.calc) ctx.calc = { base_pm2: base, months, rows: calcRows, gifts };
  return out;
}

// ---------- формат 6: шахматка «коды» (Одеська Чайка): ячейка «№5.3.4(19)» = блок.поверх.стояк(номер квартиры),
// над ней «1-но ком.», ещё выше «ціна,м2» (число), под ней цена квартиры или «продано / бронь / шоурум».
// Площадь — ближайшее число слева в строке номера или строке над ней (у каждой группы этажей своя колонка площади).
// Статус: текст под номером + заливка по легенде (красный — продано, жёлтый — бронь). Секция — из заголовка «13 секція …».
// Включается только для ЖК с meta.chess = "hash_codes".
const HC_NO = /^№\s*(\d+)\.(\d+)\.(\d+)\s*\(\s*(\d+)\s*\)\s*(.*)$/;
const HC_BUSY = /прода|прдано|бронь|резерв|шоурум|шоу-рум|не\s*прод/i;
function parseHash(rows: string[][], st: St = () => null): Unit[] {
  const out: Unit[] = []; const seen = new Set<string>();
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  const isNo = (t: string) => HC_NO.test(t);
  let section: string | null = null;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    for (const x of row) { const m = String(x).match(/^(\d{1,2})\s*секц/i); if (m) { section = m[1]; break; } }
    for (let c = 0; c < row.length; c++) {
      const m = cell(r, c).match(HC_NO); if (!m) continue;
      const floor = Number(m[2]), pos = Number(m[3]), flat = m[4], extra = m[5].trim();
      const below = cell(r + 1, c); const roomsTxt = cell(r - 1, c);
      let pm2: number | null = null;
      for (let k = r - 1; k >= Math.max(0, r - 4) && pm2 == null; k--) { if (isNo(cell(k, c))) break; const n = num(cell(k, c)); if (n != null && n >= 300 && n < 5000) pm2 = n; }
      const hint = roomsTxt.match(/(\d{3,4})\s*\$/); if (pm2 == null && hint) pm2 = Number(hint[1]);
      let area: number | null = null;
      for (let k = c - 1; k >= 0 && area == null; k--) for (const rr of [r, r - 1]) { const t = cell(rr, k); const n = /^\d{2,3}([.,]\d+)?$/.test(t) ? num(t) : null; if (n != null && n >= 15 && n <= 250) { area = n; break; } }
      const bn = /[a-zа-яіїє]{4}/i.test(below.replace(/у\.?\s*[еоe]\.?|\$/gi, "")) ? null : num(below);
      let total = bn != null && bn >= 5000 ? bn : null;
      if (total && pm2 && !area) area = Math.round(total / pm2 * 100) / 100;
      if (!total && area && pm2 && !below) total = null; // пустая ячейка цены — квартиры нет в продаже
      const busy = HC_BUSY.test(below) || [st(r, c), st(r + 1, c)].includes("busy");
      const sec = section; const no = flat;
      const key = `${sec || ""}|${no}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ key, no, section: sec, floor, rooms: roomsOf(roomsTxt), area, pm2: pm2 ?? (total && area ? Math.round(total / area) : null), total,
        note: [`№${m[1]}.${m[2]}.${m[3]}`, `стояк ${pos}`, roomsTxt.replace(/\d{3,4}\s*\$/, "").trim(), extra, busy && below && !num(below) ? below : ""].filter(Boolean).join(" · "),
        type: "apartment", free: !busy && !!total });
    }
  }
  return out;
}

// ---------- формат 3: шахматка без подписей (номер вида «2-1/6/1», ниже площадь, статус, цена, цена м²) ----------
const CODE = /^\d+(?:-\d+)?\/\d+\/\d+$/;
// v27 (07.12.2026): Удобний — шахматка без колонки подписей, коды «ПК-этаж-номер» (3-23-1), под кодом площадь, цена м², сумма
const CODE_D = /^\d{1,2}-\d{1,2}-\d{1,2}$/;
// включается только для ЖК с meta.chess = "pk_codes" (Удобний), остальные шахматки разбираются как раньше
function parseCodes(rows: string[][], st: St = () => null, dash = false): Unit[] {
  const isCode = (t: string) => CODE.test(t) || (dash && CODE_D.test(t));
  const out: Unit[] = []; const seen = new Set<string>();
  const cell = (r: number, c: number) => String(rows[r]?.[c] ?? "").trim();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.filter((x) => isCode(String(x).trim())).length < 2) continue;
    for (let c = 0; c < row.length; c++) {
      const no = cell(r, c); if (!isCode(no)) continue;
      const [sec, fl] = no.includes("/") ? no.split("/") : no.split("-");
      let area: number | null = null, total: number | null = null, pm2: number | null = null, status = "";
      for (let k = r + 1; k <= r + 5 && k < rows.length; k++) {
        const t = cell(k, c); if (isCode(t)) break; if (!t) continue;
        const n = num(t);
        if (n == null || /[a-zа-яіїє]{3}/i.test(t)) { if (!status) status = t; continue; }
        if (area == null && n > 10 && n < 600 && /[.,]\d/.test(t)) area = n;
        else if (n >= 5000) total = total ?? n;
        else if (n >= 200 && n < 5000) pm2 = pm2 ?? n;
        else if (area == null && n > 10 && n < 600) area = n;
      }
      if (total == null && area && pm2) total = Math.round(area * pm2);
      const key = `${sec}|${no}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ key, no, section: sec, floor: Number(fl), rooms: null, area, pm2, total: total || null, note: status || null, type: "apartment", free: decide(!!(total && total >= 5000) && !BUSY.test(status), !!(total && total >= 5000), [st(r, c), st(r + 1, c), st(r + 3, c)]) });
    }
  }
  return out;
}

// ---------- формат 2: обычная таблица ----------
const G: Record<string, RegExp> = {
  no: /^(№|номер|n|no\.?|кв\.?|квартира|unit|лот|актив|об'?єкт|объект)\b|№/i,
  rooms: /комнат|кімнат|rooms?\b|к-сть/i,
  area: /площ|м2|м²|sq|area|метраж/i,
  floor: /этаж|поверх|floor/i,
  section: /секц|корпус|будин|дом\b|section|block|черг|очеред/i,
  pm2: /(цена|ціна|стоим|вартість|price).*(м2|м²|кв\.?\s*м|m2)|за\s*м|\$\s*\/\s*м/i,
  total: /(общ|загальн|итог|повн|полн|total|сумма)|^(цена|ціна|стоимость|вартість|price)\b(?!.*(м2|м²|за))/i,
  status: /статус|status|налич|наявн|бронь|продан/i,
  note: /примеч|примітк|тип|комментар|коментар/i,
};
function parseTable(rows: string[][], st: St = () => null): Unit[] {
  let h = 0, best = -1;
  rows.slice(0, 20).forEach((r, i) => { const s = r.filter((c) => Object.values(G).some((g) => g.test(c))).length; if (s > best) { best = s; h = i; } });
  if (best < 2) return [];
  const head = rows[h] || []; const idx: Record<string, number> = {}; const used = new Set<number>();
  for (const k of ["pm2", "total", "area", "rooms", "floor", "section", "status", "note", "no"]) {
    const j = head.findIndex((c, i) => !used.has(i) && G[k].test(String(c).trim()));
    idx[k] = j; if (j >= 0) used.add(j);
  }
  if (idx.area < 0 && idx.total < 0) return [];
  const out: Unit[] = []; const seen = new Set<string>();
  for (let ri = h + 1; ri < rows.length; ri++) {
    const r = rows[ri];
    const g = (k: string) => idx[k] >= 0 ? String(r[idx[k]] ?? "").trim() : "";
    const area = num(g("area")), pm2 = num(g("pm2")); let total = num(g("total"));
    if ((total == null || total < 1000) && area && pm2) total = Math.round(area * pm2);
    if (!area && !total) continue;
    if (total != null && total < 3000 && !area) continue; // не цена квартиры
    const no = g("no") || ""; const status = g("status"); const note = g("note") || null;
    const key = `${g("section")}|${no || `${g("floor")}-${area}`}`;
    if (seen.has(key)) continue; seen.add(key);
    out.push({ key, no: no || "—", section: g("section") || null, floor: int(g("floor")), rooms: int(g("rooms")) ?? roomsOf(no + " " + (note || "")), area, pm2, total, note,
      type: typeOf(`${no} ${note || ""}`), free: decide(!!total && !BUSY.test(status), !!total, [idx.no >= 0 ? st(ri, idx.no) : null, idx.total >= 0 ? st(ri, idx.total) : null, idx.area >= 0 ? st(ri, idx.area) : null, st(ri, 0)]) });
  }
  return out;
}

// Читаем экономно: у функции 2 секунды процессора — без формул, стилей и с ограничением строк
const readWb = (buf: Uint8Array, styles = false) => XLSX.read(buf, { type: "array", dense: true, cellDates: false, cellFormula: false, cellHTML: false, cellNF: false, cellStyles: styles, sheetRows: 1500 });
function sheetRows(wb: any, name: string): string[][] {
  return (XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: "", blankrows: true }) as unknown[][])
    .slice(0, 1500).map((row) => row.slice(0, 60).map((c) => String(c ?? "").trim()));
}
// Чтение заливки дорогое: на один вызов функции ~1,2 с процессора на стили, дальше файлы читаются без цветов (по тексту)
function parseWorkbook(buf: Uint8Array, ctx: Ctx, info?: any[]): Unit[] {
  // стили (заливка) нужны для статуса по цвету; если файл с ними не читается — читаем без них
  const t0 = performance.now(); const useStyles = ctx.budget > 0;
  let wb: any; try { wb = readWb(buf, useStyles); } catch { wb = readWb(buf, false); }
  if (useStyles) ctx.budget -= performance.now() - t0;
  // статус ЖК определяется только цветом (meta.status_colors), а заливку прочитать не удалось — не угадываем: квартир нет,
  // обновление завершится ошибкой и прежнее наличие останется (иначе проданные квартиры с ценой стали бы «свободными»)
  if (ctx.sc?.free?.length && (!useStyles || !((ws0: any) => (ws0?.["!data"] || (Array.isArray(ws0) ? ws0 : Object.values(ws0 || {}).map((c) => [c])))?.some?.((row: any) => row?.some?.((c: any) => c?.s)))(wb.Sheets[wb.SheetNames[0]]))) return [];
  const all: Unit[] = []; const seen = new Set<string>();
  for (const name of wb.SheetNames.slice(0, 15)) {
    const rows = sheetRows(wb, name);
    let tools: { st: St; legend: Record<string, string> } = { st: () => null, legend: {} };
    try { tools = colorTools(wb.Sheets[name], useStyles ? ctx.sc : null); } catch { /* без цветов */ }
    // если статусы написаны текстом в ячейках квартир — верим тексту, цвета на этом листе не используем
    let chess = parseChess(rows, tools.st); let byText = false;
    if ((chess.textMarked || 0) >= 3) { chess = parseChess(rows); byText = true; }
    const best = (ctx.chess === "dot_pairs" ? [parseDots(rows, wb.Sheets[name], ctx)] : ctx.chess === "hash_codes" ? [parseHash(rows, tools.st)] : ctx.chess === "floor_rows" ? [parseFloorRows(rows, tools.st)] : ctx.chess === "pk_codes" ? [chess, parseCodes(rows, tools.st, true)] : [chess, parseCodes(rows, tools.st), parseTable(rows, tools.st)]).sort((x, y) => y.length - x.length)[0];
    info?.push({ sheet: name, styles: useStyles, byText, legend: tools.legend, units: best.length, free: best.filter((u) => u.free).length });
    for (const u of best) { if (!seen.has(u.key)) { seen.add(u.key); all.push(u); } }
  }
  return all;
}

// ---------- расчёт рассрочки ----------
// Условия ЖК: список вариантов (ПВ / срок / удорожание / % годовых) + общие скидки. Вариант по умолчанию — default_idx.
type Variant = { first_pct?: number; months?: number; until?: string; markup_m2?: number; markup_pct?: number; annual_rate?: number; disc_pct?: number; queue?: string; no_first_disc?: boolean };
type Plan = { variants?: Variant[]; default_idx?: number; scheme?: string; first_disc_from?: number; first_disc_pct?: number; full_disc_pct?: number; note?: string } & Variant;
const variantsOf = (p: Plan): Variant[] => Array.isArray(p.variants) && p.variants.length ? p.variants : (p.first_pct != null || p.months || p.until ? [p] : []);
function monthsUntil(d: string | undefined, now = new Date()): number | null {
  if (!d) return null; const t = new Date(d); if (isNaN(+t)) return null;
  const m = (t.getFullYear() - now.getFullYear()) * 12 + (t.getMonth() - now.getMonth());
  return Math.max(1, m);
}
function calc(u: Unit, p: Plan) {
  const base = u.total ?? (u.area && u.pm2 ? u.area * u.pm2 : null);
  if (base == null) return null;
  const vs = variantsOf(p); const v: Variant = vs[Math.min(Number(p.default_idx) || 0, Math.max(0, vs.length - 1))] || {};
  const price = (base + (u.area || 0) * (Number(v.markup_m2) || 0) + base * (Number(v.markup_pct) || 0) / 100) * (1 - (Number(v.disc_pct) || 0) / 100);
  const pct = Number(v.first_pct) || 0;
  const months = monthsUntil(v.until) ?? (Number(v.months) || 0);
  const first = price * pct / 100;
  // v29: variant.no_first_disc — у сегмента нет скидки на ПВ (А10 секция 6: ПВ от 30%, 24 мес, скидка только при 100%)
  const disc = !v.no_first_disc && p.first_disc_pct && pct >= (Number(p.first_disc_from) || 0) ? first * Number(p.first_disc_pct) / 100 : 0;
  const rest = price - first;
  const r = (Number(v.annual_rate) || 0) / 1200;
  // p.scheme = "diff": тело долга равными частями, % на остаток — платёж уменьшается; monthly = первый (самый большой) платёж
  const diff = (p as any).scheme === "diff" && r > 0 && months > 0 && rest > 0;
  const monthly = months > 0 && rest > 0 ? (diff ? rest / months + rest * r : r > 0 ? rest * r / (1 - Math.pow(1 + r, -months)) : rest / months) : null;
  const R = (x: number | null) => x == null ? null : Math.round(x);
  return { base: R(base), price: R(price), first_pct: pct, first: R(first - disc), first_disc: R(disc), rest: R(rest), months: months || null, monthly: R(monthly),
    full_price: R(base * (1 - (Number(p.full_disc_pct) || 0) / 100)), variants: vs.length,
    ...(diff ? { scheme: "diff", monthly_last: R(rest / months * (1 + r)), interest: R(rest * r * (months + 1) / 2) } : {}) };
}
// Сегменты условий внутри ЖК (meta.queue_rules + variant.queue): секция, номер, файл, этаж [от, до], цена м² [от, до].
// Как во фронтенде (nbRuleOf): первое подходящее правило; квартире — только варианты её сегмента, по умолчанию — тот же ПВ и срок,
// что у default_idx, иначе минимальный ПВ с самым длинным сроком. Нет вариантов сегмента — только 100% оплата.
function ruleOf(meta: any, u: Unit): any {
  const re = (s: string, f?: string) => { try { return new RegExp(s, f); } catch { return null; } };
  for (const r of meta?.queue_rules || []) {
    if (r.sections && !r.sections.map(String).includes(String(u.section || ""))) continue;
    if (r.key && !re(r.key, "i")?.test(u.key)) continue;
    if (r.no && !re(r.no)?.test(String(u.no || "").trim())) continue;
    if (Array.isArray(r.floors) && (u.floor == null || (r.floors[0] != null && u.floor < r.floors[0]) || (r.floors[1] != null && u.floor > r.floors[1]))) continue;
    if (Array.isArray(r.pm2) && (u.pm2 == null || (r.pm2[0] != null && u.pm2 < r.pm2[0]) || (r.pm2[1] != null && u.pm2 > r.pm2[1]))) continue;
    return r;
  }
  return null;
}
function planOf(meta: any, u: Unit): Plan {
  const p: Plan = meta?.plan || {}; const vs = variantsOf(p);
  if (!vs.some((v) => v.queue)) return p;
  const r = ruleOf(meta, u); const q = r?.queue != null ? String(r.queue) : null;
  const own = vs.filter((v) => !v.queue || String(v.queue) === q);
  if (!own.length) return { ...p, variants: [], first_pct: undefined, months: undefined, until: undefined };
  const def = vs[Number(p.default_idx) || 0];
  let i = own.findIndex((v) => Number(v.first_pct) === Number(def?.first_pct) && Number(v.months) === Number(def?.months));
  if (i < 0) { const mn = Math.min(...own.map((v) => Number(v.first_pct) || 0)); const best = own.filter((v) => (Number(v.first_pct) || 0) === mn).sort((a, b) => (Number(b.months) || 0) - (Number(a.months) || 0))[0]; i = own.indexOf(best); }
  return { ...p, variants: own, default_idx: i };
}
const hasMarkup = (p: Plan) => variantsOf(p).some((v) => v.markup_m2 || v.markup_pct || v.annual_rate);

// ---------- Google Drive ----------
const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
async function driveFolder(id: string) {
  const r = await fetch(`https://drive.google.com/embeddedfolderview?id=${id}`, { headers: UA, redirect: "follow" });
  const html = await r.text();
  if (!r.ok || /accounts\.google\.com\/(ServiceLogin|v3\/signin)/.test(r.url + html.slice(0, 3000))) throw new Error("Папка закрыта — нужен доступ «Все, у кого есть ссылка».");
  const folders: { id: string; name: string }[] = []; const files: { id: string; name: string; gsheet: boolean }[] = []; const other: { id: string; name: string }[] = [];
  for (const block of html.split(/<div class="flip-entry"/).slice(1)) {
    const fid = (block.match(/id="entry-([A-Za-z0-9_-]+)"/) || [])[1];
    const href = decode((block.match(/<a href="([^"]+)"/) || [])[1] || "");
    const name = decode(((block.match(/<div class="flip-entry-title">([\s\S]*?)<\/div>/) || [])[1] || "").replace(/<[^>]+>/g, "")).trim();
    if (!fid || !name) continue;
    if (/\/folders\//.test(href)) folders.push({ id: fid, name });
    else if (/docs\.google\.com\/spreadsheets/.test(href) || /\.(xlsx?|csv|ods)["'\s]*$/i.test(name)) files.push({ id: fid, name, gsheet: /docs\.google\.com\/spreadsheets/.test(href) });
    else other.push({ id: fid, name });
  }
  return { folders, files, other };
}

// ---------- материалы для презентации: визуализации и планировки ----------
// Берём картинки из папок ЖК: «Візуалізації / Фото / Рендери» и файлы со словом «план».
// Копируем в хранилище CRM (presentations/nb/<ЖК>/…), чтобы в презентации не было ссылок на Диск застройщика.
const IMG = /\.(jpe?g|png|webp)$/i, PDF = /\.pdf$/i;
const isLayout = (n: string, path: string) => /план(ув|ир)|layout|планы/i.test(n + " " + path) && !/генплан|план\s*забуд|ситуац/i.test(n);
const houseOf = (s: string) => (s.match(/(?:буд(?:инок)?|дом|секц\w*|корпус)\.?\s*№?\s*(\d+)/i) || [])[1] || null;
async function collectMedia(src: any) {
  const old = src.meta?.media || {}; const known = new Map<string, any>([...(old.renders || []), ...(old.layouts || [])].map((x: any) => [x.id, x]));
  const renders: any[] = [], layouts: any[] = [];
  // meta.media_folders — дополнительные папки с фото дома (например, отдельная папка отдела продаж застройщика)
  let level: { id: string; path: string }[] = [{ id: src.handle, path: "" }, ...(Array.isArray(src.meta?.media_folders) ? src.meta.media_folders : []).map((id: string) => ({ id: String(id), path: "Фото" }))]; let budget = 30;
  for (let d = 0; d < 4 && level.length && budget > 0; d++) {
    const next: { id: string; path: string }[] = [];
    for (const f of level.slice(0, budget)) {
      budget--;
      let r: any; try { r = await driveFolder(f.id); } catch { continue; }
      for (const x of r.other) {
        if (!IMG.test(x.name) && !PDF.test(x.name)) continue;
        if (isLayout(x.name, f.path)) layouts.push({ id: x.id, name: x.name, house: houseOf(x.name) || houseOf(f.path), pdf: PDF.test(x.name) });
        else if (IMG.test(x.name) && (/фото|photo|візуал|визуал|рендер|render|генплан/i.test(f.path + " " + x.name) || d === 0)) renders.push({ id: x.id, name: x.name });
      }
      r.folders.filter((x: any) => !/паркін|паркин|документ|договор|догов|хід|ход\s*буд/i.test(x.name) && !/^\s*(відео|видео|video)\s*$/i.test(x.name)).forEach((x: any) => next.push({ id: x.id, path: `${f.path} / ${x.name}` }));
    }
    level = next;
  }
  // копируем новые картинки (превью Google 1600px) в хранилище; уже скопированные не трогаем
  const copy = async (x: any) => {
    const k = known.get(x.id); if (k?.url) return { ...x, url: k.url, off: k.off, house: k.house_manual ? k.house : x.house, house_manual: k.house_manual };
    try {
      const r = await fetch(`https://drive.google.com/thumbnail?id=${x.id}&sz=w1600`, { headers: UA, redirect: "follow" });
      const type = r.headers.get("content-type") || "";
      if (!r.ok || !type.startsWith("image/")) return null;
      const buf = new Uint8Array(await r.arrayBuffer());
      const path = `nb/${src.id}/${x.id}.${type.includes("png") ? "png" : "jpg"}`;
      const up = await fetch(`${SUPABASE_URL}/storage/v1/object/presentations/${path}`, { method: "POST", headers: { Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": type, "x-upsert": "true", "cache-control": "31536000" }, body: buf });
      if (!up.ok) return null;
      return { ...x, url: `${SUPABASE_URL}/storage/v1/object/public/presentations/${path}` };
    } catch { return null; }
  };
  const R = (await Promise.all(renders.slice(0, 14).map(copy))).filter(Boolean);
  const L = (await Promise.all(layouts.slice(0, 24).map(copy))).filter(Boolean);
  // v28 (07.12.2026): картинки, добавленные вручную (manual: true — например, визуализации Акварель-7 с сайта застройщика;
  // на Диске их нет), при обновлении с Диска не теряем. 07.12 в 22:47 обновление стёрло 4 фото дома А7 из презентаций.
  const keep = (list: any[], cur: any[]) => [...cur, ...(list || []).filter((x: any) => x?.manual && x.url && !cur.some((c: any) => c.id === x.id))];
  return { renders: keep(old.renders, R), layouts: keep(old.layouts, L), at: new Date().toISOString() };
}
const SKIP = /довер|догов|заяв|анкет|акт\b|рахун|счет/i;
function score(name: string) {
  const n = name.toLowerCase(); if (SKIP.test(n)) return -1;
  if (/паркін|паркин|parking|комор|кладов/.test(n)) return 0;
  if (/калькул|расчет|розрах/.test(n)) return 1; // калькулятор — не шахматка, даже если в названии «секция»
  return (/шахм|шахів/.test(n) ? 6 : 0) + (/прайс|price|наличи|наявн/.test(n) ? 5 : 0) + (/^буд(инок)?\.?\s*\d|^будинок|^дом\s*\d|секц/.test(n) ? 4 : 0)
    + (/список|квартир|сво?бодн|вільн/.test(n) ? 3 : 0) + (/калькул|расчет|розрах/.test(n) ? 1 : 0) + (/акці|акци/.test(n) ? -2 : 0);
}
async function findPriceFiles(rootId: string) {
  const found: { id: string; name: string; gsheet: boolean; s: number }[] = [];
  let level = [rootId]; let budget = 25;
  for (let d = 0; d < 3 && level.length && budget > 0; d++) {
    const next: string[] = [];
    for (const id of level.slice(0, budget)) {
      budget--;
      try { const f = await driveFolder(id); f.files.forEach((x) => found.push({ ...x, s: score(x.name) })); f.folders.filter((x) => !/фото|відео|видео|рендер|візуал|визуал|план(ув|ир)|презент|документ|хід|ход/i.test(x.name)).forEach((x) => next.push(x.id)); } catch { /* пропускаем */ }
    }
    level = next;
  }
  return found.filter((x) => x.s >= 0).sort((a, b) => b.s - a.s);
}
async function download(f: { id: string; gsheet: boolean }) {
  const url = f.gsheet ? `https://docs.google.com/spreadsheets/d/${f.id}/export?format=xlsx` : `https://drive.google.com/uc?export=download&id=${f.id}`;
  const r = await fetch(url, { headers: UA, redirect: "follow" });
  if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) throw new Error("Файл недоступен — нужен доступ «Все, у кого есть ссылка».");
  return new Uint8Array(await r.arrayBuffer());
}
// Метка файла без дат и «копия»: «Шахматка А10 (23.04.26).xlsx» → «шахматкаа10»
const fileTag = (n: string) => String(n || "").toLowerCase().replace(/\.(xlsx?|csv|ods)["'\s]*$/, "").replace(/\d{1,2}[.\-]\d{1,2}[.\-]\d{2,4}/g, "")
  .replace(/копия|копія|copy|\(\d+\)|\bот\b|\bвід\b/g, "").replace(/[^a-zа-яіїєґ0-9]+/g, "").slice(0, 40) || "f";
const fileIdOf = (s: string) => (String(s || "").match(/(?:\/d\/|[?&]id=)([A-Za-z0-9_-]{20,})/) || [])[1] || (/^[A-Za-z0-9_-]{20,}$/.test(s) ? s : null);

// ---------- сохранение ----------
async function store(src: any, units: Unit[] | null, fileName: string | null, trigger: string, email: string | null, err: string | null) {
  const plan: Plan = src.meta?.plan || {};
  const now = new Date().toISOString();
  const { data: old } = await db.from("nb_units").select("id,unit_key,total_price,status,price_history,area,price_m2,unit_no,section,floor,rooms,note,property_type").eq("nb_source_id", src.id);
  const oldBy = new Map((old || []).map((o: any) => [o.unit_key, o]));
  let nNew = 0, nSold = 0, nChanged = 0;
  if (units) {
    const rows = units.map((u) => {
      const o: any = oldBy.get(u.key);
      const c = u.free ? calc(u, planOf(src.meta, u)) : null;
      let hist = o?.price_history || [];
      if (o && u.total != null && o.total_price != null && Number(o.total_price) !== u.total) { hist = [...hist, { at: now, from: Number(o.total_price), to: u.total }].slice(-20); nChanged++; }
      if (!o && u.free) nNew++;
      if (o && o.status === "free" && !u.free) nSold++;
      const row: any = { agency_id: src.agency_id, nb_source_id: src.id, unit_key: u.key, unit_no: u.no, complex_name: src.title, section: u.section, floor: u.floor, rooms: u.rooms,
        area: u.area, price_m2: u.pm2, total_price: u.total, currency: "USD", property_type: u.type, note: u.note, status: u.free ? "free" : "sold",
        calc: c, price_history: hist, first_payment_pct: c?.first_pct ?? null, first_payment_amount: c?.first ?? null,
        installment_months: c?.months ?? null, monthly_payment: c?.monthly ?? null, has_price_increase: hasMarkup(plan),
        last_seen_at: now, sheet_file: fileName, source: trigger === "upload" ? "Файл" : "Google Drive", source_url: src.url || null, district: src.meta?.district || null, updated_at: now };
      if (u.free) row.sold_at = null; else if (o?.status !== "sold") row.sold_at = now;
      return row;
    });
    for (let i = 0; i < rows.length; i += 300) {
      const { error } = await db.from("nb_units").upsert(rows.slice(i, i + 300), { onConflict: "nb_source_id,unit_key" });
      if (error) throw new Error(error.message);
    }
    // исчезли из прайса — помечаем проданными, не удаляем
    const keys = new Set(units.map((u) => u.key));
    const gone = (old || []).filter((o: any) => !keys.has(o.unit_key) && o.status === "free").map((o: any) => o.id);
    if (gone.length) { nSold += gone.length; await db.from("nb_units").update({ status: "sold", sold_at: now, calc: null, updated_at: now }).in("id", gone); }
  }
  const free = units ? units.filter((u) => u.free).length : null;
  const sync = { at: now, ok: !err, file: fileName, free, new: nNew, sold: nSold, changed: nChanged, error: err, trigger };
  // визуализации и планировки для презентаций (не мешаем основному обновлению, если не получилось)
  let media = src.meta?.media;
  if (src.kind === "gdrive") { try { media = await collectMedia(src); } catch { /* оставляем прежние */ } }
  const { data: fresh } = await db.from("nb_sources").select("meta").eq("id", src.id).maybeSingle(); // условия могли поменять, пока шло обновление
  await db.from("nb_sources").update({ meta: { ...(fresh?.meta || src.meta || {}), sync, ...(media ? { media } : {}), ...(src.meta?.price_mode ? { price_mode: src.meta.price_mode } : {}) } }).eq("id", src.id);
  await db.from("nb_sync_log").insert({ agency_id: src.agency_id, source_id: src.id, trigger, file_name: fileName, ok: !err, units_free: free, units_new: nNew, units_sold: nSold, price_changed: nChanged, error: err, created_by_email: email });
  return sync;
}

// Пересчёт без скачивания (новые условия рассрочки, или срок «до даты» сократился)
async function recalc(src: any) {
  const plan: Plan = src.meta?.plan || {};
  const { data } = await db.from("nb_units").select("id,area,price_m2,total_price,unit_key,unit_no,section,floor").eq("nb_source_id", src.id).eq("status", "free");
  for (const o of data || []) {
    const uu: Unit = { key: o.unit_key, no: o.unit_no, section: o.section, floor: o.floor, rooms: null, area: o.area == null ? null : Number(o.area), pm2: o.price_m2 == null ? null : Number(o.price_m2), total: o.total_price == null ? null : Number(o.total_price), note: null, type: "", free: true };
    const c = calc({ key: o.unit_key, no: o.unit_no, section: null, floor: null, rooms: null, area: o.area == null ? null : Number(o.area), pm2: o.price_m2 == null ? null : Number(o.price_m2), total: o.total_price == null ? null : Number(o.total_price), note: null, type: "", free: true }, planOf(src.meta, uu));
    await db.from("nb_units").update({ calc: c, first_payment_pct: c?.first_pct ?? null, first_payment_amount: c?.first ?? null, installment_months: c?.months ?? null, monthly_payment: c?.monthly ?? null,
      has_price_increase: hasMarkup(plan) }).eq("id", o.id);
  }
  return (data || []).length;
}

// Грінвіч: ссылки на планировки из шахматки → meta.unit_plans.links (их обрабатывает nb-unit-plans),
// условия из калькулятора застройщика → meta.plan (если meta.plan_auto = true). Прежние условия сохраняются в plan_history.
async function applyDots(src: any, ctx: Ctx) {
  const { data: fresh } = await db.from("nb_sources").select("meta").eq("id", src.id).maybeSingle(); const meta = fresh?.meta || src.meta || {};
  const up = { ...(meta.unit_plans || {}), links: { ...(meta.unit_plans?.links || {}), ...ctx.links } };
  const next: any = { ...meta, unit_plans: up };
  if (ctx.calc && meta.plan_auto) {
    const c = ctx.calc; const variants: any[] = [];
    for (const r of c.rows.sort((a, b) => a.pct - b.pct)) for (const m of c.months) variants.push({ first_pct: r.pct, months: m, markup_m2: Math.round(r.pm2 - c.base_pm2) });
    const sig = JSON.stringify(variants);
    const def = Math.max(0, variants.findIndex((v) => v.first_pct === (meta.plan?.variants?.[meta.plan?.default_idx || 0]?.first_pct ?? c.rows[0]?.pct) && v.months === Math.max(...c.months)));
    if (sig !== JSON.stringify((meta.plan?.variants || []).map((v: any) => ({ first_pct: v.first_pct, months: v.months, markup_m2: v.markup_m2 })))) {
      next.plan_history = [...(meta.plan_history || []), { at: new Date().toISOString(), plan: meta.plan || null }].slice(-10);
      next.plan = { ...(meta.plan || {}), variants, default_idx: def, note: `Из калькулятора застройщика: цена м² при 100% — ${c.base_pm2}; ПВ ${c.rows.map((r) => `${r.pct}% → +$${Math.round(r.pm2 - c.base_pm2)}/м²`).join(", ")}; срок ${c.months.join("/")} мес., без процентов.${c.gifts.length ? " Акции: " + c.gifts.join("; ") : ""}` };
    }
    next.plan_auto_at = new Date().toISOString(); next.plan_gifts = c.gifts;
  }
  await db.from("nb_sources").update({ meta: next }).eq("id", src.id);
  src.meta = next;
}

async function syncSource(src: any, trigger: string, email: string | null) {
  if (src.meta?.price_mode === "upload") { const n = await recalc(src); return { recalculated: n, note: "Прайс загружается файлом — пересчитали рассрочку" }; }
  const ctx = newCtx(src);
  if (src.kind !== "gdrive") return store(src, null, null, trigger, email, "Автообновление работает для папок Google Drive. Для сайта загрузите прайс файлом.");
  try {
    const pinned = (Array.isArray(src.meta?.price_files) ? src.meta.price_files : []).map((x: any) => ({ id: fileIdOf(x.id || x), name: x.name || "Прайс", gsheet: !!x.gsheet || /spreadsheets/.test(String(x.id || x)), s: 99 })).filter((x: any) => x.id);
    const files = pinned.length ? pinned : await findPriceFiles(src.handle);
    if (!files.length) return store(src, null, null, trigger, email, "В папке не найдено таблиц с прайсом / шахматкой. Укажите файл в «Условия и прайс».");
    // Шахматки бывают разбиты на файлы (по секциям / домам) — берём все сильные файлы и объединяем
    const strong = files.filter((f: any) => f.s >= 4);
    const pick = pinned.length ? files.slice(0, 8) : strong.length ? strong.slice(0, 8) : files.slice(0, 2);
    const seenName = new Set<string>(); let lastErr = ""; const all: Unit[] = []; const used: string[] = [];
    for (const f of pick) {
      const tag = fileTag(f.name); if (seenName.has(tag)) continue; seenName.add(tag);
      try {
        const units = parseWorkbook(await download(f), ctx);
        if (units.length >= 3) { units.forEach((u) => all.push({ ...u, key: `${tag}|${u.key}` })); used.push(f.name); if (!strong.length && !pinned.length) break; }
        else lastErr = `В файле «${f.name}» не нашли квартир`;
      } catch (e) { lastErr = `${f.name}: ${(e as Error).message}`; }
    }
    if (all.length && ctx.chess === "dot_pairs") await applyDots(src, ctx);
    if (all.length) return store(src, all, used.join(", "), trigger, email, null);
    return store(src, null, null, trigger, email, lastErr || "Не удалось прочитать прайс");
  } catch (e) { return store(src, null, null, trigger, email, (e as Error).message); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let body: any = {}; try { body = await req.json(); } catch { body = {}; }
  const action = String(body.action || "sync");

  // По расписанию: за один вызов — один ЖК (лимит процессора). Расписание в понедельник утром вызывает функцию
  // несколько раз подряд, каждый раз берётся ЖК, который дольше всех не обновлялся.
  const cron = req.headers.get("x-cron-secret");
  if (cron) {
    const { data: s } = await db.from("crm_private_settings").select("value").eq("key", "feed_sync_secret").maybeSingle();
    if (!s?.value || s.value !== cron) return json({ error: "forbidden" }, 403);
    const { data: srcs } = await db.from("nb_sources").select("*").eq("active", true).eq("category", "apartments");
    if (body.probe && body.source_id) { // проверка формата файла (для настройки)
      const src = (srcs || []).find((x: any) => x.id === Number(body.source_id)); if (!src) return json({ ok: false });
      const files = await findPriceFiles(src.handle); const f = body.file_id ? { id: body.file_id, name: "?", gsheet: !!body.gsheet } : files[0];
      if (!f) return json({ ok: false, files });
      const wb = readWb(await download(f));
      return json({ ok: true, files: files.map((x) => `${x.s} ${x.name} ${x.id}`), file: f.name, sheets: wb.SheetNames.slice(0, 15).map((n: string) => ({ n, rows: sheetRows(wb, n).slice(Number(body.from) || 0, (Number(body.from) || 0) + (Number(body.count) || 40)).map((r) => r.slice(0, 26).join(" ¦ ")) })).slice(0, Number(body.sheets) || 2) });
    }
    if (body.colors && body.source_id) { // проверка: статусы по цвету легенды, по каждому файлу и листу
      const src = (srcs || []).find((x: any) => x.id === Number(body.source_id)); if (!src) return json({ ok: false });
      const ctx = newCtx(src);
      const pin = (Array.isArray(src.meta?.price_files) ? src.meta.price_files : []).map((x: any) => ({ id: fileIdOf(x.id || x), name: x.name || "Прайс", gsheet: !!x.gsheet, s: 99 }));
      const files = pin.length ? pin : (await findPriceFiles(src.handle)).filter((f) => f.s >= 4).slice(0, 6); const out: any[] = [];
      for (const f of files) { const info: any[] = []; try { const u = parseWorkbook(await download(f), ctx, info); out.push({ file: f.name, units: u.length, free: u.filter((x) => x.free).length, sheets: info, sample: body.sample ? u.filter((x) => x.free).slice(0, 40) : undefined, links: body.sample ? Object.keys(ctx.links).length : undefined, calc: body.sample ? ctx.calc : undefined }); } catch (e) { out.push({ file: f.name, error: (e as Error).message }); } }
      return json({ ok: true, out });
    }
    if (body.media && body.source_id) { // только собрать визуализации и планировки
      const src = (srcs || []).find((x: any) => x.id === Number(body.source_id)); if (!src) return json({ ok: false });
      const media = await collectMedia(src);
      const { data: fresh } = await db.from("nb_sources").select("meta").eq("id", src.id).maybeSingle();
      await db.from("nb_sources").update({ meta: { ...(fresh?.meta || {}), media } }).eq("id", src.id);
      return json({ ok: true, renders: media.renders.length, layouts: media.layouts.map((x: any) => `${x.house || "?"} ${x.name}`) });
    }
    if (body.recalc && body.source_id) { // пересчитать рассрочку по новым условиям, без скачивания
      const src = (srcs || []).find((x: any) => x.id === Number(body.source_id)); if (!src) return json({ ok: false });
      return json({ ok: true, count: await recalc(src) });
    }
    const week = Date.now() - 6 * 864e5;
    const due = (srcs || []).filter((x: any) => body.source_id ? x.id === Number(body.source_id) : !(x.meta?.sync?.at && Date.parse(x.meta.sync.at) > week))
      .sort((a: any, b: any) => (Date.parse(a.meta?.sync?.at || 0) || 0) - (Date.parse(b.meta?.sync?.at || 0) || 0));
    if (!due.length) return json({ ok: true, done: true });
    const src = due[0];
    try { return json({ ok: true, id: src.id, left: due.length - 1, ...(await syncSource(src, "cron", null)) }); }
    catch (e) { return json({ ok: false, id: src.id, error: (e as Error).message }); }
  }

  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Нужен вход в CRM" }, 401);
  const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const [{ data: isTech }, { data: isDirector }, { data: agencyId }, { data: u }] = await Promise.all([user.rpc("crm_is_tech"), user.rpc("crm_is_director"), user.rpc("crm_agency_id"), user.auth.getUser()]);
  if (!isTech && !isDirector) return json({ ok: false, error: "Только для администратора" }, 403);
  const email = u?.user?.email || null;
  const own = async (id: number) => { const { data } = await db.from("nb_sources").select("*").eq("id", id).maybeSingle(); return data && (isTech || data.agency_id === agencyId) ? data : null; };

  try {
    if (action === "upload") {
      const src = await own(Number(body.source_id)); if (!src) return json({ ok: false, error: "ЖК не найден" });
      const b64 = String(body.b64 || ""); if (!b64 || b64.length > 20_000_000) return json({ ok: false, error: "Файл пустой или больше 15 МБ" });
      const buf = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const units = parseWorkbook(buf, newCtx(src)).map((u) => ({ ...u, key: `${fileTag(String(body.name || "файл"))}|${u.key}` }));
      if (!units.length) return json({ ok: false, error: "В файле не нашли квартир. Нужны колонки «№ / Площадь / Цена» или шахматка." });
      src.meta = { ...(src.meta || {}), price_mode: body.keep_drive ? src.meta?.price_mode : "upload" };
      const sync = await store(src, units, String(body.name || "Файл"), "upload", email, null);
      return json({ ok: true, sync });
    }
    if (action === "media") {
      const src = await own(Number(body.source_id)); if (!src) return json({ ok: false, error: "ЖК не найден" });
      if (src.kind !== "gdrive") return json({ ok: false, error: "Материалы собираются из папки Google Drive" });
      const media = await collectMedia(src);
      const { data: fresh } = await db.from("nb_sources").select("meta").eq("id", src.id).maybeSingle();
      await db.from("nb_sources").update({ meta: { ...(fresh?.meta || {}), media } }).eq("id", src.id);
      return json({ ok: true, media });
    }
    if (action === "recalc") {
      const src = await own(Number(body.source_id)); if (!src) return json({ ok: false, error: "ЖК не найден" });
      return json({ ok: true, count: await recalc(src) });
    }
    if (action === "sync") {
      const src = await own(Number(body.source_id)); if (!src) return json({ ok: false, error: "ЖК не найден" });
      return json({ ok: true, sync: await syncSource(src, "manual", email) });
    }
    return json({ ok: false, error: "Неизвестное действие" }, 400);
  } catch (e) { return json({ ok: false, error: (e as Error).message }); }
});

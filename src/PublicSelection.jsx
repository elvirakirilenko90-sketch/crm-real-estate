// Публичная подборка объектов для клиента: открывается по ссылке /?sel=<токен>, без входа в CRM.
// Вид — клиентская версия раздела «Аналитика»: та же карточка объекта (ListingCard), шрифты и стили CRM,
// без внутренних инструментов. Данные — только из безопасного ответа функции selection-public
// (в нём нет ссылок и названий площадок; фото чужих сайтов идут через нашу функцию).
import React, { useEffect, useRef, useState } from "react";
import { SUPABASE_URL, SUPABASE_KEY } from "./supabaseClient";
import ListingCard from "./ListingCard.jsx";
import { createPortal } from "react-dom";
import STYLES_CSS from "./styles.css?inline";

const API = `${SUPABASE_URL}/functions/v1/selection-public`;
const call = (body) => fetch(API, { method: "POST", headers: { "content-type": "application/json", apikey: SUPABASE_KEY }, body: JSON.stringify(body) }).then(r => r.json());
const money = (v, c = "USD") => v == null ? "" : `${c === "UAH" ? "₴" : c === "EUR" ? "€" : "$"}${Math.round(Number(v)).toLocaleString("uk-UA")}`;
const digits = p => String(p || "").replace(/[^\d+]/g, "");

// ===== Новобудови: таблица оплаты и планировка квартиры =====
const Y = { head: "#F5C518", ink: "#1a1405", row: "#FFF7D1", row2: "#FFFBEA", line: "#EED37A", deep: "#7A5A00" };
const usd = v => v == null ? "—" : `$${Math.round(Number(v)).toLocaleString("uk-UA")}`;
const termOf = r => r.until ? `до ${r.until.slice(5, 7)}.${r.until.slice(0, 4)}` : r.months ? `${r.months} міс.` : "—";
// Перший рік без відсотків, далі залишок під r.rate% річних (64 Перлина). Сервер віддає лише загальні числа рядка,
// тому другий платіж рахуємо тут; якщо сума не збігається із «Загальною вартістю» — рядок показуємо як звичайний.
export const withGrace = r => {
  if (r.grace || r.diff || r.half || !r.rate || !(r.months > 12) || !(r.monthly > 0) || !r.total) return r;
  const k = r.rate / 1200, n = r.months - 12, left = r.monthly * n, m2 = left * k / (1 - Math.pow(1 + k, -n));
  if (Math.abs(r.first + r.monthly * 12 + m2 * n - r.total) / r.total > .003) return r;
  return { ...r, grace: 12, monthly2: Math.round(m2), months2: n, interest: Math.round(m2 * n - left) };
};
// Рівні платежі під r.rate% річних: відсотки за весь термін — лише якщо «Загальна вартість» їх уже містить (Кадор), інакше null
export const rateInterest = r => {
  if (r.grace || r.diff || r.half || !r.rate || !(r.months > 0) || !(r.monthly > 0) || !r.total) return null;
  const k = r.rate / 1200; if (Math.abs(r.first + r.monthly * r.months - r.total) / r.total > .003) return null;
  return Math.round(r.monthly * r.months - r.monthly * (1 - Math.pow(1 + k, -r.months)) / k);
};
const varName = r => [r.reno ? "З ремонтом" : null, r.pct ? `ПВ ${r.pct}%` : null, r.months || r.until ? termOf(r) : null, r.grace ? `${r.grace} міс. без %` : r.rate ? `${r.rate}% річних` : null].filter(Boolean).join(" · ") || "Розстрочка";

// Альтернатива «50% платежу» (row.half, считает сервер): до здачі — половина щомісячного платежу,
// решта тіла — після здачі за after_months міс. під after_rate% річних на залишок, що зменшується (ануїтет).
const halfParams = (big, small) => [
  ["Перший внесок", r => <><span style={big}>{usd(r.first)}</span>{r.pct ? <span style={small}>{r.reno ? `${r.pct}% квартири + ремонт ${usd(r.reno)}` : `${r.pct}% від вартості`}</span> : null}</>],
  ["До здачі будинку", r => <><span style={big}>{usd(r.half.monthly)}</span><span style={small}>× {r.half.months} міс. · 50% платежу</span></>],
  ["Після здачі", r => <><span style={big}>{usd(r.half.after_monthly)}</span><span style={small}>× {r.half.after_months} міс. · {r.half.after_rate}% річних</span></>],
  ["Загальна вартість", r => <><span style={big}>{usd(r.half.total)}</span>{r.half.overpay ? <span style={small}>переплата {usd(r.half.overpay)}</span> : null}</>],
];

// Повний графік платежів для розстрочки з % на залишок (r.diff): тіло боргу рівними частинами,
// відсотки — на залишок, тому платіж щомісяця зменшується. Рахується тут з залишку, терміну та ставки.
function Schedule({ r, open }) {
  const m = Number(r.months) || 0, rest = Number(r.rest) || 0, k = (Number(r.rate) || 0) / 1200;
  if (!m || !rest) return null;
  const body = rest / m; let left = rest; const list = [];
  for (let i = 1; i <= m; i++) { const pr = left * k; left = Math.max(0, left - body); list.push([i, pr, body + pr, left]); }
  const td = { padding: "7px 10px", borderTop: `1px solid ${Y.line}`, fontVariantNumeric: "tabular-nums", fontSize: 13, textAlign: "right" };
  return <details open={open} style={{ marginTop: 10, borderRadius: 16, border: `1.5px solid ${Y.line}`, background: Y.row2, overflow: "hidden" }}>
    <summary style={{ cursor: "pointer", padding: "12px 14px", background: Y.head, fontWeight: 900, color: Y.ink }}>Графік платежів · ПВ {r.pct}%, {m} міс.</summary>
    <p style={{ margin: 0, padding: "10px 14px", fontSize: 13, lineHeight: 1.45, color: "#3f3f46" }}>
      Перший внесок {usd(r.first)}. Залишок {usd(rest)} — на {m} міс. під {r.rate}% річних на залишок: щомісяця гаситься однакова частина боргу ({usd(body)}),
      а відсотки нараховуються лише на те, що ще не сплачено, тому платіж зменшується — з {usd(r.monthly)} до {usd(r.monthly_last)}.
      Відсотки за весь термін: <b>{usd(r.interest)}</b>. Всього до сплати: <b>{usd(r.total)}</b>.</p>
    <table style={{ width: "100%", borderCollapse: "collapse", background: Y.row }}>
      <thead><tr style={{ background: Y.head, color: Y.ink }}>{["№", "Відсотки", "Платіж", "Залишок"].map(h => <th key={h} style={{ ...td, borderTop: 0, fontWeight: 900, fontSize: 12 }}>{h}</th>)}</tr></thead>
      <tbody>{list.map(([n, pr, pay, l]) => <tr key={n} style={{ background: n % 2 ? Y.row : Y.row2 }}>
        <td style={{ ...td, color: Y.deep }}>{n}</td><td style={{ ...td, color: Y.deep }}>{usd(pr)}</td><td style={{ ...td, fontWeight: 900, color: Y.ink }}>{usd(pay)}</td><td style={{ ...td, color: Y.deep }}>{usd(l)}</td></tr>)}</tbody>
    </table>
  </details>;
}

// Ремонт від забудовника (p.reno — та сама структура оплати, але з ремонтом): перемикач «Без ремонту / З ремонтом»,
// як вкладки планування. Знижки діють лише на квартиру, ремонт — за повною ціною.
export function PaymentTable({ p }) {
  const [reno, setReno] = useState(false);
  if (!p?.reno) return <PaymentView p={p} />;
  const tab = on => ({ flex: 1, border: 0, borderRadius: 999, padding: "9px 10px", fontWeight: 900, fontSize: 13, cursor: "pointer", background: on ? "#111" : "transparent", color: on ? "#fff" : "#3f3f46" });
  return <>
    <div style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "#f4f4f5", margin: "4px 0 6px" }}>
      <button type="button" style={tab(!reno)} onClick={() => setReno(false)}>Без ремонту</button>
      <button type="button" style={tab(reno)} onClick={() => setReno(true)}>🛠 З ремонтом</button>
    </div>
    {reno && p.reno_sum ? <p style={{ margin: "0 0 6px", fontSize: 13, lineHeight: 1.45, color: "#52525b" }}>Ремонт від забудовника: <b>{usd(p.reno_sum)}</b>{p.reno_m2 ? ` ($${p.reno_m2}/м²)` : ""}. Вся сума ремонту сплачується разом із першим внеском, розстрочка — лише на квартиру. Знижки діють лише на квартиру.</p> : null}
    <PaymentView p={reno ? p.reno : p} />
  </>;
}

function PaymentView({ p }) {
  const [mode, setMode] = useState("full");
  const all = (p?.rows || []).filter(Boolean).map(withGrace);
  if (!all.length && p?.full == null) return null;
  const hasHalf = all.some(r => r.half);
  const half = hasHalf && mode === "half";
  const rows = half ? all.filter(r => r.half) : all;
  const cell = { padding: "12px 14px", borderBottom: `1px solid ${Y.line}`, fontVariantNumeric: "tabular-nums" };
  const big = { fontSize: rows.length >= 3 ? 19 : rows.length === 2 ? 18 : 22, fontWeight: 900, color: Y.ink, lineHeight: 1.15, whiteSpace: "nowrap" };
  const small = { display: "block", fontSize: 12, fontWeight: 700, color: Y.deep, marginTop: 2 };
  const tab = on => ({ flex: 1, border: 0, borderRadius: 999, padding: "9px 10px", fontWeight: 900, fontSize: 13, lineHeight: 1.2, cursor: "pointer", background: on ? "#111" : "transparent", color: on ? "#fff" : "#3f3f46" });
  const params = half ? halfParams(big, small) : [
    ["Перший внесок", r => <><span style={big}>{usd(r.first)}</span>{r.pct ? <span style={small}>{r.reno ? `${r.pct}% квартири + ремонт ${usd(r.reno)}` : `${r.pct}% від вартості`}</span> : null}
      {r.disc ? <span style={{ ...small, color: "#0F7B3F" }}>знижка {r.disc_pct ? `${r.disc_pct}% ` : ""}−{usd(r.disc)}</span> : null}</>],
    ["Щомісячний платіж", r => r.monthly != null && r.grace ? <><span style={big}>{usd(r.monthly)}</span><span style={small}>× {r.grace} міс. · без відсотків</span>
      <span style={{ ...big, display: "block", marginTop: 6 }}>{usd(r.monthly2)}</span><span style={small}>× {r.months2} міс. · далі, {r.rate}% річних</span></> : r.monthly != null ? <><span style={big}>{usd(r.monthly)}{r.diff ? ` → ${usd(r.monthly_last)}` : ""}</span><span style={small}>× {r.months} міс.{r.diff ? " · платіж зменшується" : rateInterest(r) != null ? ` · ${r.rate}% річних` : ""}</span></> : <span style={big}>—</span>],
    ["Термін розстрочки", r => <span style={{ ...big, fontSize: Math.min(big.fontSize, 18), whiteSpace: "normal" }}>{termOf(r)}</span>],
    ["Загальна вартість", r => <><span style={big}>{usd(r.total)}</span>{r.diff || r.grace ? <span style={small}>у т.ч. відсотки {usd(r.interest)}</span> : r.reno ? <span style={small}>у т.ч. ремонт {usd(r.reno)}</span> : rateInterest(r) != null ? <span style={small}>у т.ч. відсотки {usd(rateInterest(r))}</span> : null}</>],
  ];
  return <section className="payBox" style={{ margin: "4px 0 16px" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 10px" }}>
      <span style={{ width: 34, height: 34, borderRadius: 12, background: Y.head, display: "grid", placeItems: "center", fontSize: 18 }}>💳</span>
      <b style={{ fontSize: 19 }}>{rows.length > 1 ? "Варіанти оплати" : rows.length ? "Умови оплати" : "Оплата"}</b>
    </div>
    {hasHalf && <>
      <div style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "#f4f4f5", marginBottom: 8 }}>
        <button type="button" style={tab(!half)} onClick={() => setMode("full")}>Повна розстрочка</button>
        <button type="button" style={tab(half)} onClick={() => setMode("half")}>50% платежу до здачі</button>
      </div>
      <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.45, color: "#52525b" }}>{half
        ? `До здачі будинку ви сплачуєте лише половину щомісячного платежу. Решту (${usd(rows[0]?.half?.after_principal)}${rows.length > 1 ? " — для варіанту 1" : ""}) — після здачі: ${rows[0]?.half?.after_months} щомісячних платежів під ${rows[0]?.half?.after_rate}% річних на залишок, який щомісяця зменшується.`
        : "Рівні щомісячні платежі до здачі будинку. Натисніть «50% платежу до здачі», щоб побачити альтернативний варіант з меншим платежем зараз."}</p>
    </>}
    {rows.length > 0 && <div style={{ borderRadius: 18, overflow: "hidden", border: `1.5px solid ${Y.line}`, boxShadow: "0 8px 24px rgba(212,160,23,.18)" }}>
      {rows.length <= 2 ? <table style={{ width: "100%", borderCollapse: "collapse", background: Y.row, tableLayout: "fixed" }}>
        {rows.length > 1 && <thead><tr style={{ background: Y.head }}>
          <th style={{ ...cell, width: "34%", borderBottom: 0 }} />
          {rows.map((r, i) => <th key={i} style={{ ...cell, borderBottom: 0, textAlign: "left", color: Y.ink }}>
            <span style={{ display: "block", fontSize: 11, fontWeight: 900, letterSpacing: 1, opacity: .7 }}>ВАРІАНТ {i + 1}</span>
            <span style={{ fontSize: 14, fontWeight: 900 }}>{varName(r)}</span></th>)}
        </tr></thead>}
        <tbody>{params.map(([label, f], k) => <tr key={label} style={{ background: k % 2 ? Y.row2 : Y.row }}>
          <td style={{ ...cell, fontSize: 13, fontWeight: 800, color: Y.deep, ...(rows.length === 1 ? { width: "46%" } : {}) }}>{label}</td>
          {rows.map((r, i) => <td key={i} style={{ ...cell, borderLeft: `1px solid ${Y.line}` }}>{f(r)}</td>)}
        </tr>)}</tbody>
      </table>
      // 3 и больше вариантов — карточкой на каждый вариант, чтобы цифры не теснились на телефоне
      : rows.map((r, i) => <div key={i} style={{ background: i % 2 ? Y.row2 : Y.row, borderTop: i ? `2px solid ${Y.line}` : 0 }}>
        <div style={{ background: Y.head, padding: "9px 14px", display: "flex", gap: 10, alignItems: "baseline", color: Y.ink }}>
          <span style={{ fontSize: 11, fontWeight: 900, letterSpacing: 1, opacity: .7 }}>ВАРІАНТ {i + 1}</span><b style={{ fontSize: 15 }}>{varName(r)}</b></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
          {params.filter(([label]) => label !== "Термін розстрочки").map(([label, f], k) => <div key={label} style={{ padding: "10px 14px", borderTop: k > 1 ? `1px solid ${Y.line}` : 0, borderLeft: k % 2 ? `1px solid ${Y.line}` : 0 }}>
            <span style={{ display: "block", fontSize: 11, fontWeight: 800, color: Y.deep, marginBottom: 2 }}>{label}</span>{f(r)}</div>)}
        </div></div>)}
    </div>}
    {!half && rows.filter(r => r.diff).map((r, i) => <Schedule key={i} r={r} open={i === 0} />)}
    {p.full != null && <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "14px 16px", borderRadius: 16, background: "#111", color: "#fff" }}>
      <span style={{ fontWeight: 800 }}>Повна оплата 100%{p.rows?.some(r => r.reno) ? " з ремонтом" : ""}{p.full_disc ? <span style={{ display: "block", color: Y.head, fontSize: 12 }}>знижка {p.full_disc}%</span> : null}</span>
      <b style={{ fontSize: 22, color: Y.head, fontVariantNumeric: "tabular-nums" }}>{usd(p.full)}</b></div>}
    {p.full_reno != null && <div style={{ marginTop: 6, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "12px 16px", borderRadius: 16, background: "#111", color: "#fff" }}>
      <span style={{ fontWeight: 800 }}>100% з ремонтом</span>
      <b style={{ fontSize: 20, color: Y.head, fontVariantNumeric: "tabular-nums" }}>{usd(p.full_reno)}</b></div>}
  </section>;
}

// Квартира, вырезанная из плана этажа по контуру (как на сайте застройщика), и та же квартира на плане этажа.
// p.hq — отдельный чёткий план квартиры (например, Одеські Традиції): тогда во вкладке «Квартира» показывается он,
// в жёлтой рамке, а не вырез из (мелкого) плана этажа.
export function FlatPlan({ p, premise = false }) {
  // комерція: «Приміщення» замість «Квартира»
  const K = premise ? { one: "Приміщення", plan: "Планування приміщення", on: "Приміщення на плані поверху" } : { one: "Квартира", plan: "Планування квартири", on: "Квартира на плані поверху" };
  const [view0, setView] = useState("flat");
  if (!p?.img || !p.d || !Array.isArray(p.box)) return null;
  // плану квартири немає (floor_only) — не вирізаємо квартиру з плану поверху: лише поверх із виділеною квартирою
  const only = p.floor_only && !p.hq, view = only ? "floor" : view0;
  const W = p.w || 3819, H = p.h || 3819, [bx, by, bw, bh] = p.box, pad = Math.max(bw, bh) * .06;
  const id = "fp" + Math.abs([...p.d].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)).toString(36);
  const tab = on => ({ flex: 1, border: 0, borderRadius: 999, padding: "9px 10px", fontWeight: 900, fontSize: 13, cursor: "pointer", background: on ? "#111" : "transparent", color: on ? "#fff" : "#3f3f46" });
  return <section style={{ margin: "4px 0 16px" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 10px" }}>
      <span style={{ width: 34, height: 34, borderRadius: 12, background: "#111", color: Y.head, display: "grid", placeItems: "center", fontSize: 17 }}>📐</span>
      <b style={{ fontSize: 19, flex: 1 }}>{only ? "Розташування на поверсі" : K.plan}</b>
    </div>
    {!only && <div style={{ display: "flex", gap: 4, padding: 4, borderRadius: 999, background: "#f4f4f5", marginBottom: 10 }}>
      <button type="button" style={tab(view === "flat")} onClick={() => setView("flat")}>{K.one}</button>
      <button type="button" style={tab(view === "floor")} onClick={() => setView("floor")}>Розташування на поверсі</button>
    </div>}
    <div style={{ borderRadius: 20, background: "#fff", border: "1px solid #e4e4e7", padding: 10, boxShadow: "0 10px 30px rgba(0,0,0,.06)" }}>
      {view === "flat" && p.hq
        ? <img src={p.hq} alt={K.plan} loading="lazy" style={{ width: "100%", height: "auto", maxHeight: "70vh", objectFit: "contain", display: "block", boxSizing: "border-box", border: `5px solid ${Y.head}`, borderRadius: 6, background: "#fff" }} />
        : view === "flat"
        ? <svg viewBox={`${bx - pad} ${by - pad} ${bw + pad * 2} ${bh + pad * 2}`} style={{ width: "100%", height: "auto", maxHeight: "70vh", display: "block" }} role="img" aria-label={K.plan}>
            <defs><clipPath id={id}><path d={p.d} /></clipPath></defs>
            <image href={p.img} x="0" y="0" width={W} height={H} clipPath={`url(#${id})`} preserveAspectRatio="none" />
            <path d={p.d} fill="none" stroke={Y.head} strokeWidth={Math.max(bw, bh) * .012} strokeLinejoin="round" />
          </svg>
        : <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={K.on}>
            <image href={p.img} x="0" y="0" width={W} height={H} preserveAspectRatio="none" />
            <path d={p.d} fill="rgba(245,197,24,.38)" stroke={Y.head} strokeWidth={W * .006} strokeLinejoin="round" />
          </svg>}
    </div>
  </section>;
}

function Item({ x, token, onSeen, index, total, onNav, preview = false }) {
  const ref = useRef(null); const [state, setState] = useState(""); const [note, setNote] = useState(""); const [sent, setSent] = useState(false);
  useEffect(() => { const el = ref.current; if (preview || !el || !("IntersectionObserver" in window)) return; const o = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { onSeen(x.id); o.disconnect(); } }, { threshold: .4 }); o.observe(el); return () => o.disconnect(); }, [x.id]);
  const react = async (kind) => { setState(kind); await call({ t: token, action: kind, item_id: x.id, comment: note || null }); setSent(true); };
  const specs = [["Тип", x.property_type], ["Угода", x.deal_type], ["Кімнати", x.rooms], ["Площа", x.area && `${x.area} м²`], ["Поверх", x.floor && `${x.floor}${x.total_floors ? ` / ${x.total_floors}` : ""}`], ["Стан", x.condition], ["ЖК", x.complex_name]].filter(s => s[1]);
  const perM2 = x.price && x.area >= 10 ? money(x.price / x.area, x.currency) : null;
  return <div ref={ref} id={`obj-${index}`} style={{ scrollMarginTop: 12 }}>
    <ListingCard photos={x.photos || []} photoHeight={300} className="psCard"
      badges={<span className="psBadge">Об'єкт {index + 1} / {total}</span>}
      title={x.title || "Об'єкт нерухомості"} location={[x.city, x.district, x.complex_name, x.address].filter(Boolean).join(" · ") || null}
      price={null}
      chips={[x.rooms && `${x.rooms} кімн.`, x.area && `${x.area} м²`, x.floor && `${x.floor} поверх`, x.deal_type]}>
      {x.price ? <div className="psPrice"><div><small>Вартість</small><b>{money(x.price, x.currency)}</b></div>{perM2 && <span>{perM2} / м²</span>}</div> : null}
      {specs.length > 0 && <div className="psSpecs">{specs.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>}
      {x.comment && <div className="psNote">💬 <b>Коментар менеджера:</b> {x.comment}</div>}
      {x.payment && <PaymentTable p={x.payment} />}
      {x.flat_plan && <FlatPlan p={x.flat_plan} premise={/приміщ|помещ|офіс|офис|комерц|коммерц/i.test(String(x.property_type || ""))} />}
      {Array.isArray(x.advantages) && x.advantages.length > 0 && <div className="psAdv">{x.advantages.map((a, i) => <span key={i}>✓ {a}</span>)}</div>}
      {x.description && <div style={{ marginBottom: 14 }}><h4 className="psH">Опис</h4><p style={{ whiteSpace: "pre-line", lineHeight: 1.6, margin: "6px 0 0", color: "#27272a" }}>{x.description}</p></div>}
      {x.layout && <div style={{ marginBottom: 14 }}><h4 className="psH">Планування</h4><img src={x.layout} alt="Планування" loading="lazy" style={{ width: "100%", borderRadius: 18, marginTop: 6, background: "#fff", border: "1px solid #e4e4e7" }} /></div>}
      {!preview && <div className="psReact">
      {sent ? <p style={{ fontWeight: 800, color: "#047857", margin: 0 }}>{state === "interested" ? "Дякуємо! Менеджер зв'яжеться з вами." : "Дякуємо за відгук."}</p> : <>
        <textarea className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="Коментар (необов'язково)" style={{ width: "100%", boxSizing: "border-box", minHeight: 44 }} />
        <div className="grid2" style={{ marginTop: 10 }}>
          <button className="btn psGold" style={{ minHeight: 48 }} onClick={() => react("interested")}>👍 Цікавить</button>
          <button className="btn soft" style={{ minHeight: 48 }} onClick={() => react("not_suitable")}>Не підходить</button>
        </div></>}
      </div>}
      {total > 1 && <div className="grid2" style={{ marginTop: 10 }}>
        <button className="btn soft" disabled={index === 0} onClick={() => onNav(index - 1)}>‹ Попередній</button>
        <button className="btn soft" disabled={index === total - 1} onClick={() => onNav(index + 1)}>Наступний ›</button>
      </div>}
    </ListingCard>
  </div>;
}

// Просмотр объекта «как увидит клиент» — для менеджера в CRM, без создания подборки и без статистики просмотров.
// x — объект презентации (как в client_selection_items.public_data: photos, payment, flat_plan, layout…).
// manager — контакты менеджера (имя, телефон…): тот же блок «Зв'язатися з менеджером», что клиент видит в конце по ссылке.
// Рисуется в Shadow DOM: тема CRM (тёмная и т.п.) не влияет — вид ровно как на странице клиента (те же styles.css + PS_CSS).
export function ClientPreview({ x, onClose, actions = null, manager = null }) {
  const [mount, setMount] = useState(null);
  useEffect(() => { const k = e => e.key === "Escape" && onClose?.(); window.addEventListener("keydown", k); const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    const host = document.createElement("div"); host.style.cssText = "position:fixed;inset:0;z-index:1000"; document.body.appendChild(host);
    const sh = host.attachShadow({ mode: "open" }); const m = document.createElement("div"); m.style.cssText = "position:absolute;inset:0"; sh.appendChild(m); setMount(m);
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; host.remove(); }; }, []);
  if (!x || !mount) return null;
  return createPortal(<div className="pubSel" style={{ position: "absolute", inset: 0, overflowY: "auto", background: "#F6F4EF", color: "#141414", fontFamily: 'Manrope, "Segoe UI", Roboto, Arial, sans-serif' }}>
    <style>{STYLES_CSS.replace(/:root\b/g, ":host")}</style><style>{PS_CSS}</style>
    <div style={{ position: "sticky", top: 0, zIndex: 2, background: "#0E0E10", color: "#fff", borderBottom: "3px solid #F5C518" }}>
      <div className="psWrap" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 54 }}>
        <b style={{ flex: 1, fontSize: 15 }}>👁 Так побачить клієнт</b>
        <button className="btn psGold" style={{ minHeight: 40, padding: "0 16px" }} onClick={onClose}>✕ Закрити</button>
      </div>
    </div>
    <main className="psWrap" style={{ paddingTop: 16, paddingBottom: 40 }}>
      <Item x={x} index={0} total={1} preview onNav={() => {}} onSeen={() => {}} />
      {manager && <ManagerContact m={manager} />}
      {actions && <div style={{ display: "grid", gap: 8, marginTop: 14 }}>{actions}</div>}
    </main>
  </div>, mount);
}

// «Зв'язатися з менеджером» — только заполненные контакты назначенного менеджера
function ManagerContact({ m }) {
  const btns = [
    m.phone && ["📞 Зателефонувати", `tel:${digits(m.phone)}`, true],
    m.telegram && ["Telegram", /^\+?\d[\d\s()-]{6,}$/.test(m.telegram) ? `https://t.me/${digits(m.telegram)}` : `https://t.me/${String(m.telegram).replace(/^@|^https?:\/\/t\.me\//, "")}`],
    m.viber && ["Viber", `viber://chat?number=${encodeURIComponent(digits(m.viber))}`],
    m.whatsapp && ["WhatsApp", `https://wa.me/${digits(m.whatsapp).replace(/^\+/, "")}`],
    m.email && ["✉ Email", `mailto:${m.email}`],
  ].filter(Boolean);
  if (!m.name && !btns.length) return null;
  return <section className="psContact">
    <small className="psEyebrow">Ваш персональний менеджер</small>
    <h2>Зв'язатися з менеджером</h2>
    <div style={{ display: "flex", gap: 14, alignItems: "center", margin: "6px 0 16px" }}>
      {m.photo ? <img src={m.photo} alt="" style={{ width: 76, height: 76, borderRadius: 38, objectFit: "cover", border: "3px solid #F5C518" }} /> : <div style={{ width: 76, height: 76, borderRadius: 38, background: "#F5C518", display: "grid", placeItems: "center", fontSize: 30 }}>👤</div>}
      <div>{m.name && <b style={{ fontSize: 20, display: "block" }}>{m.name}</b>}{m.position && <span style={{ color: "#c9c4ba", fontSize: 13 }}>{m.position}</span>}{m.phone && <div style={{ fontWeight: 800, marginTop: 2, color: "#F5C518" }}>{m.phone}</div>}</div>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 8 }}>
      {btns.map(([t, href, main]) => <a key={t} className={`btn ${main ? "psGold" : "psGhost"}`} style={{ minHeight: 48 }} href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{t}</a>)}
    </div>
  </section>;
}

export default function PublicSelection({ token }) {
  const [data, setData] = useState(null); const [err, setErr] = useState(""); const seen = useRef(new Set());
  useEffect(() => { call({ t: token }).then(r => r.ok ? setData(r) : setErr(r.error || "Підбірку не знайдено")).catch(() => setErr("Не вдалося завантажити підбірку")); }, [token]);
  const onSeen = (id) => { if (seen.current.has(id)) return; seen.current.add(id); call({ t: token, action: "view_item", item_id: id }); };
  const nav = i => document.getElementById(`obj-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const wrap = { minHeight: "100vh", background: "#F6F4EF", color: "#141414", fontFamily: 'Manrope, "Segoe UI", Roboto, Arial, sans-serif' };
  if (err) return <div style={{ ...wrap, display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}><div><h1 style={{ fontSize: 22 }}>🔒 {err}</h1><p className="muted">Зверніться до вашого менеджера за новим посиланням.</p></div></div>;
  if (!data) return <div style={{ ...wrap, display: "grid", placeItems: "center" }}><div className="psSpin" /></div>;
  const s = data.selection, items = data.items || [];
  const hero = (items.find(x => (x.photos || []).length)?.photos || [])[0];
  return <div className="pubSel" style={wrap}>
    <style>{PS_CSS}</style>
    <header className="psHero" style={hero ? { backgroundImage: `linear-gradient(180deg,rgba(14,14,16,.55) 0%,rgba(14,14,16,.82) 55%,#0E0E10 100%),url("${hero}")` } : undefined}>
      <div className="psWrap">
        <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}>
          {s.agency?.logo_url && <img src={s.agency.logo_url} alt="" style={{ height: 44, maxWidth: 150, objectFit: "contain", background: "rgba(255,255,255,.94)", borderRadius: 12, padding: "4px 8px" }} />}
          {s.agency?.name && <b style={{ fontSize: 13, letterSpacing: 2.4, textTransform: "uppercase", color: "#e7e2d8" }}>{s.agency.name}</b>}
        </div>
        <div className="psLine" />
        <small className="psEyebrow">Персональна добірка нерухомості</small>
        <h1>{s.title}</h1>
        <div style={{ color: "#c9c4ba", fontSize: 14, fontWeight: 600 }}>{s.client_name ? <>Підготовлено для <b style={{ color: "#fff" }}>{s.client_name}</b> · </> : ""}{new Date(s.date).toLocaleDateString("uk-UA", { day: "2-digit", month: "long", year: "numeric" })} · {items.length} об'єкт(ів)</div>
        {s.comment && <p className="psComment">{s.comment}</p>}
        {items.length > 1 && <div className="psNav">{items.map((x, i) => <button key={x.id} onClick={() => nav(i)}><span>{i + 1}</span>{x.price ? money(x.price, x.currency) : (x.title || "Об'єкт").slice(0, 18)}</button>)}</div>}
        {s.pdf_url && <a className="btn psGold" style={{ marginTop: 14, display: "inline-flex", minHeight: 44 }} href={s.pdf_url} target="_blank" rel="noreferrer">⬇ Завантажити PDF</a>}
      </div>
    </header>
    <main className="psWrap" style={{ paddingTop: 18, paddingBottom: 40 }}>
      <div style={{ display: "grid", gap: 22 }}>{items.map((x, i) => <Item key={x.id} x={x} index={i} total={items.length} onNav={nav} token={token} onSeen={onSeen} />)}</div>
      <ManagerContact m={s.manager || {}} />
      {s.agency?.name && <p style={{ textAlign: "center", color: "#8a857c", fontSize: 12, marginTop: 22, letterSpacing: 1.6, textTransform: "uppercase" }}>{s.agency.name}</p>}
    </main>
  </div>;
}

// Оформление клиентской презентации: тёплая бумага, тёмная обложка, золото, Playfair для заголовков
const PS_CSS = `
.pubSel *{box-sizing:border-box}
.pubSel .psWrap{max-width:860px;margin:0 auto;padding-left:16px;padding-right:16px}
.pubSel .psHero{background:#0E0E10;background-size:cover;background-position:center;color:#fff;padding:22px 0 30px;border-bottom:4px solid #F5C518}
.pubSel .psHero h1{font-family:"Playfair Display",Georgia,serif;font-weight:700;font-size:clamp(28px,6vw,44px);line-height:1.12;margin:6px 0 10px;color:#fff}
.pubSel .psLine{width:72px;height:4px;background:#F5C518;border-radius:4px;margin:26px 0 14px}
.pubSel .psEyebrow{display:block;font-size:11px;font-weight:800;letter-spacing:2.6px;text-transform:uppercase;color:#F5C518}
.pubSel .psComment{white-space:pre-line;margin:14px 0 0;padding:12px 14px;border-left:3px solid #F5C518;background:rgba(255,255,255,.07);border-radius:0 14px 14px 0;color:#eee;line-height:1.55}
.pubSel .psNav{display:flex;gap:8px;overflow-x:auto;margin-top:16px;padding-bottom:4px;scrollbar-width:none}
.pubSel .psNav button{flex:0 0 auto;display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:7px 14px 7px 7px;font-weight:800;font-size:13px;cursor:pointer;font-variant-numeric:tabular-nums}
.pubSel .psNav button span{width:24px;height:24px;border-radius:12px;background:#F5C518;color:#111;display:grid;place-items:center;font-size:12px}
.pubSel .card{background:#fff;border:1px solid #ebe7de;box-shadow:0 18px 40px rgba(20,20,20,.08)}
.pubSel .psCard{border-radius:28px!important}
.pubSel .psCard h3{font-family:"Playfair Display",Georgia,serif;font-size:24px!important;line-height:1.2}
.pubSel .psBadge{display:inline-flex;background:#0E0E10;color:#F5C518;border-radius:999px;padding:7px 12px;font-size:12px;font-weight:900;letter-spacing:.6px}
.pubSel .chip{display:inline-flex;align-items:center;background:#F4F1EA;color:#141414;border:1px solid #E6E0D3;border-radius:999px;padding:7px 12px;font-weight:800;font-size:13px}
.pubSel .chips{display:flex;gap:8px;flex-wrap:wrap}
.pubSel .psPrice{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;background:#0E0E10;color:#fff;border-radius:20px;padding:16px 18px;margin:0 0 14px}
.pubSel .psPrice small{display:block;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#F5C518}
.pubSel .psPrice b{font-size:30px;font-weight:900;font-variant-numeric:tabular-nums;line-height:1.15}
.pubSel .psPrice span{color:#c9c4ba;font-weight:700;font-size:13px;white-space:nowrap}
.pubSel .psSpecs{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:14px}
.pubSel .psSpecs div{background:#F6F4EF;border-radius:16px;padding:10px 12px}
.pubSel .psSpecs small{display:block;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#8a857c}
.pubSel .psSpecs b{font-size:15px}
.pubSel .psNote{margin:0 0 14px;padding:12px 14px;border-radius:16px;background:#FFF7D1;color:#5c4300;border-left:4px solid #F5C518;line-height:1.5}
.pubSel .psAdv{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.pubSel .psAdv span{background:#111;color:#fff;border-radius:999px;padding:8px 13px;font-size:13px;font-weight:800}
.pubSel .psH{margin:0;font-family:"Playfair Display",Georgia,serif;font-size:19px}
.pubSel .psReact{margin-top:6px;padding-top:14px;border-top:1px solid #ebe7de}
.pubSel .btn.psGold{background:#F5C518;color:#111;border:0}
.pubSel .btn.psGhost{background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.25)}
.pubSel .psContact{margin-top:24px;border-radius:28px;padding:22px;background:#0E0E10;color:#fff;border-bottom:4px solid #F5C518}
.pubSel .psContact h2{font-family:"Playfair Display",Georgia,serif;font-size:26px;margin:6px 0 4px}
.pubSel .psSpin{width:38px;height:38px;border-radius:50%;border:4px solid #e6e0d3;border-top-color:#F5C518;animation:psSpin 1s linear infinite}
@keyframes psSpin{to{transform:rotate(360deg)}}
@media (max-width:520px){.pubSel .psPrice b{font-size:26px}.pubSel .payBox table td,.pubSel .payBox table th{padding:10px 9px!important}}
`;

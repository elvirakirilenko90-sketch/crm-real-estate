// AI-помощник (12.12.2026, v2 — 23.12.2026). Каждый сотрудник подключает СВОЙ ИИ: бесплатные (Gemini, Groq, GitHub, OpenRouter),
// по своему тарифу API (OpenAI, Claude, DeepSeek, Grok, Mistral, Perplexity, Together) или любой другой сервис по адресу.
// v2: полноценный чат как в приложении ИИ — несколько чатов (таблица ai_chats, видны на всех устройствах), оформление ответов
// (заголовки, списки, таблицы, код), фото и файлы (PDF, Word, Excel, текст), копировать / повторить, переключатель «CRM»
// (с доступом к клиентам или обычный чат), «↗ Продолжить в ChatGPT / Claude / Gemini…» — там работает подписка сотрудника.
// Сервер — edge function ai-assistant: ключ хранится зашифрованным, действия в CRM — от имени сотрудника и только после «Да».
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

const UK = {
  "Помощник":"Помічник", "Подключён":"Підключено", "Не подключён":"Не підключено", "Настройки":"Налаштування", "Назад":"Назад",
  "Напишите или нажмите микрофон":"Напишіть або натисніть мікрофон", "Говорить":"Говорити", "Слушаю…":"Слухаю…", "Отправить":"Надіслати",
  "Что у меня сегодня?":"Що в мене сьогодні?", "Новый клиент":"Новий клієнт", "Подбор новостроек":"Підбір новобудов", "Сводка по клиенту":"Зведення по клієнту",
  "Думаю…":"Думаю…", "Да, выполнить":"Так, виконати", "Отмена":"Скасувати", "Выполнено":"Виконано", "Отменено":"Скасовано", "Открыть клиента":"Відкрити клієнта",
  "Создать клиента?":"Створити клієнта?", "Изменить клиента?":"Змінити клієнта?", "Запланировать?":"Запланувати?",
  "Имя":"Ім'я", "Телефон":"Телефон", "Запрос":"Запит", "Бюджет":"Бюджет", "Комнат":"Кімнат", "Район":"Район", "Оплата":"Оплата", "Следующее действие":"Наступна дія",
  "Клиент":"Клієнт", "Этап":"Етап", "Заметка":"Нотатка", "Когда":"Коли", "Что":"Що", "Действие":"Дія",
  "Такой телефон уже есть в CRM":"Такий телефон уже є в CRM", "Мой ИИ":"Мій ШІ", "Сервис":"Сервіс", "Ключ API":"Ключ API",
  "Проверить и подключить":"Перевірити та підключити", "Модель":"Модель", "Скрывать телефоны клиентов":"Приховувати телефони клієнтів",
  "Номера не отправляются в ИИ — он видит метки [ТЕЛ1]":"Номери не надсилаються в ШІ — він бачить мітки [ТЕЛ1]",
  "Отключить мой ИИ":"Відключити мій ШІ", "Как получить ключ":"Як отримати ключ",
  "Ключ видите только вы: в CRM он хранится зашифрованным. Руководитель видит только журнал действий.":"Ключ бачите тільки ви: у CRM він зберігається зашифрованим. Керівник бачить лише журнал дій.",
  "Помощник ничего не удаляет и ничего не меняет без вашего «Да».":"Помічник нічого не видаляє і нічого не змінює без вашого «Так».",
  "Подключите свой ИИ — любой, по своему тарифу или бесплатный":"Підключіть свій ШІ — будь-який, за своїм тарифом або безкоштовний",
  "Голосовой ввод в этом браузере не поддерживается — используйте микрофон на клавиатуре телефона":"Голосове введення в цьому браузері не підтримується — скористайтеся мікрофоном на клавіатурі телефону",
  "Подключено":"Підключено", "Озвучивать ответы":"Озвучувати відповіді", "Разговор":"Розмова", "Разговор голосом: после ответа микрофон включится сам":"Розмова голосом: після відповіді мікрофон увімкнеться сам",
  "Сегодня":"Сьогодні", "вопросов":"питань", "Сегодня использовано":"Сьогодні використано", "Лимит обнуляется в полночь. Так бесплатный тариф не заканчивается раньше времени.":"Ліміт обнуляється опівночі. Так безкоштовний тариф не закінчується раніше часу.",
  "Команда: использование помощника":"Команда: використання помічника", "Пока никто не подключил помощника":"Поки ніхто не підключив помічника", "упёрся в лимит":"досяг ліміту", "за 7 дней":"за 7 днів",
  "Скажите «да» или нажмите кнопку":"Скажіть «так» або натисніть кнопку", "последняя ошибка":"остання помилка", "Сохранено":"Збережено", "Проверяю ключ…":"Перевіряю ключ…",
  "Чаты":"Чати", "Новый чат":"Новий чат", "В архив":"В архів", "Копировать":"Копіювати", "Скопировано":"Скопійовано", "Повторить":"Повторити", "Продолжить в…":"Продовжити в…",
  "Прикрепить фото или файл":"Прикріпити фото або файл", "Стоп":"Стоп", "CRM включена: ИИ видит ваших клиентов и дела":"CRM увімкнено: ШІ бачить ваших клієнтів і справи",
  "CRM выключена: обычный чат с ИИ":"CRM вимкнено: звичайний чат із ШІ", "Читаю файл…":"Читаю файл…", "Адрес сервиса":"Адреса сервісу", "Модель (необязательно)":"Модель (необов'язково)",
  "Текст скопирован — вставьте его в чат":"Текст скопійовано — вставте його в чат", "Пока нет чатов":"Поки немає чатів",
};
// Помощь по подключению каждого сервиса. group: free — бесплатно; api — по своему тарифу API; any — любой другой ИИ
const PROV_HELP = {
  gemini: {group:"free", free:"✅ БЕСПЛАТНО: ключ за 1 минуту, без карты. Умеет фото и документы. Ограничение запросов в минуту/день; на бесплатном уровне Google может использовать данные для улучшения сервиса. Есть платный тариф Google — тогда без ограничений.",
    steps:["Откройте aistudio.google.com", "Get API key → Create API key", "Скопируйте ключ (AIza…) и вставьте сюда"], url:"https://aistudio.google.com/apikey"},
  groq: {group:"free", free:"✅ БЕСПЛАТНО и без карты: GPT-OSS-120B от OpenAI, Llama, Qwen. Очень быстро, до ~1000 вопросов в день.",
    steps:["Откройте console.groq.com", "API Keys → Create API Key", "Скопируйте ключ (gsk_…) и вставьте сюда"], url:"https://console.groq.com/keys"},
  github: {group:"free", free:"✅ БЕСПЛАТНО и без карты: модели ChatGPT (GPT-4.1, GPT-5-mini, GPT-4o) через аккаунт GitHub. Лимит ~40–150 вопросов в день, короткая память диалога.",
    steps:["Войдите (или зарегистрируйтесь) на github.com", "Откройте github.com/settings/personal-access-tokens/new", "Token name: CRM, Expiration: 1 год", "Permissions → Account permissions → Models: Read-only", "Generate token → скопируйте (github_pat_…) и вставьте сюда"], url:"https://github.com/settings/personal-access-tokens/new"},
  openrouter: {group:"free", free:"Один ключ — сотни моделей: ChatGPT, Claude, Gemini, Grok, DeepSeek, Llama… Модели с пометкой :free — бесплатно; остальные — по вашему балансу OpenRouter. Название модели можно вписать вручную (например openai/gpt-5, anthropic/claude-sonnet-4.5).",
    steps:["Откройте openrouter.ai и зарегистрируйтесь", "Keys → Create Key", "Скопируйте ключ (sk-or-…) и вставьте сюда"], url:"https://openrouter.ai/keys"},
  openai: {group:"api", free:"ChatGPT по API: платите только за вопросы (обычно центы в день). ⚠ Подписка ChatGPT Plus/Pro сюда не входит — у API отдельный баланс, пополнение от $5.",
    steps:["Откройте platform.openai.com тем же аккаунтом, что в ChatGPT", "Billing → пополните баланс (от $5)", "API keys → Create new secret key", "Скопируйте ключ (sk-…) и вставьте сюда"], url:"https://platform.openai.com/api-keys"},
  anthropic: {group:"api", free:"Claude по API: платите за вопросы. ⚠ Подписка Claude Pro/Max сюда не входит — у API отдельный баланс.",
    steps:["Откройте console.anthropic.com", "Billing → пополните баланс", "API Keys → Create Key", "Скопируйте ключ (sk-ant-…) и вставьте сюда"], url:"https://console.anthropic.com/settings/keys"},
  deepseek: {group:"api", free:"DeepSeek — очень дёшево (пополнение от $2), хорошо пишет по-русски и по-украински.",
    steps:["Откройте platform.deepseek.com", "Top up → пополните баланс", "API keys → Create new API key", "Скопируйте ключ (sk-…) и вставьте сюда"], url:"https://platform.deepseek.com/api_keys"},
  xai: {group:"api", free:"Grok от xAI по API. Подписка X Premium / SuperGrok сюда не входит — у API свой баланс.",
    steps:["Откройте console.x.ai", "Пополните баланс (Credits)", "API Keys → Create API key", "Скопируйте ключ (xai-…) и вставьте сюда"], url:"https://console.x.ai"},
  mistral: {group:"api", free:"Mistral (Франция): есть бесплатный пробный тариф «Experiment» после подтверждения телефона, дальше — по балансу.",
    steps:["Откройте console.mistral.ai", "Выберите тариф (Experiment — бесплатно)", "API Keys → Create new key", "Скопируйте ключ и вставьте сюда"], url:"https://console.mistral.ai/api-keys"},
  perplexity: {group:"api", free:"Perplexity — ответы с поиском в интернете и ссылками на источники (новости, цены, законы). Подписка Perplexity Pro даёт $5 в месяц на API. Доступ к CRM у этой модели не работает — только обычный чат.",
    steps:["Откройте perplexity.ai/account/api", "Пополните баланс (или используйте $5 от Pro)", "Generate API key", "Скопируйте ключ (pplx-…) и вставьте сюда"], url:"https://www.perplexity.ai/account/api"},
  together: {group:"api", free:"Together AI — открытые модели (Llama, Qwen, DeepSeek) по низкой цене.",
    steps:["Откройте api.together.ai", "Settings → API Keys", "Скопируйте ключ и вставьте сюда"], url:"https://api.together.ai/settings/api-keys"},
  custom: {group:"any", free:"Любой другой ИИ, совместимый с OpenAI: Qwen (Alibaba), Kimi, YandexGPT через шлюз, Azure OpenAI, корпоративный сервер агентства, свой Ollama / LM Studio через туннель и т.д. Нужны адрес сервиса (обычно оканчивается на /v1), ключ (если есть) и название модели.",
    steps:["Возьмите в кабинете вашего сервиса адрес API (base URL) и ключ", "Вставьте адрес, ключ и, если сервис не показывает список моделей, название модели"], url:""},
  vercel: {group:"agency", free:"ChatGPT через Vercel агентства ($5 в месяц бесплатно).", steps:["Ничего получать не нужно — просто нажмите «Подключить»"], url:""},
  make: {group:"agency", free:"ChatGPT через Make агентства (кредиты тарифа Make).", steps:["Ничего получать не нужно — просто нажмите «Подключить»"], url:""},
};
// «↗ Продолжить в…»: вопрос с историей открывается в приложении ИИ сотрудника — там работает его подписка (ChatGPT Plus, Claude Pro, Gemini…)
const HANDOFF = [
  {id:"chatgpt", label:"ChatGPT", url:q => `https://chatgpt.com/?q=${encodeURIComponent(q)}`},
  {id:"claude", label:"Claude", url:q => `https://claude.ai/new?q=${encodeURIComponent(q)}`},
  {id:"gemini", label:"Gemini", url:() => "https://gemini.google.com/app", copy:true},
  {id:"perplexity", label:"Perplexity", url:q => `https://www.perplexity.ai/search?q=${encodeURIComponent(q)}`},
  {id:"grok", label:"Grok", url:q => `https://grok.com/?q=${encodeURIComponent(q)}`},
  {id:"copilot", label:"Copilot", url:q => `https://copilot.microsoft.com/?q=${encodeURIComponent(q)}`},
  {id:"deepseek", label:"DeepSeek", url:() => "https://chat.deepseek.com", copy:true},
];
const GOLD = "#F5C518", INK = "#1a1a05", LINE = "#27272a", CARD = "#17171a", MUTED = "#a1a1aa";
const btn = (on) => ({minHeight:44, padding:"0 14px", borderRadius:12, border:on ? 0 : "1.5px solid #3f3f46", background:on ? GOLD : "transparent", color:on ? INK : "inherit", fontWeight:800, cursor:"pointer", font:"inherit"});
const chip = {minHeight:36, padding:"0 12px", borderRadius:999, border:"1.5px solid #3f3f46", background:"transparent", color:"inherit", fontWeight:700, fontSize:13, cursor:"pointer"};
const mini = {minHeight:32, padding:"0 10px", borderRadius:10, border:"1px solid #3f3f46", background:"transparent", color:MUTED, fontWeight:700, fontSize:12, cursor:"pointer"};

async function call(body){
  const {data, error} = await supabase.functions.invoke("ai-assistant", {body});
  if(error){ let msg = error.message; try { const j = await error.context?.json?.(); if(j?.error) msg = j.error; } catch {} return {ok:false, error:msg}; }
  return data || {ok:false, error:"Нет ответа"};
}

// ---------- оформление ответа (markdown без сторонних библиотек и без вставки HTML) ----------
function inline(text, kp = ""){
  const out = []; let rest = String(text || ""); let i = 0;
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?»"']|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;
  while(rest){
    const m = rest.match(re); if(!m){ out.push(rest); break; }
    if(m.index) out.push(rest.slice(0, m.index));
    const t = m[0]; const k = `${kp}i${i++}`;
    if(t.startsWith("**")) out.push(<b key={k}>{t.slice(2, -2)}</b>);
    else if(t.startsWith("`")) out.push(<code key={k} style={{background:"#27272a", padding:"1px 5px", borderRadius:6, fontSize:"0.92em"}}>{t.slice(1, -1)}</code>);
    else if(t.startsWith("[")){ const mm = t.match(/^\[([^\]]+)\]\((.+)\)$/); out.push(<a key={k} href={mm[2]} target="_blank" rel="noreferrer" style={{color:GOLD}}>{mm[1]}</a>); }
    else if(/^https?:/.test(t)) out.push(<a key={k} href={t} target="_blank" rel="noreferrer" style={{color:GOLD, wordBreak:"break-all"}}>{t}</a>);
    else out.push(<i key={k}>{t.slice(1, -1)}</i>);
    rest = rest.slice(m.index + t.length);
  }
  return out;
}
function Markdown({text}){
  const lines = String(text || "").replace(/\r/g, "").split("\n"); const blocks = []; let i = 0;
  const isTableSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = l => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
  while(i < lines.length){
    const l = lines[i]; const k = `b${i}`;
    if(/^```/.test(l)){ const body = []; i++; while(i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]); i++;
      blocks.push(<pre key={k} style={{background:"#0d0d0f", border:`1px solid ${LINE}`, borderRadius:10, padding:"10px 12px", overflowX:"auto", fontSize:13, margin:0}}><code>{body.join("\n")}</code></pre>); continue; }
    if(/^\s*\|/.test(l) && i + 1 < lines.length && isTableSep(lines[i + 1])){
      const head = cells(l); const rows = []; i += 2; while(i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push(<div key={k} style={{overflowX:"auto"}}><table style={{borderCollapse:"collapse", fontSize:14, minWidth:"60%"}}><thead><tr>{head.map((h, j) => <th key={j} style={{textAlign:"left", padding:"6px 8px", borderBottom:`1.5px solid ${GOLD}`}}>{inline(h, k + j)}</th>)}</tr></thead>
        <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} style={{padding:"6px 8px", borderBottom:`1px solid ${LINE}`, verticalAlign:"top"}}>{inline(c, `${k}${ri}${j}`)}</td>)}</tr>)}</tbody></table></div>); continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if(h){ const sz = [0, 19, 17, 16, 15][h[1].length]; blocks.push(<div key={k} style={{fontWeight:800, fontSize:sz, marginTop:4}}>{inline(h[2], k)}</div>); i++; continue; }
    if(/^\s*([-*•]|\d+[.)])\s+/.test(l)){
      const ordered = /^\s*\d/.test(l); const items = [];
      while(i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && (/^\s{2,}/.test(lines[i]) || /^\s*\d/.test(lines[i]) === ordered)){ const ind = (lines[i].match(/^\s*/)[0].length >= 2); items.push([ind, lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, "")]); i++; }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(<Tag key={k} style={{margin:0, paddingLeft:22, display:"grid", gap:3}}>{items.map(([ind, t], j) => <li key={j} style={ind ? {marginLeft:16} : null}>{inline(t, k + j)}</li>)}</Tag>); continue; }
    if(/^>\s?/.test(l)){ const body = []; while(i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(<div key={k} style={{borderLeft:`3px solid ${GOLD}`, paddingLeft:10, color:"#d4d4d8"}}>{inline(body.join(" "), k)}</div>); continue; }
    if(/^\s*(---|\*\*\*)\s*$/.test(l)){ blocks.push(<hr key={k} style={{border:0, borderTop:`1px solid ${LINE}`, width:"100%"}}/>); i++; continue; }
    if(!l.trim()){ i++; continue; }
    const para = []; while(i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\s*([-*•]|\d+[.)])\s+|>|\s*\|)/.test(lines[i])) para.push(lines[i++]);
    if(!para.length){ para.push(lines[i++]); }
    blocks.push(<p key={k} style={{margin:0, whiteSpace:"pre-wrap"}}>{inline(para.join("\n"), k)}</p>);
  }
  return <div style={{display:"grid", gap:8, lineHeight:1.5, overflowWrap:"anywhere"}}>{blocks}</div>;
}

// ---------- вложения: фото сжимаются в браузере; PDF / Word / Excel / текст превращаются в текст ----------
const LIBS = {
  pdf: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
  xlsx: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  docx: "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js",
};
const loaded = {};
const loadLib = (src) => loaded[src] ||= new Promise((ok, bad) => { const el = document.createElement("script"); el.src = src; el.async = true; el.onload = ok; el.onerror = () => { delete loaded[src]; bad(new Error("Не удалось загрузить модуль чтения файла")); }; document.head.appendChild(el); });
function resizeImage(file, max, q = 0.85){
  return new Promise((ok, bad) => { const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/jpeg", q)); };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("Не удалось открыть фото")); }; img.src = url; });
}
const MAX_FILE_TEXT = 60000;
async function fileToText(file){
  const name = file.name || "файл"; const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || "";
  if(ext === "pdf" || file.type === "application/pdf"){
    await loadLib(LIBS.pdf); const pdfjs = window.pdfjsLib; pdfjs.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
    const doc = await pdfjs.getDocument({data: await file.arrayBuffer()}).promise; const out = [];
    for(let p = 1; p <= Math.min(doc.numPages, 60); p++){ const tc = await (await doc.getPage(p)).getTextContent(); out.push(tc.items.map(x => x.str).join(" ")); if(out.join("\n").length > MAX_FILE_TEXT) break; }
    const t = out.join("\n\n").trim(); if(!t) throw new Error("В PDF нет текста (скан) — сфотографируйте страницы и прикрепите как фото");
    return {text:t, note:doc.numPages > 60 ? `первые 60 из ${doc.numPages} стр.` : `${doc.numPages} стр.`};
  }
  if(/^(xlsx|xlsm|xls|ods)$/.test(ext)){
    await loadLib(LIBS.xlsx); const X = window.XLSX; const wb = X.read(await file.arrayBuffer(), {type:"array"});
    return {text:wb.SheetNames.slice(0, 8).map(n => `Лист «${n}»:\n${X.utils.sheet_to_csv(wb.Sheets[n]).split("\n").slice(0, 400).join("\n")}`).join("\n\n")};
  }
  if(ext === "docx"){ await loadLib(LIBS.docx); const r = await window.mammoth.extractRawText({arrayBuffer: await file.arrayBuffer()}); return {text:r.value || ""}; }
  if(/^(txt|csv|tsv|md|json|xml|html?|log|ini|yml|yaml|js|ts|py|sql|rtf)$/.test(ext) || /^text\//.test(file.type)) return {text:await file.text()};
  throw new Error(`Файл «${name}»: такой формат пока не читается. Подходят фото, PDF, Word (.docx), Excel, CSV и текст.`);
}

// содержимое для сервера: текст + картинки (полные — только у последнего сообщения, раньше — уменьшенные)
const toWire = (m, last) => { if(!m.images?.length) return m.content;
  return [{type:"text", text:m.content || "Что на фото?"}, ...m.images.map(x => ({type:"image", data:(last && x.full) || x.thumb}))]; };
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
const maskPhones = (t) => String(t || "").replace(PHONE_RE, (raw) => { const d = raw.replace(/\D/g, ""); return d.length >= 9 && d.length <= 13 && !/^\s*\d{4}-\d{2}-\d{2}/.test(raw) ? "[тел.]" : raw; });
const titleOf = (msgs) => { const u = msgs.find(m => m.role === "user" && (m.content || "").trim()); return u ? u.content.replace(/\s+/g, " ").trim().slice(0, 60) : "Новый чат"; };
const forStore = (msgs) => msgs.slice(-80).map(m => ({...m, images:m.images?.map(x => ({thumb:x.thumb, name:x.name}))}));

export default function AssistantPage({currentProfile, lang = "ru", onOpenLead}){
  const T = t => lang === "uk" ? (UK[t] || t) : t;
  const me = String(currentProfile?.email || "").toLowerCase();
  const oldStore = `ai_chat_${me}`;
  const [st, setSt] = useState(null);        // статус подключения
  const [view, setView] = useState("chat");  // chat | settings
  const [initProv, setInitProv] = useState(null);
  const [chats, setChats] = useState([]); const [chatId, setChatId] = useState(null); const [drawer, setDrawer] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [toast, setToast] = useState("");
  const [att, setAtt] = useState([]); const [reading, setReading] = useState(false); const fileRef = useRef(null);
  const [crm, setCrm] = useState(true); const [models, setModels] = useState(null); const [modelOpen, setModelOpen] = useState(false);
  const [handoff, setHandoff] = useState(null); // индекс сообщения, для которого открыт список «Продолжить в…»
  const [listening, setListening] = useState(false); const recRef = useRef(null); const endRef = useRef(null);
  const genRef = useRef(0); const chatIdRef = useRef(null); useEffect(() => { chatIdRef.current = chatId; }, [chatId]);
  // голосовой режим: ответы озвучиваются; «Разговор» — после ответа микрофон включается сам; «да» / «нет» голосом подтверждают действия
  const [speak, setSpeak] = useState(() => { try { return localStorage.getItem("ai_speak") !== "0"; } catch { return true; } });
  const [convo, setConvo] = useState(false);
  const msgsRef = useRef(msgs); useEffect(() => { msgsRef.current = msgs; }, [msgs]);
  const convoRef = useRef(convo); useEffect(() => { convoRef.current = convo; }, [convo]);
  const micRef = useRef(null);
  useEffect(() => { try { localStorage.setItem("ai_speak", speak ? "1" : "0"); } catch {} if(!speak) try { window.speechSynthesis?.cancel(); } catch {} }, [speak]);
  useEffect(() => { if(!toast) return; const t = setTimeout(() => setToast(""), 2500); return () => clearTimeout(t); }, [toast]);
  const say = (txt, then) => {
    const synth = window.speechSynthesis; const clean = String(txt || "").replace(/\*\*/g, "").replace(/[#*_`>|]/g, "").replace(/\$(\d)/g, "$1 долларов ").slice(0, 1200);
    if(!speak || !synth || !clean.trim()){ then && then(); return; }
    try { synth.cancel(); const u = new SpeechSynthesisUtterance(clean); u.lang = lang === "uk" ? "uk-UA" : "ru-RU";
      const v = synth.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith(lang === "uk" ? "uk" : "ru")); if(v) u.voice = v;
      u.rate = 1.05; u.onend = () => then && then(); u.onerror = () => then && then(); synth.speak(u); } catch { then && then(); } };
  const listenAgain = () => { if(convoRef.current) setTimeout(() => micRef.current && micRef.current(), 300); };

  // ---- чаты: хранятся в базе (ai_chats), видны с телефона и компьютера; старая переписка из этого браузера переносится первым чатом ----
  const loadChats = async () => { const {data} = await supabase.from("ai_chats").select("id,title,updated_at").eq("archived", false).order("updated_at", {ascending:false}).limit(60); setChats(data || []); return data || []; };
  const openChat = async (id) => { setDrawer(false); setErr(""); setHandoff(null); genRef.current++; setBusy(false);
    if(!id){ setChatId(null); setMsgs([]); return; }
    const {data} = await supabase.from("ai_chats").select("id,messages").eq("id", id).maybeSingle(); setChatId(id); setMsgs(Array.isArray(data?.messages) ? data.messages : []); };
  const saveChat = async (list) => {
    const row = {title:titleOf(list), messages:forStore(list), updated_at:new Date().toISOString()};
    if(chatIdRef.current){ await supabase.from("ai_chats").update(row).eq("id", chatIdRef.current); }
    else { const {data} = await supabase.from("ai_chats").insert(row).select("id").maybeSingle(); if(data?.id){ chatIdRef.current = data.id; setChatId(data.id); } }
    loadChats();
  };
  useEffect(() => { (async () => {
    const r = await call({action:"status"}); setSt(r); if(r.ok){ setCrm(r.crm_tools !== false); if(!r.connected) setView("settings"); }
    let list = await loadChats();
    try { const old = JSON.parse(localStorage.getItem(oldStore) || "[]"); const flag = `ai_chat_moved_${me}`;
      if(old.length && !localStorage.getItem(flag)){ const {data} = await supabase.from("ai_chats").insert({title:titleOf(old), messages:forStore(old)}).select("id").maybeSingle();
        if(data?.id){ localStorage.setItem(flag, "1"); list = await loadChats(); } } } catch {}
    // последний чат открываем, если он был сегодня; иначе — новый чат
    if(list[0] && Date.now() - new Date(list[0].updated_at).getTime() < 12 * 3600000) openChat(list[0].id);
  })(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({behavior:"smooth", block:"end"}); }, [msgs, busy]);

  const wireText = (m) => `${m.content || ""}${m.fileText || ""}`;
  const ask = async (list, viaVoice) => {
    const gen = ++genRef.current; setBusy(true); setErr("");
    const hist = list.filter(m => (m.role === "user" || m.role === "assistant") && !m.local).slice(-30);
    const history = hist.map((m, i) => ({role:m.role, content:m.role === "user" ? toWire({...m, content:wireText(m)}, i === hist.length - 1) : m.content}));
    const r = await call({action:"chat", messages:history, lang, crm});
    if(gen !== genRef.current) return; // нажали «Стоп» или открыли другой чат
    setBusy(false); if(r.usage) setSt(x => ({...x, usage:r.usage}));
    if(!r.ok){ setErr(r.error || "Ошибка"); if(viaVoice) say(r.error || "Ошибка"); saveChat(list); return; } // вопрос сохраняется, даже если ИИ не ответил
    const props = (r.proposals || []).map(p => ({...p, state:"new"}));
    const next = [...list, {role:"assistant", content:r.reply || "", proposals:props, model:r.model, at:Date.now()}];
    setMsgs(next); saveChat(next);
    if(viaVoice) say(`${r.reply || ""}${props.length ? (lang === "uk" ? " Скажіть «так», щоб виконати, або «ні»." : " Скажите «да», чтобы выполнить, или «нет».") : ""}`, listenAgain);
  };
  const send = async (q, viaVoice = false) => {
    const t = String(q ?? text).trim(); if((!t && !att.length) || busy || reading) return;
    const images = att.filter(a => a.kind === "image").map(a => ({thumb:a.thumb, full:a.full, name:a.name}));
    const files = att.filter(a => a.kind === "file");
    const fileText = files.map(f => `\n\n📎 Файл «${f.name}»${f.note ? ` (${f.note})` : ""}:\n"""\n${f.text.slice(0, MAX_FILE_TEXT)}\n"""`).join("");
    setText(""); setAtt([]);
    const msg = {role:"user", content:t || (images.length ? "" : "Разбери файл"), at:Date.now(), ...(images.length ? {images} : {}), ...(files.length ? {files:files.map(f => ({name:f.name, note:f.note})), fileText} : {})};
    const next = [...msgs, msg]; setMsgs(next); ask(next, viaVoice);
  };
  const regenerate = () => { if(busy) return; let list = [...msgs]; while(list.length && list[list.length - 1].role === "assistant") list.pop(); if(!list.length) return; setMsgs(list); ask(list, false); };
  const stop = () => { genRef.current++; setBusy(false); };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); setToast(T("Скопировано")); } catch { setToast("—"); } };
  const goHandoff = async (h, mi) => {
    setHandoff(null);
    const upto = msgs.slice(0, mi + 1).filter(m => !m.local && (m.content || m.fileText)).slice(-10);
    let q = upto.length === 1 ? wireText(upto[0]) : `Продолжим разговор. Вот наша переписка:\n\n${upto.map(m => `${m.role === "user" ? "Я" : "ИИ"}: ${wireText(m)}`).join("\n\n")}\n\nОтветь на моё последнее сообщение / продолжи.`;
    if(st?.hide_phones !== false) q = maskPhones(q);
    if(q.length > 6000) q = "…" + q.slice(-6000);
    if(h.copy){ try { await navigator.clipboard.writeText(q); } catch {} setToast(T("Текст скопирован — вставьте его в чат")); }
    window.open(h.url(q), "_blank", "noopener");
  };
  const pickFiles = async (list) => {
    const arr = [...(list || [])].slice(0, 6); if(!arr.length) return; setReading(true); setErr("");
    for(const f of arr){
      try {
        if(/^image\//.test(f.type)){ if(att.filter(a => a.kind === "image").length >= 4) { setErr("Не больше 4 фото в одном сообщении"); continue; }
          const [full, thumb] = await Promise.all([resizeImage(f, 1600), resizeImage(f, 360, 0.7)]); setAtt(a => [...a, {kind:"image", name:f.name, full, thumb}]); }
        else { const r = await fileToText(f); setAtt(a => [...a, {kind:"file", name:f.name, text:r.text, note:r.note || `${Math.round(r.text.length / 1000)} тыс. знаков`}]); }
      } catch(e) { setErr(e.message || String(e)); }
    }
    setReading(false); if(fileRef.current) fileRef.current.value = "";
  };
  const toggleCrm = async () => { const v = !crm; setCrm(v); setToast(v ? T("CRM включена: ИИ видит ваших клиентов и дела") : T("CRM выключена: обычный чат с ИИ")); await call({action:"settings", crm_tools:v}); };
  const openModels = async () => { setModelOpen(true); if(!models){ const r = await call({action:"models"}); setModels(r.ok ? r.models : [st.model]); } };
  const setModel = async (m) => { setModelOpen(false); if(!m || m === st.model) return; setSt(x => ({...x, model:m})); await call({action:"settings", model:m}); };

  // голосом: «да» / «нет» на ожидающие подтверждения действия, иначе — обычный вопрос помощнику
  const YES = /^(да|так|ага|угу|давай|ок|окей|okay|yes|подтвержда|выполн|викона|делай|роби|верно|правильно|звісно|конечно)/i;
  const NO = /^(нет|ні|не надо|не треба|отмена|отмени|скасу|стоп)/i;
  const handleVoice = async (t) => {
    const all = msgsRef.current; const mi = all.length - 1; const last = all[mi];
    const pending = last && last.role === "assistant" ? (last.proposals || []).map((p, i) => [p, i]).filter(([p]) => p.state === "new") : [];
    const w = t.trim().toLowerCase().replace(/[.,!?…]+/g, "");
    if(pending.length && YES.test(w) && w.split(/\s+/).length <= 4){
      setMsgs(m => [...m, {role:"user", content:t, at:Date.now(), local:true}]);
      const done = [];
      for(const [, pi] of pending){ const r = await decide(mi, pi, true); done.push(r?.ok ? r.text : (r?.error || "ошибка")); }
      say("Готово. " + done.join(". "), listenAgain); return;
    }
    if(pending.length && NO.test(w) && w.split(/\s+/).length <= 4){
      setMsgs(m => [...m, {role:"user", content:t, at:Date.now(), local:true}]);
      for(const [, pi] of pending) await decide(mi, pi, false);
      say(lang === "uk" ? "Скасовано." : "Отменил.", listenAgain); return;
    }
    send(t, true);
  };
  const decide = async (mi, pi, yes) => {
    const p = msgsRef.current[mi].proposals[pi];
    const upd = (patch) => setMsgs(m => { const n = m.map((x, i) => i !== mi ? x : {...x, proposals:x.proposals.map((y, j) => j !== pi ? y : {...y, ...patch})}); if(patch.state === "done" || patch.state === "cancelled") saveChat(n); return n; });
    if(!yes){ upd({state:"cancelled"}); return {ok:true}; }
    upd({state:"busy"});
    // тип действия с большой буквы, как в календаре: «звонок» → «Звонок»
    const EV = ["Звонок","Встреча","Показ","Задача"]; const fixT = v => v ? (EV.find(x => x.toLowerCase() === String(v).toLowerCase().trim()) || v) : v;
    const args = {...p.args, ...(p.args?.type ? {type:fixT(p.args.type)} : {}), ...(p.args?.next_type ? {next_type:fixT(p.args.next_type)} : {})};
    const r = await call({action:"exec", proposal:{kind:p.kind, args}});
    if(!r.ok) upd({state:"new", error:r.error || "Ошибка"}); else upd({state:"done", result:r.text, lead_id:r.lead_id, error:""});
    return r;
  };
  // голос: встроенное распознавание телефона/браузера (бесплатно)
  const mic = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!SR){ setErr(T("Голосовой ввод в этом браузере не поддерживается — используйте микрофон на клавиатуре телефона")); return; }
    if(listening){ try { recRef.current?.stop(); } catch {} return; }
    try { window.speechSynthesis?.cancel(); } catch {}
    const rec = new SR(); recRef.current = rec; rec.lang = lang === "uk" ? "uk-UA" : "ru-RU"; rec.interimResults = true; rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => { let interim = ""; for(let i = e.resultIndex; i < e.results.length; i++){ const r = e.results[i]; if(r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; } setText((finalText + interim).trim()); };
    rec.onerror = (e) => { setListening(false); if(e.error !== "no-speech" && e.error !== "aborted") setErr(`Микрофон: ${e.error}`); };
    rec.onend = () => { setListening(false); if(finalText.trim()){ setText(""); handleVoice(finalText.trim()); } };
    setErr(""); setListening(true); try { rec.start(); } catch { setListening(false); }
  };
  micRef.current = mic;

  if(!st) return <div className="card" style={{padding:20}}>…</div>;
  if(view === "settings") return <AssistantSettings st={st} T={T} lang={lang} initProv={initProv} onBack={st.connected ? () => setView("chat") : null} onChanged={async (go) => { const r = await call({action:"status"}); setSt(r); setModels(null); if(r.ok) setCrm(r.crm_tools !== false); if(go && r.connected) setView("chat"); }}/>;

  const lastAi = msgs.map(m => m.role).lastIndexOf("assistant");
  const chips = crm ? [T("Что у меня сегодня?"), `${T("Новый клиент")}: `, `${T("Подбор новостроек")} для `, `${T("Сводка по клиенту")} `]
    : [lang === "uk" ? "Напиши оголошення про продаж квартири" : "Напиши объявление о продаже квартиры", lang === "uk" ? "Порахуй розстрочку" : "Посчитай рассрочку", lang === "uk" ? "Переклади на англійську" : "Переведи на английский", lang === "uk" ? "Як відповісти клієнту на заперечення" : "Как ответить клиенту на возражение"];
  return <div style={{display:"grid", gridTemplateRows:"auto 1fr auto", gridTemplateColumns:"minmax(0, 1fr)", minHeight:"calc(100vh - 210px)", gap:0, maxWidth:820, margin:"0 auto", position:"relative"}}>
    <div style={{display:"grid", gridTemplateColumns:"minmax(0, 1fr)", gap:8, padding:"6px 2px 10px", borderBottom:`1px solid ${LINE}`}}>
      <div style={{display:"flex", alignItems:"center", gap:8}}>
        <button aria-label={T("Чаты")} title={T("Чаты")} style={{...btn(false), width:44, padding:0}} onClick={() => { setDrawer(true); loadChats(); }}>☰</button>
        <div style={{flex:1, minWidth:0}}><b style={{fontSize:17, display:"block", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{chatId ? (chats.find(c => c.id === chatId)?.title || T("Помощник")) : T("Новый чат")}</b>
          <div style={{fontSize:12, fontWeight:700, color:st.last_error ? "#f87171" : "#a3e635", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>● {st.provider_label}{st.last_error ? ` · ${T("последняя ошибка")}: ${st.last_error}` : ""}</div></div>
        <button aria-label={T("Новый чат")} title={T("Новый чат")} style={{...btn(false), width:44, padding:0, fontSize:20}} onClick={() => openChat(null)}>＋</button>
        <button aria-label={T("Настройки")} style={{...btn(false), width:44, padding:0}} onClick={() => setView("settings")}>⚙</button>
      </div>
      <div style={{display:"flex", gap:6, flexWrap:"wrap", alignItems:"center"}}>
        <span style={{position:"relative"}}><button style={{...chip, minHeight:34, maxWidth:220, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap"}} onClick={openModels} title={T("Модель")}>🧠 {st.model} ▾</button>
          {modelOpen && <div style={{position:"absolute", top:40, left:0, zIndex:30, background:CARD, border:`1px solid ${LINE}`, borderRadius:12, padding:6, maxHeight:320, overflowY:"auto", minWidth:240, boxShadow:"0 10px 30px rgba(0,0,0,.5)"}}>
            {!models ? <div style={{padding:10, color:MUTED}}>…</div> : models.map(m => <button key={m} onClick={() => setModel(m)} style={{display:"block", width:"100%", textAlign:"left", padding:"8px 10px", border:0, borderRadius:8, background:m === st.model ? "rgba(245,197,24,.15)" : "transparent", color:m === st.model ? GOLD : "inherit", cursor:"pointer", font:"inherit", fontSize:13}}>{m}</button>)}
            <button onClick={() => setModelOpen(false)} style={{...mini, width:"100%", marginTop:4}}>✕</button></div>}</span>
        <button aria-pressed={crm} title={crm ? T("CRM включена: ИИ видит ваших клиентов и дела") : T("CRM выключена: обычный чат с ИИ")} style={{...chip, minHeight:34, ...(crm ? {borderColor:GOLD, color:GOLD} : {})}} onClick={toggleCrm}>{crm ? "🔗 CRM" : "💬 Чат"}</button>
        <button aria-pressed={speak} title={T("Озвучивать ответы")} aria-label={T("Озвучивать ответы")} style={{...chip, minHeight:34, ...(speak ? {borderColor:GOLD, color:GOLD} : {})}} onClick={() => setSpeak(!speak)}>{speak ? "🔊" : "🔇"}</button>
        <button aria-pressed={convo} title={T("Разговор голосом: после ответа микрофон включится сам")} style={{...chip, minHeight:34, ...(convo ? {borderColor:GOLD, background:GOLD, color:INK} : {})}} onClick={() => { const v = !convo; setConvo(v); if(v){ setSpeak(true); if(!listening) mic(); } }}>🎧 {T("Разговор")}</button>
        {st.usage && !st.paid && <span style={{fontSize:12, color:st.usage.questions >= st.usage.q_day ? "#f87171" : MUTED, fontWeight:700}}>{T("Сегодня")}: {st.usage.questions}/{st.usage.q_day}</span>}
      </div>
    </div>

    <div style={{overflowY:"auto", padding:"14px 2px", display:"flex", flexDirection:"column", gap:12}} onClick={() => { if(handoff != null) setHandoff(null); }}>
      {msgs.length === 0 && <div style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:"18px 18px 18px 6px", padding:"12px 14px", fontSize:15, lineHeight:1.45}}>
        {crm ? (lang === "uk" ? "Вітаю! Питайте що завгодно — як у звичайному ChatGPT: тексти, переклади, розрахунки, фото й документи. Ще я бачу ваших клієнтів і справи: заведу клієнта, перенесу дзвінок, підберу новобудови." : "Здравствуйте! Спрашивайте что угодно — как в обычном ChatGPT: тексты, переводы, расчёты, фото и документы. А ещё я вижу ваших клиентов и дела: заведу клиента, перенесу звонок, подберу новостройки.")
          : (lang === "uk" ? "Звичайний чат із ШІ — без доступу до CRM. Питайте що завгодно, прикріплюйте фото й файли." : "Обычный чат с ИИ — без доступа к CRM. Спрашивайте что угодно, прикрепляйте фото и файлы.")}
        <div style={{fontSize:12, color:MUTED, marginTop:6}}>{T("Помощник ничего не удаляет и ничего не меняет без вашего «Да».")}</div></div>}
      {msgs.length === 0 && <div style={{display:"flex", flexWrap:"wrap", gap:8}}>{chips.map((c, i) => <button key={c} style={{...chip, ...(i === 0 ? {borderColor:GOLD, color:GOLD} : {})}} onClick={() => crm && i === 0 ? send(c) : setText(c)}>{c.replace(/[: ]+$/, "")}</button>)}</div>}
      {msgs.map((m, mi) => m.role === "user"
        ? <div key={mi} style={{alignSelf:"flex-end", maxWidth:"85%", display:"grid", gap:6, justifyItems:"end"}}>
            {m.images?.length > 0 && <div style={{display:"flex", gap:6, flexWrap:"wrap", justifyContent:"flex-end"}}>{m.images.map((x, j) => <img key={j} src={x.thumb} alt={x.name || "фото"} style={{width:96, height:96, objectFit:"cover", borderRadius:12, border:`1px solid ${LINE}`}}/>)}</div>}
            {m.files?.length > 0 && <div style={{display:"flex", gap:6, flexWrap:"wrap", justifyContent:"flex-end"}}>{m.files.map((f, j) => <span key={j} style={{...chip, minHeight:30, display:"inline-flex", alignItems:"center", cursor:"default"}}>📎 {f.name}</span>)}</div>}
            {m.content && <div style={{background:GOLD, color:INK, borderRadius:"18px 18px 6px 18px", padding:"10px 14px", fontSize:15, lineHeight:1.4, whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{m.content}</div>}
          </div>
        : <div key={mi} style={{display:"grid", gap:8, maxWidth:"96%"}}>
            {m.content && <div style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:"18px 18px 18px 6px", padding:"10px 14px", fontSize:15}}><Markdown text={m.content}/></div>}
            {(m.proposals || []).map((p, pi) => <Proposal key={p.id || pi} p={p} T={T} onYes={() => decide(mi, pi, true)} onNo={() => decide(mi, pi, false)} onOpen={onOpenLead}/>)}
            {m.content && <div style={{display:"flex", gap:6, flexWrap:"wrap", alignItems:"center", position:"relative"}}>
              <button style={mini} onClick={() => copy(m.content)}>📋 {T("Копировать")}</button>
              {mi === lastAi && <button style={mini} onClick={regenerate} disabled={busy}>↻ {T("Повторить")}</button>}
              <button style={mini} onClick={(e) => { e.stopPropagation(); setHandoff(handoff === mi ? null : mi); }}>↗ {T("Продолжить в…")}</button>
              {m.model && <span style={{fontSize:11, color:"#71717a"}}>{m.model}</span>}
              {handoff === mi && <div onClick={e => e.stopPropagation()} style={{position:"absolute", bottom:38, left:0, zIndex:30, background:CARD, border:`1px solid ${LINE}`, borderRadius:12, padding:6, display:"grid", gap:2, minWidth:200, boxShadow:"0 10px 30px rgba(0,0,0,.5)"}}>
                <small style={{color:MUTED, padding:"4px 8px"}}>{lang === "uk" ? "Відкрити розмову у своєму застосунку (працює ваша підписка):" : "Открыть разговор в своём приложении (работает ваша подписка):"}</small>
                {HANDOFF.map(h => <button key={h.id} onClick={() => goHandoff(h, mi)} style={{textAlign:"left", padding:"8px 10px", border:0, borderRadius:8, background:"transparent", color:"inherit", cursor:"pointer", font:"inherit", fontWeight:700}}>{h.label}{h.copy ? <small style={{color:MUTED, fontWeight:400}}> · {lang === "uk" ? "скопіюю текст" : "скопирую текст"}</small> : null}</button>)}</div>}
            </div>}
          </div>)}
      {busy && <div style={{display:"flex", gap:10, alignItems:"center", color:MUTED, fontSize:14}}>{T("Думаю…")}<button style={mini} onClick={stop}>■ {T("Стоп")}</button></div>}
      {err && <div role="alert" style={{background:"rgba(239,68,68,.12)", color:"#fca5a5", borderRadius:12, padding:"10px 12px", fontSize:14, display:"grid", gap:8}}>{err}
        {/429|исчерпан|баланс|402|401/i.test(err) && <>
          <span style={{color:"#fde68a"}}>{lang === "uk" ? "Можна підключити інший ШІ (є безкоштовні — Gemini, Groq) або відкрити питання у своєму застосунку кнопкою «↗ Продовжити в…»." : "Можно подключить другой ИИ (есть бесплатные — Gemini, Groq) или открыть вопрос в своём приложении кнопкой «↗ Продолжить в…»."}</span>
          <button style={{...btn(true), justifySelf:"start"}} onClick={() => { setErr(""); setInitProv("gemini"); setView("settings"); }}>{lang === "uk" ? "Підключити інший ШІ" : "Подключить другой ИИ"}</button></>}
        {msgs.length > 0 && msgs[msgs.length - 1].role === "user" && <div style={{display:"flex", gap:6, flexWrap:"wrap", alignItems:"center"}}>
          <span style={{color:MUTED, fontSize:13}}>↗ {lang === "uk" ? "Спитати у своєму застосунку:" : "Спросить в своём приложении:"}</span>
          {HANDOFF.slice(0, 5).map(h => <button key={h.id} style={{...mini, color:"inherit"}} onClick={() => goHandoff(h, msgs.length - 1)}>{h.label}</button>)}</div>}</div>}
      <div ref={endRef}/>
    </div>

    <div style={{display:"grid", gridTemplateColumns:"minmax(0, 1fr)", gap:8, padding:"10px 2px 4px", borderTop:`1px solid ${LINE}`, position:"sticky", bottom:0, background:"var(--bg, #0B0B0C)"}}>
      {(att.length > 0 || reading) && <div style={{display:"flex", gap:6, flexWrap:"wrap", alignItems:"center"}}>
        {att.map((a, i) => <span key={i} style={{position:"relative", display:"inline-flex", alignItems:"center"}}>
          {a.kind === "image" ? <img src={a.thumb} alt={a.name} style={{width:56, height:56, objectFit:"cover", borderRadius:10, border:`1px solid ${LINE}`}}/> : <span style={{...chip, minHeight:34, display:"inline-flex", alignItems:"center", cursor:"default"}}>📎 {a.name} <small style={{color:MUTED, marginLeft:6}}>{a.note}</small></span>}
          <button aria-label="Убрать" onClick={() => setAtt(x => x.filter((_, j) => j !== i))} style={{position:"absolute", top:-6, right:-6, width:22, height:22, borderRadius:99, border:0, background:"#3f3f46", color:"#fff", cursor:"pointer", fontSize:12, lineHeight:"22px", padding:0}}>✕</button></span>)}
        {reading && <span style={{color:MUTED, fontSize:13}}>{T("Читаю файл…")}</span>}</div>}
      <div style={{display:"flex", gap:8, alignItems:"center"}}>
        <input ref={fileRef} type="file" multiple accept="image/*,.pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json" style={{display:"none"}} onChange={e => pickFiles(e.target.files)}/>
        <button aria-label={T("Прикрепить фото или файл")} title={T("Прикрепить фото или файл")} onClick={() => fileRef.current?.click()} style={{width:44, height:44, flex:"0 0 44px", borderRadius:12, border:"1.5px solid #3f3f46", background:"transparent", color:"inherit", fontSize:20, cursor:"pointer"}}>📎</button>
        <label style={{flex:1, minWidth:0}}><span className="srOnly" style={{position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)"}}>{T("Напишите или нажмите микрофон")}</span>
          <textarea rows={1} className="input" value={text} onChange={e => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 180) + "px"; }}
            onKeyDown={e => { if(e.key === "Enter" && !e.shiftKey && !/Mobi|Android/i.test(navigator.userAgent)){ e.preventDefault(); send(); } }}
            onPaste={e => { const fs = [...(e.clipboardData?.files || [])]; if(fs.length){ e.preventDefault(); pickFiles(fs); } }}
            placeholder={listening ? T("Слушаю…") : T("Напишите или нажмите микрофон")} style={{width:"100%", boxSizing:"border-box", minHeight:48, maxHeight:180, resize:"none", margin:0, fontSize:16, padding:"12px 14px", borderRadius:14}}/></label>
        {(text.trim() || att.length) && !listening
          ? <button aria-label={T("Отправить")} disabled={busy || reading} onClick={() => send()} style={{width:56, height:56, flex:"0 0 56px", borderRadius:999, border:0, background:GOLD, color:INK, fontSize:22, cursor:"pointer", opacity:busy || reading ? .5 : 1}}>➤</button>
          : <button aria-label={T("Говорить")} onClick={mic} style={{width:56, height:56, flex:"0 0 56px", borderRadius:999, border:0, background:listening ? "#ef4444" : GOLD, color:listening ? "#fff" : INK, cursor:"pointer", boxShadow:"0 6px 22px rgba(245,197,24,.3)", display:"grid", placeItems:"center"}}>
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg></button>}
      </div>
    </div>

    {toast && <div role="status" style={{position:"fixed", left:"50%", bottom:110, transform:"translateX(-50%)", background:"#27272a", color:"#fff", padding:"10px 16px", borderRadius:12, fontWeight:700, fontSize:14, zIndex:60, maxWidth:"90vw", textAlign:"center"}}>{toast}</div>}
    {drawer && <div onClick={() => setDrawer(false)} style={{position:"fixed", inset:0, background:"rgba(0,0,0,.55)", zIndex:50}}>
      <aside onClick={e => e.stopPropagation()} style={{position:"absolute", top:0, bottom:0, left:0, width:"min(340px, 88vw)", background:"#111113", borderRight:`1px solid ${LINE}`, padding:14, display:"grid", gridTemplateRows:"auto auto 1fr", gap:10}}>
        <div style={{display:"flex", alignItems:"center", gap:8}}><b style={{flex:1, fontSize:18}}>{T("Чаты")}</b><button aria-label="Закрыть" style={{...btn(false), width:44, padding:0}} onClick={() => setDrawer(false)}>✕</button></div>
        <button style={btn(true)} onClick={() => openChat(null)}>＋ {T("Новый чат")}</button>
        <div style={{overflowY:"auto", display:"grid", gap:4, alignContent:"start"}}>
          {!chats.length && <span style={{color:MUTED}}>{T("Пока нет чатов")}</span>}
          {chats.map(c => <div key={c.id} style={{display:"flex", alignItems:"center", gap:6, borderRadius:10, background:c.id === chatId ? "rgba(245,197,24,.12)" : "transparent"}}>
            <button onClick={() => openChat(c.id)} style={{flex:1, minWidth:0, textAlign:"left", padding:"10px", border:0, background:"transparent", color:c.id === chatId ? GOLD : "inherit", cursor:"pointer", font:"inherit"}}>
              <div style={{fontWeight:700, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis"}}>{c.title}</div>
              <small style={{color:MUTED}}>{new Date(c.updated_at).toLocaleString(lang === "uk" ? "uk-UA" : "ru-RU", {day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})}</small></button>
            <button title={T("В архив")} aria-label={T("В архив")} style={{...mini, minHeight:36}} onClick={async () => { await supabase.from("ai_chats").update({archived:true}).eq("id", c.id); if(c.id === chatId) openChat(null); loadChats(); }}>🗄</button></div>)}
        </div>
      </aside></div>}
  </div>;
}

function Proposal({p, T, onYes, onNo, onOpen}){
  const a = p.args || {};
  const title = p.kind === "create_client" ? T("Создать клиента?") : p.kind === "update_client" ? T("Изменить клиента?") : T("Запланировать?");
  const money = (v, c) => v ? `${c === "UAH" ? "" : c === "EUR" ? "€" : "$"}${Number(v).toLocaleString("ru-RU")}${c === "UAH" ? " грн" : ""}` : null;
  const pay = {installment:"рассрочка", cash:"полная оплата", mortgage:"ипотека"}[a.payment];
  const rows = p.kind === "create_client" ? [[T("Имя"), a.name], [T("Телефон"), a.phone], [T("Запрос"), a.request], [T("Бюджет"), money(a.budget, a.currency)], [T("Комнат"), a.rooms], [T("Район"), a.district], [T("Оплата"), pay], [T("Следующее действие"), a.next_at ? `${a.next_type || "Звонок"} · ${a.next_at}${a.next_title ? " — " + a.next_title : ""}` : null]]
    : p.kind === "update_client" ? [[T("Клиент"), a.client_name], [T("Этап"), a.stage], [T("Бюджет"), money(a.budget, a.currency)], [T("Заметка"), a.note], [T("Следующее действие"), a.next_at ? `${a.next_type ? a.next_type + " · " : ""}${a.next_at}${a.next_title ? " — " + a.next_title : ""}` : null]]
    : [[T("Клиент"), a.client_name], [T("Действие"), a.type], [T("Когда"), a.at], [T("Что"), a.title]];
  const done = p.state === "done", off = p.state === "cancelled";
  return <section style={{background:CARD, border:`1.5px solid ${done ? "#a3e635" : off ? "#3f3f46" : GOLD}`, borderRadius:16, overflow:"hidden", opacity:off ? .6 : 1}}>
    <div style={{padding:"9px 14px", background:done ? "rgba(163,230,53,.12)" : "rgba(245,197,24,.12)", color:done ? "#a3e635" : GOLD, fontWeight:800, fontSize:14}}>{done ? `✓ ${T("Выполнено")}: ${p.result || ""}` : off ? T("Отменено") : title}</div>
    <dl style={{margin:0, padding:"4px 14px 8px", display:"grid", gridTemplateColumns:"minmax(90px, 34%) 1fr", fontSize:14}}>
      {rows.filter(r => r[1] != null && r[1] !== "").map(([k, v]) => <React.Fragment key={k}><dt style={{padding:"7px 0", color:MUTED, borderBottom:`1px solid ${LINE}`}}>{k}</dt><dd style={{margin:0, padding:"7px 0", fontWeight:700, borderBottom:`1px solid ${LINE}`, whiteSpace:"pre-wrap"}}>{String(v)}</dd></React.Fragment>)}
    </dl>
    {a.duplicate && !done && <div style={{margin:"0 14px 10px", padding:"8px 10px", borderRadius:10, background:"rgba(239,68,68,.12)", color:"#fca5a5", fontSize:13}}>⚠ {T("Такой телефон уже есть в CRM")}: <button style={{...chip, minHeight:30, color:"#fca5a5", borderColor:"#7f1d1d"}} onClick={() => onOpen && onOpen(a.duplicate.id)}>{a.duplicate.name}</button></div>}
    {p.error && <div role="alert" style={{margin:"0 14px 10px", color:"#fca5a5", fontSize:13}}>{p.error}</div>}
    {!done && !off && <div style={{display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, padding:"0 14px 12px"}}>
      <button style={btn(true)} disabled={p.state === "busy"} onClick={onYes}>{p.state === "busy" ? "…" : T("Да, выполнить")}</button>
      <button style={btn(false)} disabled={p.state === "busy"} onClick={onNo}>{T("Отмена")}</button></div>}
    {done && p.lead_id && onOpen && <div style={{padding:"0 14px 12px"}}><button style={btn(false)} onClick={() => onOpen(p.lead_id)}>{T("Открыть клиента")}</button></div>}
  </section>;
}

// счётчик за сегодня: вопросы из дневного лимита (лимиты задаются в настройках сервера ai_limits)
function UsageBar({u, T}){
  const pct = Math.min(100, Math.round(u.questions / Math.max(1, u.q_day) * 100));
  return <div style={{display:"grid", gap:6}}>
    <div style={{display:"flex", justifyContent:"space-between", fontSize:13, fontWeight:700}}><span>{T("Сегодня использовано")}</span><span>{u.questions} / {u.q_day} {T("вопросов")}</span></div>
    <div style={{height:8, borderRadius:99, background:"#27272a", overflow:"hidden"}}><div style={{width:`${pct}%`, height:"100%", background:pct >= 100 ? "#f87171" : pct >= 80 ? "#f59e0b" : GOLD}}/></div>
    <small style={{color:MUTED}}>{T("Лимит обнуляется в полночь. Так бесплатный тариф не заканчивается раньше времени.")}</small></div>;
}
// сводка для директора: кто сколько спрашивал сегодня и за 7 дней
function TeamUsage({T}){
  const [d, setD] = useState(null);
  useEffect(() => { call({action:"team_usage"}).then(setD); }, []);
  if(!d) return null; if(!d.ok) return null;
  return <section style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:8}}>
    <b>{T("Команда: использование помощника")}</b>
    {!d.rows.length && <span style={{color:MUTED}}>{T("Пока никто не подключил помощника")}</span>}
    {d.rows.map(r => <div key={r.email} style={{display:"grid", gridTemplateColumns:"1fr auto", gap:2, padding:"8px 0", borderTop:`1px solid ${LINE}`}}>
      <b style={{fontSize:14}}>{r.name}</b><b style={{fontSize:14}}>{r.today_q}</b>
      <small style={{color:MUTED}}>{r.provider}{r.blocked ? ` · ${T("упёрся в лимит")}: ${r.blocked}` : ""}</small><small style={{color:MUTED}}>{T("за 7 дней")}: {r.week_q}</small></div>)}
  </section>;
}
function AssistantSettings({st, T, lang, onBack, onChanged, initProv}){
  const agencyOnly = (id) => id === "make" || id === "vercel";
  const [prov, setProv] = useState(initProv || (st.provider && !agencyOnly(st.provider) ? st.provider : "gemini")); const [key, setKey] = useState(""); const [busy, setBusy] = useState(false);
  const [base, setBase] = useState(st.base_url || ""); const [model, setModel] = useState("");
  const [msg, setMsg] = useState(""); const [models, setModels] = useState(null); const [hide, setHide] = useState(st.hide_phones !== false);
  const h = PROV_HELP[prov] || PROV_HELP.custom;
  const needKey = !agencyOnly(prov) && prov !== "custom";
  const connect = async () => { setBusy(true); setMsg(T("Проверяю ключ…")); const r = await call({action:"save_key", provider:prov, key, hide_phones:hide, base_url:base, model:model.trim() || undefined}); setBusy(false);
    if(!r.ok){ setMsg(r.error || "Ошибка"); return; } setKey(""); setMsg(`✓ ${T("Подключено")}: ${r.model}`); setModels(r.models || null); onChanged(true); };
  const loadModels = async () => { const r = await call({action:"models"}); if(r.ok) setModels(r.models); else setMsg(r.error); };
  const setting = async (patch) => { const r = await call({action:"settings", ...patch}); setMsg(r.ok ? `✓ ${T("Сохранено")}` : r.error); onChanged(); };
  const list = (st.providers || []).filter(p => !agencyOnly(p.id) || st.provider === p.id);
  const grp = (g) => list.filter(p => (PROV_HELP[p.id]?.group || "any") === g);
  const uk = lang === "uk";
  return <div style={{maxWidth:640, margin:"0 auto", display:"grid", gap:14}}>
    <div style={{display:"flex", alignItems:"center", gap:12}}>
      {onBack && <button aria-label={T("Назад")} style={{...btn(false), width:44, padding:0}} onClick={onBack}>‹</button>}
      <h2 style={{margin:0, fontSize:20, flex:1}}>{T("Мой ИИ")}</h2></div>
    {!st.connected && <p style={{margin:0, color:MUTED}}>{T("Подключите свой ИИ — любой, по своему тарифу или бесплатный")}</p>}
    {st.connected && <section style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:10}}>
      <div style={{display:"flex", gap:8, alignItems:"center", flexWrap:"wrap"}}><b style={{color:"#a3e635"}}>● {T("Подключён")}</b><span>{st.provider_label} · {st.key_hint}</span></div>
      <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Модель")}</span>
        {models ? <select className="input" style={{margin:0}} defaultValue={st.model} onChange={e => setting({model:e.target.value})}>{(models.includes(st.model) ? models : [st.model, ...models]).map(m => <option key={m} value={m}>{m}</option>)}</select>
          : <button style={{...btn(false), justifySelf:"start"}} onClick={loadModels}>{st.model} ▾</button>}</label>
      <label style={{display:"flex", gap:10, alignItems:"center", cursor:"pointer"}}><input type="checkbox" defaultChecked={st.crm_tools !== false} onChange={e => setting({crm_tools:e.target.checked})} style={{width:22, height:22}}/>
        <span><b>{uk ? "Доступ до CRM за замовчуванням" : "Доступ к CRM по умолчанию"}</b><br/><small style={{color:MUTED}}>{uk ? "Вимкніть — і це буде звичайний чат із ШІ (у чаті перемикається кнопкою «🔗 CRM»)" : "Выключите — и это будет обычный чат с ИИ (в чате переключается кнопкой «🔗 CRM»)"}</small></span></label>
      <label style={{display:"flex", gap:10, alignItems:"center", cursor:"pointer"}}><input type="checkbox" checked={hide} onChange={e => { setHide(e.target.checked); setting({hide_phones:e.target.checked}); }} style={{width:22, height:22}}/>
        <span><b>{T("Скрывать телефоны клиентов")}</b><br/><small style={{color:MUTED}}>{T("Номера не отправляются в ИИ — он видит метки [ТЕЛ1]")}</small></span></label>
      {st.usage && !st.paid && <UsageBar u={st.usage} T={T}/>}
    </section>}
    {st.is_admin && <TeamUsage T={T}/>}
    <section style={{background:"rgba(245,197,24,.07)", border:`1px solid rgba(245,197,24,.35)`, borderRadius:16, padding:14, display:"grid", gap:6, fontSize:14, lineHeight:1.5}}>
      <b>{uk ? "У мене підписка ChatGPT Plus / Claude Pro / Gemini — як нею користуватися?" : "У меня подписка ChatGPT Plus / Claude Pro / Gemini — как ей пользоваться?"}</b>
      <span>{uk ? "Підписка — це тариф самого застосунку: OpenAI, Anthropic і Google не дають підключати її до інших програм (CRM теж). Тому є два способи:" : "Подписка — это тариф самого приложения: OpenAI, Anthropic и Google не дают подключать её к другим программам (CRM тоже). Поэтому есть два способа:"}</span>
      <span>1. <b>{uk ? "Кнопка «↗ Продовжити в…»" : "Кнопка «↗ Продолжить в…»"}</b> {uk ? "під кожною відповіддю — розмова відкривається у вашому ChatGPT, Claude, Gemini, Perplexity чи Grok, і там працює ваша підписка." : "под каждым ответом — разговор открывается в вашем ChatGPT, Claude, Gemini, Perplexity или Grok, и там работает ваша подписка."}</span>
      <span>2. <b>{uk ? "Ключ API" : "Ключ API"}</b> {uk ? "того ж сервісу — тоді ШІ працює прямо тут і бачить CRM. У ключа свій баланс (зазвичай центи на день), а Gemini і Groq — безкоштовно." : "того же сервиса — тогда ИИ работает прямо здесь и видит CRM. У ключа свой баланс (обычно центы в день), а Gemini и Groq — бесплатно."}</span>
    </section>
    <section style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:12}}>
      <b>{st.connected ? (uk ? "Підключити інший ШІ" : "Подключить другой ИИ") : (uk ? "Підключити" : "Подключить")}</b>
      <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Сервис")}</span>
        <select className="input" style={{margin:0}} value={prov} onChange={e => { setProv(e.target.value); setMsg(""); setModel(""); }}>
          <optgroup label={uk ? "Безкоштовно" : "Бесплатно"}>{grp("free").map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
          <optgroup label={uk ? "За своїм тарифом (ключ API)" : "По своему тарифу (ключ API)"}>{grp("api").map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
          <optgroup label={uk ? "Будь-який інший ШІ" : "Любой другой ИИ"}>{grp("any").map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
          {grp("agency").length > 0 && <optgroup label={uk ? "Агентства" : "Агентства"}>{grp("agency").map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>}
        </select></label>
      <div style={{fontSize:14, lineHeight:1.5}}><b>{T("Как получить ключ")}:</b>
        <ol style={{margin:"6px 0", paddingLeft:20}}>{h.steps.map(s => <li key={s}>{s}</li>)}</ol>
        {h.url && <a href={h.url} target="_blank" rel="noreferrer" style={{color:GOLD, fontWeight:800}}>{h.url.replace(/^https:\/\//, "")} ↗</a>}
        <p style={{margin:"8px 0 0", color:MUTED, fontSize:13}}>{h.free}</p></div>
      {prov === "custom" && <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Адрес сервиса")}</span>
        <input className="input" style={{margin:0, fontSize:16}} inputMode="url" autoComplete="off" value={base} onChange={e => setBase(e.target.value)} placeholder="https://api.example.com/v1"/></label>}
      {!agencyOnly(prov) && <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Ключ API")}{prov === "custom" ? (uk ? " (якщо потрібен)" : " (если нужен)") : ""}</span>
        <input className="input" style={{margin:0, fontSize:16}} type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder="sk-… / AIza… / gsk_… / xai-…"/></label>}
      {(prov === "custom" || prov === "openrouter") && <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Модель (необязательно)")}</span>
        <input className="input" style={{margin:0, fontSize:16}} autoComplete="off" value={model} onChange={e => setModel(e.target.value)} placeholder={prov === "openrouter" ? "openai/gpt-5 · anthropic/claude-sonnet-4.5 · google/gemini-2.5-pro" : "qwen-plus · llama3.1 · gpt-4o"}/></label>}
      {!st.connected && <label style={{display:"flex", gap:10, alignItems:"center"}}><input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} style={{width:22, height:22}}/><span>{T("Скрывать телефоны клиентов")}</span></label>}
      <button style={btn(true)} disabled={busy || (needKey && key.trim().length < 20) || (prov === "custom" && !/^https?:\/\/\S+/.test(base.trim()))} onClick={connect}>{busy ? "…" : agencyOnly(prov) ? "Подключить" : T("Проверить и подключить")}</button>
      {msg && <div role="status" style={{fontSize:14, color:msg.startsWith("✓") ? "#a3e635" : msg === T("Проверяю ключ…") ? MUTED : "#fca5a5"}}>{msg}</div>}
      <small style={{color:MUTED}}>{T("Ключ видите только вы: в CRM он хранится зашифрованным. Руководитель видит только журнал действий.")} {T("Помощник ничего не удаляет и ничего не меняет без вашего «Да».")}</small>
    </section>
    {st.connected && <button style={{...btn(false), borderColor:"#7f1d1d", color:"#fca5a5"}} onClick={async () => { if(!window.confirm(T("Отключить мой ИИ") + "?")) return; await call({action:"disconnect"}); onChanged(); }}>{T("Отключить мой ИИ")}</button>}
  </div>;
}

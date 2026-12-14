// AI-помощник менеджера (12.12.2026). Каждый менеджер подключает СВОЙ ключ: OpenAI (ChatGPT), Gemini, OpenRouter, Groq или Claude.
// Сервер — edge function ai-assistant: ключ хранится зашифрованным, все действия — от имени менеджера и только после «Да».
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
  "Такой телефон уже есть в CRM":"Такий телефон уже є в CRM", "Мой ChatGPT":"Мій ChatGPT", "Сервис":"Сервіс", "Ключ API":"Ключ API",
  "Проверить и подключить":"Перевірити та підключити", "Модель":"Модель", "Скрывать телефоны клиентов":"Приховувати телефони клієнтів",
  "Номера не отправляются в ChatGPT — помощник видит метки [ТЕЛ1]":"Номери не надсилаються в ChatGPT — помічник бачить мітки [ТЕЛ1]",
  "Отключить мой ChatGPT":"Відключити мій ChatGPT", "Очистить чат":"Очистити чат", "Как получить ключ":"Як отримати ключ",
  "Ключ видите только вы: в CRM он хранится зашифрованным. Руководитель видит только журнал действий.":"Ключ бачите тільки ви: у CRM він зберігається зашифрованим. Керівник бачить лише журнал дій.",
  "Помощник ничего не удаляет и ничего не меняет без вашего «Да».":"Помічник нічого не видаляє і нічого не змінює без вашого «Так».",
  "Подключите свой ChatGPT или другой сервис, чтобы помощник заработал":"Підключіть свій ChatGPT або інший сервіс, щоб помічник запрацював",
  "Голосовой ввод в этом браузере не поддерживается — используйте микрофон на клавиатуре телефона":"Голосове введення в цьому браузері не підтримується — скористайтеся мікрофоном на клавіатурі телефону",
  "Подключено":"Підключено", "Озвучивать ответы":"Озвучувати відповіді", "Разговор":"Розмова", "Разговор голосом: после ответа микрофон включится сам":"Розмова голосом: після відповіді мікрофон увімкнеться сам",
  "Сегодня":"Сьогодні", "вопросов":"питань", "Сегодня использовано":"Сьогодні використано", "Лимит обнуляется в полночь. Так бесплатный тариф не заканчивается раньше времени.":"Ліміт обнуляється опівночі. Так безкоштовний тариф не закінчується раніше часу.",
  "Команда: использование помощника":"Команда: використання помічника", "Пока никто не подключил помощника":"Поки ніхто не підключив помічника", "упёрся в лимит":"досяг ліміту", "за 7 дней":"за 7 днів",
  "Скажите «да» или нажмите кнопку":"Скажіть «так» або натисніть кнопку", "последняя ошибка":"остання помилка", "Сохранено":"Збережено", "Проверяю ключ…":"Перевіряю ключ…",
};
const PROV_HELP = {
  vercel: {free:"✅ Бесплатно, ключ не нужен: ChatGPT через Vercel (там, где работает CRM), $5 бесплатно в месяц. Один раз владелец привязывает карту в Vercel → AI Gateway (деньги не списываются).",
    steps:["Ничего получать не нужно — просто нажмите «Подключить»"], url:"https://vercel.com"},
  make: {free:"✅ Ключ не нужен: ChatGPT работает через Make агентства (как у бота вашего знакомого). Расход — кредиты тарифа Make, отдельно платить OpenAI не нужно.",
    steps:["Ничего получать не нужно — просто нажмите «Подключить»"], url:"https://eu1.make.com"},
  openai: {free:"⚠ Подписка ChatGPT (Plus) сюда НЕ входит — у API отдельный баланс. Без пополнения от $5 OpenAI не отвечает (бесплатные токены дают не всем аккаунтам).",
    steps:["Откройте platform.openai.com и войдите тем же аккаунтом, что в ChatGPT", "API keys → Create new secret key", "Скопируйте ключ (sk-…) и вставьте сюда"], url:"https://platform.openai.com/api-keys"},
  gemini: {free:"✅ БЕСПЛАТНО: ключ за 1 минуту, без карты. Есть ограничение запросов в минуту/день (на бесплатном уровне Google может использовать данные для улучшения сервиса).",
    steps:["Откройте aistudio.google.com", "Get API key → Create API key", "Скопируйте ключ (AIza…) и вставьте сюда"], url:"https://aistudio.google.com/apikey"},
  openrouter: {free:"Модели с пометкой (free) — бесплатно, с дневным лимитом. Помощник сам выберет бесплатную модель.",
    steps:["Откройте openrouter.ai и зарегистрируйтесь", "Keys → Create Key", "Скопируйте ключ (sk-or-…) и вставьте сюда"], url:"https://openrouter.ai/keys"},
  github: {free:"✅ БЕСПЛАТНО и без карты: настоящие модели ChatGPT (GPT-4.1-mini, GPT-5-mini, GPT-4o-mini) через ваш аккаунт GitHub. Лимит ~150 вопросов в день на человека, короткая память диалога.",
    steps:["Войдите (или зарегистрируйтесь) на github.com", "Откройте github.com/settings/personal-access-tokens/new", "Token name: CRM, Expiration: 1 год (366 days)", "Permissions → Account permissions → Models: Read-only", "Generate token → скопируйте (github_pat_…) и вставьте сюда"], url:"https://github.com/settings/personal-access-tokens/new"},
  groq: {free:"✅ БЕСПЛАТНО и без карты: модель GPT-OSS-120B от OpenAI (открытая модель создателей ChatGPT). До ~1000 вопросов в день, очень быстро.",
    steps:["Откройте console.groq.com", "API Keys → Create API Key", "Скопируйте ключ (gsk_…) и вставьте сюда"], url:"https://console.groq.com/keys"},
  anthropic: {free:"Платно по факту использования (нужен баланс).",
    steps:["Откройте console.anthropic.com", "API Keys → Create Key", "Скопируйте ключ (sk-ant-…) и вставьте сюда"], url:"https://console.anthropic.com/settings/keys"},
};
const GOLD = "#F5C518", INK = "#1a1a05", LINE = "#27272a", CARD = "#17171a", MUTED = "#a1a1aa";
const btn = (on) => ({minHeight:44, padding:"0 14px", borderRadius:12, border:on ? 0 : "1.5px solid #3f3f46", background:on ? GOLD : "transparent", color:on ? INK : "inherit", fontWeight:800, cursor:"pointer", font:"inherit"});
const chip = {minHeight:36, padding:"0 12px", borderRadius:999, border:"1.5px solid #3f3f46", background:"transparent", color:"inherit", fontWeight:700, fontSize:13, cursor:"pointer"};

async function call(body){
  const {data, error} = await supabase.functions.invoke("ai-assistant", {body});
  if(error){ let msg = error.message; try { const j = await error.context?.json?.(); if(j?.error) msg = j.error; } catch {} return {ok:false, error:msg}; }
  return data || {ok:false, error:"Нет ответа"};
}
// простое оформление ответа: **жирный**, переносы строк
function Rich({text}){
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return <span style={{whiteSpace:"pre-wrap"}}>{parts.map((p, i) => /^\*\*[^*]+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : p)}</span>;
}

export default function AssistantPage({currentProfile, lang = "ru", onOpenLead}){
  const T = t => lang === "uk" ? (UK[t] || t) : t;
  const me = String(currentProfile?.email || "").toLowerCase();
  const store = `ai_chat_${me}`;
  const [st, setSt] = useState(null);        // статус подключения
  const [view, setView] = useState("chat");  // chat | settings
  const [initProv, setInitProv] = useState(null);
  const [msgs, setMsgs] = useState(() => { try { return JSON.parse(localStorage.getItem(store) || "[]"); } catch { return []; } });
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [listening, setListening] = useState(false); const recRef = useRef(null); const endRef = useRef(null);
  // голосовой режим: ответы озвучиваются; «Разговор» — после ответа микрофон включается сам; «да» / «нет» голосом подтверждают действия
  const [speak, setSpeak] = useState(() => { try { return localStorage.getItem("ai_speak") !== "0"; } catch { return true; } });
  const [convo, setConvo] = useState(false);
  const msgsRef = useRef(msgs); useEffect(() => { msgsRef.current = msgs; }, [msgs]);
  const convoRef = useRef(convo); useEffect(() => { convoRef.current = convo; }, [convo]);
  const micRef = useRef(null);
  useEffect(() => { try { localStorage.setItem("ai_speak", speak ? "1" : "0"); } catch {} if(!speak) try { window.speechSynthesis?.cancel(); } catch {} }, [speak]);
  const say = (txt, then) => {
    const synth = window.speechSynthesis; const clean = String(txt || "").replace(/\*\*/g, "").replace(/[#*_`>]/g, "").replace(/\$(\d)/g, "$1 долларов ").slice(0, 1200);
    if(!speak || !synth || !clean.trim()){ then && then(); return; }
    try { synth.cancel(); const u = new SpeechSynthesisUtterance(clean); u.lang = lang === "uk" ? "uk-UA" : "ru-RU";
      const v = synth.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith(lang === "uk" ? "uk" : "ru")); if(v) u.voice = v;
      u.rate = 1.05; u.onend = () => then && then(); u.onerror = () => then && then(); synth.speak(u); } catch { then && then(); } };
  const listenAgain = () => { if(convoRef.current) setTimeout(() => micRef.current && micRef.current(), 300); };
  useEffect(() => { call({action:"status"}).then(r => { setSt(r); if(r.ok && !r.connected) setView("settings"); }); }, []);
  useEffect(() => { try { localStorage.setItem(store, JSON.stringify(msgs.slice(-40))); } catch {} endRef.current?.scrollIntoView({behavior:"smooth", block:"end"}); }, [msgs]);

  const send = async (q, viaVoice = false) => {
    const t = String(q ?? text).trim(); if(!t || busy) return;
    setText(""); setErr("");
    const next = [...msgs, {role:"user", content:t, at:Date.now()}]; setMsgs(next); setBusy(true);
    const history = next.filter(m => (m.role === "user" || m.role === "assistant") && !m.local).slice(-14).map(m => ({role:m.role, content:m.content}));
    const r = await call({action:"chat", messages:history, lang});
    setBusy(false); if(r.usage) setSt(x => ({...x, usage:r.usage}));
    if(!r.ok){ setErr(r.error || "Ошибка"); if(viaVoice) say(r.error || "Ошибка"); return; }
    const props = (r.proposals || []).map(p => ({...p, state:"new"}));
    setMsgs(m => [...m, {role:"assistant", content:r.reply || "", proposals:props, at:Date.now()}]);
    if(viaVoice) say(`${r.reply || ""}${props.length ? (lang === "uk" ? " Скажіть «так», щоб виконати, або «ні»." : " Скажите «да», чтобы выполнить, или «нет».") : ""}`, listenAgain);
  };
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
      say((lang === "uk" ? "Готово. " : "Готово. ") + done.join(". "), listenAgain); return;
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
    const upd = (patch) => setMsgs(m => m.map((x, i) => i !== mi ? x : {...x, proposals:x.proposals.map((y, j) => j !== pi ? y : {...y, ...patch})}));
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
  if(view === "settings") return <AssistantSettings st={st} T={T} initProv={initProv} onBack={st.connected ? () => setView("chat") : null} onChanged={async (go) => { const r = await call({action:"status"}); setSt(r); if(go && r.connected) setView("chat"); }}/>;

  const chips = [T("Что у меня сегодня?"), `${T("Новый клиент")}: `, `${T("Подбор новостроек")} для `, `${T("Сводка по клиенту")} `];
  return <div style={{display:"grid", gridTemplateRows:"auto 1fr auto", minHeight:"calc(100vh - 210px)", gap:0, maxWidth:760, margin:"0 auto"}}>
    <div style={{display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", padding:"6px 2px 12px", borderBottom:`1px solid ${LINE}`}}>
      <div aria-hidden="true" style={{width:42, height:42, borderRadius:12, background:GOLD, color:INK, display:"grid", placeItems:"center", fontSize:22}}>✨</div>
      <div style={{flex:1, minWidth:0}}><b style={{fontSize:18}}>{T("Помощник")}</b>
        <div style={{fontSize:12, fontWeight:700, color:st.last_error ? "#f87171" : "#a3e635"}}>● {st.provider_label} · {st.model}{st.last_error ? ` · ${T("последняя ошибка")}: ${st.last_error}` : ""}</div>
        {st.usage && <div style={{fontSize:12, color:st.usage.questions >= st.usage.q_day ? "#f87171" : MUTED, fontWeight:700}}>{T("Сегодня")}: {st.usage.questions} / {st.usage.q_day} {T("вопросов")}</div>}</div>
      <button aria-pressed={speak} title={T("Озвучивать ответы")} aria-label={T("Озвучивать ответы")} style={{...chip, minHeight:40, ...(speak ? {borderColor:GOLD, color:GOLD} : {})}} onClick={() => setSpeak(!speak)}>{speak ? "🔊" : "🔇"}</button>
      <button aria-pressed={convo} title={T("Разговор голосом: после ответа микрофон включится сам")} style={{...chip, minHeight:40, ...(convo ? {borderColor:GOLD, background:GOLD, color:INK} : {})}} onClick={() => { const v = !convo; setConvo(v); if(v){ setSpeak(true); if(!listening) mic(); } }}>🎧 {T("Разговор")}</button>
      {msgs.length > 0 && <button style={{...chip, minHeight:40}} onClick={() => { if(window.confirm(T("Очистить чат") + "?")) setMsgs([]); }}>{T("Очистить чат")}</button>}
      <button aria-label={T("Настройки")} style={{...btn(false), width:44, padding:0}} onClick={() => setView("settings")}>⚙</button>
    </div>

    <div style={{overflowY:"auto", padding:"14px 2px", display:"flex", flexDirection:"column", gap:12}}>
      {msgs.length === 0 && <div style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:"18px 18px 18px 6px", padding:"12px 14px", fontSize:15, lineHeight:1.45}}>
        {lang === "uk" ? "Вітаю! Скажіть або напишіть, що зробити: завести клієнта, перенести дзвінок, підібрати новобудови, нагадати, що в нього було…" : "Здравствуйте! Скажите или напишите, что сделать: завести клиента, перенести звонок, подобрать новостройки, напомнить, что было у клиента…"}
        <div style={{fontSize:12, color:MUTED, marginTop:6}}>{T("Помощник ничего не удаляет и ничего не меняет без вашего «Да».")}</div></div>}
      {msgs.length === 0 && <div style={{display:"flex", flexWrap:"wrap", gap:8}}>{chips.map((c, i) => <button key={c} style={{...chip, ...(i === 0 ? {borderColor:GOLD, color:GOLD} : {})}} onClick={() => i === 0 ? send(c) : setText(c)}>{c.replace(/[: ]+$/, "")}</button>)}</div>}
      {msgs.map((m, mi) => m.role === "user"
        ? <div key={mi} style={{alignSelf:"flex-end", maxWidth:"85%", background:GOLD, color:INK, borderRadius:"18px 18px 6px 18px", padding:"10px 14px", fontSize:15, lineHeight:1.4, whiteSpace:"pre-wrap"}}>{m.content}</div>
        : <div key={mi} style={{display:"grid", gap:8, maxWidth:"92%"}}>
            {m.content && <div style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:"18px 18px 18px 6px", padding:"10px 14px", fontSize:15, lineHeight:1.45}}><Rich text={m.content}/></div>}
            {(m.proposals || []).map((p, pi) => <Proposal key={p.id || pi} p={p} T={T} onYes={() => decide(mi, pi, true)} onNo={() => decide(mi, pi, false)} onOpen={onOpenLead}/>)}
          </div>)}
      {busy && <div style={{color:MUTED, fontSize:14}}>{T("Думаю…")}</div>}
      {err && <div role="alert" style={{background:"rgba(239,68,68,.12)", color:"#fca5a5", borderRadius:12, padding:"10px 12px", fontSize:14, display:"grid", gap:8}}>{err}
        {/429|исчерпан|баланс/i.test(err) && st.provider === "openai" && <>
          <span style={{color:"#fde68a"}}>{lang === "uk" ? "OpenAI не відповідає, поки на балансі API 0 $ (підписка ChatGPT сюди не входить). Безкоштовно і без картки працює Google Gemini:" : "OpenAI не отвечает, пока на балансе API 0 $ (подписка ChatGPT сюда не входит). Бесплатно и без карты работает Google Gemini:"}</span>
          <button style={{...btn(true), justifySelf:"start"}} onClick={() => { setErr(""); setInitProv("github"); setView("settings"); }}>{lang === "uk" ? "Підключити безкоштовний ChatGPT (GitHub)" : "Подключить бесплатный ChatGPT (GitHub)"}</button></>}</div>}
      <div ref={endRef}/>
    </div>

    <div style={{display:"flex", gap:10, alignItems:"center", padding:"10px 2px 4px", borderTop:`1px solid ${LINE}`, position:"sticky", bottom:0, background:"var(--bg, #0B0B0C)"}}>
      <label style={{flex:1, minWidth:0}}><span className="srOnly" style={{position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)"}}>{T("Напишите или нажмите микрофон")}</span>
        <textarea rows={1} className="input" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); send(); } }}
          placeholder={listening ? T("Слушаю…") : T("Напишите или нажмите микрофон")} style={{width:"100%", boxSizing:"border-box", minHeight:48, maxHeight:140, resize:"none", margin:0, fontSize:16, padding:"12px 14px", borderRadius:14}}/></label>
      {text.trim() && !listening
        ? <button aria-label={T("Отправить")} disabled={busy} onClick={() => send()} style={{width:56, height:56, flex:"0 0 56px", borderRadius:999, border:0, background:GOLD, color:INK, fontSize:22, cursor:"pointer"}}>➤</button>
        : <button aria-label={T("Говорить")} onClick={mic} style={{width:60, height:60, flex:"0 0 60px", borderRadius:999, border:0, background:listening ? "#ef4444" : GOLD, color:listening ? "#fff" : INK, cursor:"pointer", boxShadow:"0 6px 22px rgba(245,197,24,.3)", display:"grid", placeItems:"center"}}>
            <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg></button>}
    </div>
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
function AssistantSettings({st, T, onBack, onChanged, initProv}){
  const [prov, setProv] = useState(initProv || (st.provider && st.provider !== "make" && st.provider !== "vercel" ? st.provider : "github")); const [key, setKey] = useState(""); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(""); const [models, setModels] = useState(null); const [hide, setHide] = useState(st.hide_phones !== false);
  const h = PROV_HELP[prov] || PROV_HELP.openai;
  const connect = async () => { setBusy(true); setMsg(T("Проверяю ключ…")); const r = await call({action:"save_key", provider:prov, key, hide_phones:hide}); setBusy(false);
    if(!r.ok){ setMsg(r.error || "Ошибка"); return; } setKey(""); setMsg(`✓ ${T("Подключено")}: ${r.model}`); setModels(r.models || null); onChanged(true); };
  const loadModels = async () => { const r = await call({action:"models"}); if(r.ok) setModels(r.models); else setMsg(r.error); };
  const setting = async (patch) => { const r = await call({action:"settings", ...patch}); setMsg(r.ok ? `✓ ${T("Сохранено")}` : r.error); onChanged(); };
  return <div style={{maxWidth:620, margin:"0 auto", display:"grid", gap:14}}>
    <div style={{display:"flex", alignItems:"center", gap:12}}>
      {onBack && <button aria-label={T("Назад")} style={{...btn(false), width:44, padding:0}} onClick={onBack}>‹</button>}
      <h2 style={{margin:0, fontSize:20, flex:1}}>{T("Мой ChatGPT")}</h2></div>
    {!st.connected && <p style={{margin:0, color:MUTED}}>{T("Подключите свой ChatGPT или другой сервис, чтобы помощник заработал")}</p>}
    {st.connected && <section style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:10}}>
      <div style={{display:"flex", gap:8, alignItems:"center", flexWrap:"wrap"}}><b style={{color:"#a3e635"}}>● {T("Подключён")}</b><span>{st.provider_label} · {st.key_hint}</span></div>
      <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Модель")}</span>
        {models ? <select className="input" style={{margin:0}} defaultValue={st.model} onChange={e => setting({model:e.target.value})}>{models.map(m => <option key={m} value={m}>{m}</option>)}</select>
          : <button style={{...btn(false), justifySelf:"start"}} onClick={loadModels}>{st.model} ▾</button>}</label>
      <label style={{display:"flex", gap:10, alignItems:"center", cursor:"pointer"}}><input type="checkbox" checked={hide} onChange={e => { setHide(e.target.checked); setting({hide_phones:e.target.checked}); }} style={{width:22, height:22}}/>
        <span><b>{T("Скрывать телефоны клиентов")}</b><br/><small style={{color:MUTED}}>{T("Номера не отправляются в ChatGPT — помощник видит метки [ТЕЛ1]")}</small></span></label>
      {st.usage && <UsageBar u={st.usage} T={T}/>}
    </section>}
    {st.is_admin && <TeamUsage T={T}/>}
    <section style={{background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:12}}>
      <b>{st.connected ? "Подключить другой ключ" : "Подключить"}</b>
      <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Сервис")}</span>
        <select className="input" style={{margin:0}} value={prov} onChange={e => { setProv(e.target.value); setMsg(""); }}>{(st.providers || []).filter(p => (p.id !== "make" && p.id !== "vercel") || st.provider === p.id).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      <div style={{fontSize:14, lineHeight:1.5}}><b>{T("Как получить ключ")}:</b>
        <ol style={{margin:"6px 0", paddingLeft:20}}>{h.steps.map(s => <li key={s}>{s}</li>)}</ol>
        {(prov !== "make" && prov !== "vercel") && <a href={h.url} target="_blank" rel="noreferrer" style={{color:GOLD, fontWeight:800}}>{h.url.replace(/^https:\/\//, "")} ↗</a>}
        <p style={{margin:"8px 0 0", color:MUTED, fontSize:13}}>{h.free}</p></div>
      {(prov !== "make" && prov !== "vercel") && <label style={{display:"grid", gap:6}}><span style={{fontSize:13, color:MUTED, fontWeight:700}}>{T("Ключ API")}</span>
        <input className="input" style={{margin:0, fontSize:16}} type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder="sk-… / AIza… / gsk_…"/></label>}
      {!st.connected && <label style={{display:"flex", gap:10, alignItems:"center"}}><input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} style={{width:22, height:22}}/><span>{T("Скрывать телефоны клиентов")}</span></label>}
      <button style={btn(true)} disabled={busy || ((prov !== "make" && prov !== "vercel") && key.trim().length < 20)} onClick={connect}>{busy ? "…" : (prov === "make" || prov === "vercel") ? "Подключить" : T("Проверить и подключить")}</button>
      {msg && <div role="status" style={{fontSize:14, color:msg.startsWith("✓") ? "#a3e635" : msg === T("Проверяю ключ…") ? MUTED : "#fca5a5"}}>{msg}</div>}
      <small style={{color:MUTED}}>{T("Ключ видите только вы: в CRM он хранится зашифрованным. Руководитель видит только журнал действий.")} {T("Помощник ничего не удаляет и ничего не меняет без вашего «Да».")}</small>
    </section>
    {st.connected && <button style={{...btn(false), borderColor:"#7f1d1d", color:"#fca5a5"}} onClick={async () => { if(!window.confirm(T("Отключить мой ChatGPT") + "?")) return; await call({action:"disconnect"}); onChanged(); }}>{T("Отключить мой ChatGPT")}</button>}
  </div>;
}

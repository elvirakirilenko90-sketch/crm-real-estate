// «Рилсы из эфира» — отдельное приложение (23.12.2026). Длинное видео прямого эфира → короткие вертикальные ролики 9:16 по смыслу,
// с крупным заголовком и субтитрами (слово, которое звучит, подсвечивается; ключевые слова — цветом).
// Всё тяжёлое — в браузере сотрудника: видео никуда не загружается.
//  1) звук достаётся из файла любого размера (ffmpeg.wasm, файл читается кусками, не целиком в память) и режется по 5 минут;
//  2) каждый кусок → Whisper прямо в браузере (public/stt-worker.js, без лимитов) или /api/stt (Groq / OpenAI) — фразы и слова с таймингом;
//  3) расшифровка окнами по ~6 минут, по ходу распознавания, → ИИ выбирает законченные по смыслу моменты (границы — только по фразам);
//  4) каждый ролик рисуется на canvas 1080×1920 и записывается в MP4 (MediaRecorder) в реальном времени.
// Проект (расшифровка и план) и ключи хранятся только в этом браузере; сервер ключи не сохраняет, а лишь передаёт запрос в сервис ИИ.
import React, { useEffect, useRef, useState } from "react";

const GOLD = "#F5C518", INK = "#111", LINE = "#27272a", CARD = "#17171a", MUTED = "#a1a1aa", GREEN = "#4ADE80";
const btn = (on) => ({minHeight:44, padding:"0 16px", borderRadius:12, border:on ? 0 : "1.5px solid #3f3f46", background:on ? GOLD : "transparent", color:on ? INK : "inherit", fontWeight:800, cursor:"pointer", font:"inherit"});
const mini = {minHeight:34, padding:"0 10px", borderRadius:10, border:"1px solid #3f3f46", background:"transparent", color:"inherit", fontWeight:700, fontSize:13, cursor:"pointer"};
const box = {background:CARD, border:`1px solid ${LINE}`, borderRadius:16, padding:14, display:"grid", gap:10};
const fmt = (s) => { s = Math.max(0, s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.floor(s % 60); return `${h ? h + ":" : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(x).padStart(2, "0")}`; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function post(path, body){
  try { const r = await fetch(path, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body)});
    const t = await r.text(); try { return JSON.parse(t); } catch { return {ok:false, error:r.status === 413 ? "Слишком большой кусок звука" : `Сервер: ${r.status} ${t.slice(0, 120)}`}; }
  } catch(e) { return {ok:false, error:"Нет связи с сервером", net:true, retry_after:15}; }
}
// ---------- ключи (только в этом браузере) ----------
const LLMS = {
  groq: {label:"Groq — тот же ключ, бесплатно", model:"openai/gpt-oss-120b", alt:"llama-3.3-70b-versatile", url:"https://console.groq.com/keys"},
  gemini: {label:"Google Gemini — бесплатно, очень точно", model:"gemini-2.5-flash", url:"https://aistudio.google.com/apikey"},
  openai: {label:"OpenAI (ChatGPT) — по балансу API", model:"gpt-4.1-mini", url:"https://platform.openai.com/api-keys"},
  anthropic: {label:"Claude — по балансу API", model:"claude-sonnet-4-5", url:"https://console.anthropic.com/settings/keys"},
  deepseek: {label:"DeepSeek — по балансу API", model:"deepseek-chat", url:"https://platform.deepseek.com/api_keys"},
  openrouter: {label:"OpenRouter — любая модель", model:"openai/gpt-oss-120b:free", url:"https://openrouter.ai/keys"},
  xai: {label:"Grok (xAI) — по балансу API", model:"grok-4-fast", url:"https://console.x.ai"},
  mistral: {label:"Mistral", model:"mistral-medium-latest", url:"https://console.mistral.ai/api-keys"},
};
// Телефон и планшет не вмещают модель (~760 МБ): браузер закрывает вкладку. Там речь распознаёт сервер (Groq / OpenAI).
const PHONE = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const CFG0 = {stt:PHONE ? "groq" : "local", sttKey:"", llm:"groq", llmKey:"", llmModel:"", v:2};
// v:2 — распознавание на устройстве стало основным; у кого был выбран Groq, переключаем один раз (ключ остаётся для выбора моментов)
const loadCfg = () => { try { const c = JSON.parse(localStorage.getItem("reels_keys") || "{}"); return {...CFG0, ...c, stt:PHONE ? (c.stt === "openai" ? "openai" : "groq") : c.v === 2 || c.stt === "openai" ? c.stt || "local" : "local", v:2}; } catch { return {...CFG0}; } };
const needKey = (c) => c.stt === "local" && c.llm !== "groq" ? !c.llmKey : !c.sttKey; // какого ключа не хватает для запуска
// Распознавание на устройстве: воркер живёт между запусками, чтобы не загружать модель заново
let sttW = null, sttN = 0;
async function localStt(mp3, lang, onMsg){
  const ac = new OfflineAudioContext(1, 16000, 16000); let audio;
  try { audio = new Float32Array((await ac.decodeAudioData(mp3)).getChannelData(0)); } catch { return {ok:true, segments:[], words:[]}; }
  if(!sttW) sttW = new Worker("/stt-worker.js", {type:"module"});
  const id = ++sttN;
  return new Promise(done => {
    const stop = () => { sttW.terminate(); sttW = null; };
    sttW.onerror = (e) => { stop(); done({ok:false, error:"Распознавание на устройстве остановилось: " + (e.message || "ошибка")}); };
    sttW.onmessage = ({data:d}) => { if(d.id !== id) return; if(d.t !== "done") return onMsg(d); if(!d.ok) stop(); done(d); };
    sttW.postMessage({id, audio, lang, fallback:document.documentElement.lang}, [audio.buffer]);
  });
}
const PLAN_SYSTEM = (lang) => `Ты — опытный монтажёр коротких вертикальных видео (Reels, TikTok, Shorts) для агентства недвижимости (Одесса).
Тебе дают расшифровку части прямого эфира: строки «id|начало-конец в секундах|текст».
Задача — найти ЗАКОНЧЕННЫЕ ПО СМЫСЛУ моменты, из которых получатся сильные рилсы. Правила:
1. Рилс — это непрерывный кусок строк от id «from» до id «to» включительно. Он должен быть понятен БЕЗ остального эфира: мысль начинается в первой строке и завершается в последней.
2. Не начинай с середины мысли, с «и», «а ещё», «вот», «как я говорил», ответа на вопрос, которого нет в куске. Не обрывай на полуслове, перечислении или до вывода.
3. Длительность — от 20 до 75 секунд (в крайнем случае 15–90). Лучше короче и сильнее.
4. Бери только ценное: полезный совет, ответ на частый вопрос, цифры и факты, сильная эмоция, история, юмор, разбор ошибки, неожиданный вывод. Приветствия, технические паузы, «пишите в комментарии», чтение имён зрителей — НЕ брать.
5. Рилсы не пересекаются. Если в куске нет достойных моментов — верни пустой список, не выдумывай.
6. Для каждого рилса придумай:
   - "hook": крупный заголовок на экран, до 7 слов, цепляющий, по смыслу ролика (вопрос, обещание, цифра);
   - "title": короткое название ролика для списка (до 8 слов);
   - "caption": текст поста под рилсом: 1–3 предложения + 3–6 хэштегов по теме;
   - "keywords": 2–6 ключевых слов или чисел ИЗ РЕЧИ этого куска, которые надо выделить цветом в субтитрах;
   - "emoji": один подходящий эмодзи;
   - "score": оценка 1–10, насколько это сильный рилс;
   - "why": почему этот момент цепляет (одно предложение).
Пиши заголовок, название и текст поста на языке эфира${lang === "uk" ? " (если язык смешанный — по-украински)" : ""}.
Ответ — строго один JSON-объект: {"clips":[{"from":id,"to":id,"hook":"…","title":"…","caption":"…","keywords":["…"],"emoji":"…","score":8,"why":"…"}]}`;
const langOf = (x) => ({ru:"ru", russian:"ru", uk:"uk", ukrainian:"uk", en:"en", english:"en"})[String(x || "").toLowerCase()];
const parseJson = (t) => { const a = String(t).indexOf("{"), b = String(t).lastIndexOf("}"); if(a < 0 || b <= a) return null; try { return JSON.parse(String(t).slice(a, b + 1)); } catch { return null; } };

// ---------- ffmpeg.wasm в своём воркере (ядро с CDN, файл подключается через WORKERFS — без копии в память) ----------
const FF_CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js";
const FF_WASM = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm";
const FF_WORKER = `
let ff = null;
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === "load") { importScripts(m.core); ff = await self.createFFmpegCore({ mainScriptUrlOrBlob: m.core + "#" + btoa(JSON.stringify({wasmURL: m.wasm})), locateFile: (p) => p.endsWith(".wasm") ? m.wasm : p });
      ff.setLogger((l) => { const x = /time=(\\d+):(\\d+):(\\d+\\.?\\d*)/.exec(l.message || ""); if (x) postMessage({t:"progress", sec: +x[1]*3600 + +x[2]*60 + +x[3]}); }); postMessage({id:m.id, ok:true}); }
    else if (m.t === "mount") { try { ff.FS.mkdir("/in"); } catch (_) {} try { ff.FS.unmount("/in"); } catch (_) {} ff.FS.mount(ff.FS.filesystems.WORKERFS, { files: [m.file] }, "/in"); postMessage({id:m.id, ok:true}); }
    else if (m.t === "exec") { ff.exec(...m.args); const ret = ff.ret; ff.reset(); postMessage({id:m.id, ok:true, ret}); }
    else if (m.t === "ls") { postMessage({id:m.id, ok:true, ls: ff.FS.readdir(m.dir)}); }
    else if (m.t === "read") { const d = ff.FS.readFile(m.path); try { ff.FS.unlink(m.path); } catch (_) {} postMessage({id:m.id, ok:true, data: d}, [d.buffer]); }
  } catch (err) { postMessage({id:m.id, ok:false, err: String(err && err.message || err)}); }
};`;
function makeFF(onProgress){
  const w = new Worker(URL.createObjectURL(new Blob([FF_WORKER], {type:"text/javascript"})));
  let n = 0; const wait = new Map();
  w.onmessage = (e) => { const d = e.data; if(d.t === "progress"){ onProgress && onProgress(d.sec); return; } const f = wait.get(d.id); if(f){ wait.delete(d.id); f(d); } };
  const call = (m) => new Promise(r => { const id = ++n; wait.set(id, r); w.postMessage({...m, id}); });
  return {call, kill:() => w.terminate()};
}

// ---------- Whisper: убрать «галлюцинации» на тишине ----------
const JUNK = /(субтитр|dimatorzok|продолжение следует|редактор субтитров|спасибо за просмотр|подпишитесь на канал|amara\.org|корректор)/i;

// ---------- шрифт для роликов ----------
let fontReady = null;
function loadFont(){
  if(fontReady) return fontReady;
  if(!document.getElementById("reels-font")){ const l = document.createElement("link"); l.id = "reels-font"; l.rel = "stylesheet"; l.href = "https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800;900&display=swap"; document.head.appendChild(l); }
  fontReady = Promise.all(["900 64px Montserrat", "800 64px Montserrat"].map(f => document.fonts.load(f, "АБВабвЇїЄєІі123"))).catch(() => null);
  return fontReady;
}

// ---------- субтитры: группы по 2–4 слова, разрыв на паузе и в конце фразы ----------
function groupWords(words){
  const out = []; let cur = [];
  const flush = () => { if(cur.length) out.push({s:cur[0].s, e:cur[cur.length - 1].e, words:cur}); cur = []; };
  for(let i = 0; i < words.length; i++){
    const w = words[i]; const prev = cur[cur.length - 1];
    if(prev && (w.s - prev.e > 0.6)) flush();
    cur.push(w);
    const len = cur.map(x => x.w).join(" ").length;
    if(/[.!?…]$/.test(w.w) || cur.length >= 4 || len >= 22 || (/[,;:]$/.test(w.w) && cur.length >= 2)) flush();
  }
  flush();
  for(let i = 0; i < out.length - 1; i++) if(out[i + 1].s - out[i].e < 0.35) out[i].e = out[i + 1].s;
  return out;
}
const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// ---------- отрисовка кадра 9:16 ----------
function wrap(g, text, maxW){
  const words = String(text || "").split(/\s+/).filter(Boolean); const lines = []; let line = "";
  for(const w of words){ const t = line ? line + " " + w : w; if(g.measureText(t).width > maxW && line){ lines.push(line); line = w; } else line = t; }
  if(line) lines.push(line); return lines;
}
function drawFrame(g, W, H, video, small, clip, t, st){
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9; const ar = vw / vh;
  const vertical = ar < 0.75;
  if(vertical || st.mode === "crop"){
    // заполнить кадр (обрезка по ширине со сдвигом)
    const sc = Math.max(W / vw, H / vh); const dw = vw * sc, dh = vh * sc;
    const dx = (W - dw) / 2 + (vertical ? 0 : (st.shift || 0) * (dw - W) / 2), dy = (H - dh) / 2;
    g.drawImage(video, dx, dy, dw, dh);
  } else {
    // размытый фон + видео целиком по ширине
    const sg = small.getContext("2d"); const sw = small.width, sh = small.height; const sc = Math.max(sw / vw, sh / vh);
    sg.drawImage(video, (sw - vw * sc) / 2, (sh - vh * sc) / 2, vw * sc, vh * sc);
    g.imageSmoothingEnabled = true; g.drawImage(small, 0, 0, W, H);
    g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(0, 0, W, H);
    const dh = W / ar; g.drawImage(video, 0, (H - dh) / 2 - H * 0.02, W, dh);
  }
  const k = W / 1080;
  drawText(g, W, H, clip, t, st);
}
const FONT = 'Montserrat, Arial, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const STYLE0 = {mode:"blur", shift:0, hookAll:true, upper:false, subY:0.72, brand:"Прайд", sub:"classic", anim:"pop", accent:GOLD, size:1, hook:"accent", hookIn:"fly"};
const easeOut = (p) => 1 - Math.pow(1 - p, 3), easeBack = (p) => 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2); // плавно; с лёгким «перелётом»
const inkOn = (c) => c === "#FF4D8D" ? "#fff" : INK;
// Весь текст поверх видео: заголовок, субтитры, подпись. Этой же функцией рисуется живой пример в «Оформлении».
function drawText(g, W, H, clip, t, st){
  const k = W / 1080, A = st.accent || GOLD, at = t - clip.t0;
  if(clip.hook && (st.hookAll || at < 5)){
    g.font = `900 ${Math.round(62 * k)}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
    const lines = wrap(g, `${clip.hook}${clip.emoji ? " " + clip.emoji : ""}`, W * 0.84).slice(0, 3); const lh = 78 * k, y0 = H * 0.115;
    const bw = Math.min(W * 0.92, Math.max(...lines.map(l => g.measureText(l).width)) + 60 * k), bh = lines.length * lh + 34 * k;
    const p = Math.min(1, Math.max(0, at) / 0.45), cy = y0 - 17 * k + bh / 2;
    g.save();
    if(st.hookIn === "fly") g.translate(0, (easeBack(p) - 1) * (cy + bh)); // вылетает сверху
    if(st.hookIn === "pop"){ const z = Math.max(0.01, easeBack(p)); g.translate(W / 2, cy); g.scale(z, z); g.translate(-W / 2, -cy); }
    const bg = {accent:A, dark:"rgba(0,0,0,.82)", white:"#fff"}[st.hook];
    if(bg){ g.fillStyle = bg; roundRect(g, (W - bw) / 2, y0 - 17 * k, bw, bh, 26 * k); g.fill(); }
    g.lineJoin = "round"; g.lineWidth = 14 * k; g.strokeStyle = "rgba(0,0,0,.92)";
    lines.forEach((l, n) => { const y = y0 + lh * n + lh / 2; if(!bg) g.strokeText(l, W / 2, y); g.fillStyle = st.hook === "accent" ? inkOn(A) : st.hook === "white" ? INK : st.hook === "dark" ? A : "#fff"; g.fillText(l, W / 2, y); });
    g.restore();
  }
  const grp = clip.groups.find(x => t >= x.s - 0.05 && t <= x.e + 0.1);
  if(grp) drawSubs(g, W, H, clip, grp, t, st, k, A);
  if(st.brand){ g.font = `800 ${Math.round(30 * k)}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "rgba(255,255,255,.75)"; g.fillText(st.brand, W / 2, H * 0.955); }
}
function drawSubs(g, W, H, clip, grp, t, st, k, A){
  const one = st.sub === "word"; let list = grp.words;
  if(one){ let n = 0; list.forEach((w, i) => { if(t >= w.s - 0.03) n = i; }); list = [list[n]]; } // крупно, по одному слову
  let fs = Math.round(70 * k * (st.size || 1) * (one ? 1.6 : 1)); const font = () => { g.font = `900 ${fs}px ${FONT}`; }; font(); g.textAlign = "left"; g.textBaseline = "middle";
  const items = list.map(w => ({w, txt:st.upper ? w.w.toUpperCase() : w.w})); const maxW = W * 0.86;
  const widest = Math.max(...items.map(it => g.measureText(it.txt).width)); if(widest > maxW){ fs = Math.floor(fs * maxW / widest); font(); }
  const space = g.measureText(" ").width * (st.sub === "box" ? 1.35 : 1); const lines = [[]]; let lw = 0;
  for(const it of items){ it.wd = g.measureText(it.txt).width; if(lw + it.wd > maxW && lines[lines.length - 1].length){ lines.push([]); lw = 0; } lines[lines.length - 1].push(it); lw += it.wd + space; }
  const lh = fs * (st.sub === "box" ? 1.36 : 1.22), y0 = H * (st.subY || 0.72) - (lines.length - 1) * lh / 2, cy = H * (st.subY || 0.72);
  const width = (ln) => ln.reduce((a, it) => a + it.wd, 0) + space * (ln.length - 1);
  const p = Math.min(1, Math.max(0, t - (one ? items[0].w.s - 0.03 : grp.s - 0.05)) / 0.2);
  g.save(); g.lineJoin = "round";
  if(st.anim === "pop"){ const z = 0.55 + 0.45 * easeBack(p); g.globalAlpha = Math.min(1, p * 2.5); g.translate(W / 2, cy); g.scale(z, z); g.translate(-W / 2, -cy); }
  if(st.anim === "up"){ g.globalAlpha = Math.min(1, p * 2); g.translate(0, (1 - easeOut(p)) * 110 * k); }
  if(st.sub === "plate"){ const mw = Math.max(...lines.map(width)); g.fillStyle = "rgba(0,0,0,.72)"; roundRect(g, (W - mw) / 2 - 34 * k, y0 - lh / 2 - 18 * k, mw + 68 * k, lines.length * lh + 36 * k, 28 * k); g.fill(); }
  const KEY = A === GREEN ? GOLD : GREEN;
  lines.forEach((ln, li) => {
    let x = (W - width(ln)) / 2; const y = y0 + li * lh;
    for(const it of ln){
      const active = t >= it.w.s - 0.03 && t <= it.w.e + 0.05, said = t >= it.w.s - 0.03, key = clip.keyset.has(norm(it.w.w));
      if(st.anim === "words" && !said){ x += it.wd + space; continue; }
      g.save();
      if(st.anim === "words"){ const z = 0.4 + 0.6 * easeBack(Math.min(1, (t - it.w.s + 0.03) / 0.18)), mx = x + it.wd / 2; g.translate(mx, y); g.scale(z, z); g.translate(-mx, -y); } // слово вылетает, когда звучит
      const box = st.sub === "box" && active;
      if(box){ g.fillStyle = A; roundRect(g, x - 16 * k, y - fs * 0.62, it.wd + 32 * k, fs * 1.2, 18 * k); g.fill(); }
      else if(st.sub === "clean"){ g.fillStyle = "rgba(0,0,0,.6)"; g.fillText(it.txt, x + 3 * k, y + 5 * k); }
      else if(st.sub !== "plate"){ g.lineWidth = (one ? 20 : 14) * k; g.strokeStyle = "rgba(0,0,0,.92)"; g.strokeText(it.txt, x, y); }
      g.fillStyle = box ? inkOn(A) : st.sub === "karaoke" ? (said ? A : "#fff") : one ? (key ? KEY : A) : active ? A : key ? KEY : "#fff";
      g.fillText(it.txt, x, y); g.restore();
      x += it.wd + space;
    }
  });
  g.restore();
}
// Живой пример оформления: та же отрисовка на условном фоне, по кругу
function StylePreview({st, uk}){
  const ref = useRef(null); const cur = useRef(st); cur.current = st;
  useEffect(() => { loadFont(); let raf = 0; const g = ref.current.getContext("2d"), W = 270, H = 480, start = performance.now();
    const words = (uk ? "Перший внесок лише десять відсотків. Решту платите частинами." : "Первый взнос всего десять процентов. Остальное платите частями.").split(" ").map((w, i) => ({s:0.5 + i * 0.42, e:0.5 + i * 0.42 + 0.38, w}));
    const clip = {t0:0, hook:uk ? "Як купити без переплат?" : "Как купить без переплат?", emoji:"🏠", groups:groupWords(words), keyset:new Set(["десять"])};
    const tick = () => { const t = ((performance.now() - start) / 1000) % 5; const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#5b7a8c"); bg.addColorStop(.55, "#8a7f72"); bg.addColorStop(1, "#3b4148"); g.fillStyle = bg; g.fillRect(0, 0, W, H); drawText(g, W, H, clip, t, cur.current); raf = requestAnimationFrame(tick); };
    tick(); return () => cancelAnimationFrame(raf); }, [uk]);
  return <canvas ref={ref} width={270} height={480} role="img" aria-label={uk ? "Приклад оформлення" : "Пример оформления"} style={{width:"clamp(112px,31vw,190px)", flex:"none", borderRadius:14, display:"block", position:"sticky", top:8}}/>;
}
const Chips = ({label, value, options, onChange}) => <div role="group" aria-label={label} style={{display:"grid", gap:5}}><span style={{fontSize:13, color:MUTED}}>{label}</span>
  <div style={{display:"flex", gap:6, flexWrap:"wrap"}}>{options.map(([v, t]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} style={{...mini, minHeight:40, ...(value === v ? {background:GOLD, color:INK, borderColor:GOLD} : {})}}>{t}</button>)}</div></div>;
function roundRect(g, x, y, w, h, r){ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// ---------- проигрывание / запись ролика ----------
const pickMime = () => ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.4d0028,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find(t => window.MediaRecorder?.isTypeSupported?.(t)) || "";
async function playClip({url, clip, st, canvas, record, ac, onTime, stopRef}){
  await loadFont();
  const W = canvas.width, H = canvas.height; const g = canvas.getContext("2d");
  const small = document.createElement("canvas"); small.width = 54; small.height = 96;
  const v = document.createElement("video"); v.src = url; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
  await new Promise((ok, bad) => { v.onloadedmetadata = ok; v.onerror = () => bad(new Error("Видео не открывается в этом браузере")); });
  const src = ac.createMediaElementSource(v); const gain = ac.createGain(); src.connect(gain);
  const dest = ac.createMediaStreamDestination(); gain.connect(record ? dest : ac.destination);
  v.currentTime = Math.max(0, clip.t0); await new Promise(r => { v.onseeked = r; });
  drawFrame(g, W, H, v, small, clip, clip.t0, st);
  let rec = null; const chunks = []; const mime = pickMime();
  if(record){
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    rec = new MediaRecorder(stream, {mimeType:mime, videoBitsPerSecond: W >= 1080 ? 9_000_000 : 5_000_000, audioBitsPerSecond:160_000});
    rec.ondataavailable = (e) => { if(e.data?.size) chunks.push(e.data); };
    rec.start(1000);
  }
  // мягкое начало и конец звука
  const now = ac.currentTime; gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(1, now + 0.15);
  await ac.resume(); await v.play();
  await new Promise((done) => {
    let fading = false;
    const tick = () => {
      const t = v.currentTime; drawFrame(g, W, H, v, small, clip, t, st); onTime && onTime(t - clip.t0);
      if(!fading && t >= clip.t1 - 0.2){ fading = true; gain.gain.linearRampToValueAtTime(0, ac.currentTime + 0.2); }
      if(t >= clip.t1 || v.ended || stopRef?.current){ v.pause(); done(); return; }
      if(v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
    };
    if(v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
  });
  try { src.disconnect(); gain.disconnect(); } catch {}
  if(!rec){ v.removeAttribute("src"); v.load(); return null; }
  await new Promise(r => { rec.onstop = r; rec.stop(); });
  v.removeAttribute("src"); v.load();
  return new Blob(chunks, {type:mime.split(";")[0]});
}

// ---------- клип из плана: время, слова, группы ----------
function buildClip(c, proj){
  const segs = proj.segments; const a = segs[c.from], b = segs[c.to]; if(!a || !b) return null;
  const prevEnd = c.from > 0 ? segs[c.from - 1].end : 0; const nextStart = segs[c.to + 1]?.start ?? b.end + 1;
  const t0 = Math.max(prevEnd, a.start - 0.15), t1 = Math.min(nextStart, b.end + 0.45);
  let words = c.words || proj.words.filter(w => w.s >= t0 - 0.05 && w.e <= t1 + 0.3).map(w => ({...w}));
  if(!words.length){ // нет слов от сервиса — распределяем текст фраз по их времени
    for(let i = c.from; i <= c.to; i++){ const s = segs[i]; const ws = s.text.split(/\s+/).filter(Boolean); const tot = ws.reduce((x, w) => x + w.length + 1, 0); let cur = s.start;
      for(const w of ws){ const d = (s.end - s.start) * (w.length + 1) / tot; words.push({s:cur, e:cur + d, w}); cur += d; } }
  }
  const keyset = new Set((c.keywords || []).flatMap(k => String(k).split(/\s+/)).map(norm).filter(x => x.length > 1));
  return {...c, t0, t1, dur:t1 - t0, words, groups:groupWords(words), keyset, text:segs.slice(c.from, c.to + 1).map(s => s.text).join(" ")};
}
// правка текста субтитров: новые слова ложатся на прежние тайминги
function retime(words, text){
  const nw = String(text || "").split(/\s+/).filter(Boolean); if(!nw.length || !words.length) return words;
  if(nw.length === words.length) return words.map((w, i) => ({...w, w:nw[i]}));
  const s0 = words[0].s, e0 = words[words.length - 1].e; const tot = nw.reduce((x, w) => x + w.length + 1, 0); let cur = s0;
  return nw.map(w => { const d = (e0 - s0) * (w.length + 1) / tot; const o = {s:cur, e:cur + d, w}; cur += d; return o; });
}
const slug = (t) => String(t || "reel").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "reel";

export default function App(){
  const [lang, setLang] = useState(() => { try { return localStorage.getItem("reels_lang") || "ru"; } catch { return "ru"; } });
  useEffect(() => { try { localStorage.setItem("reels_lang", lang); } catch {} document.documentElement.lang = lang === "uk" ? "uk" : "ru"; }, [lang]);
  const uk = lang === "uk"; const L = (ru, ua) => uk ? ua : ru;
  const [cfg, setCfg] = useState(loadCfg); const [showKeys, setShowKeys] = useState(() => needKey(loadCfg())); const [keyMsg, setKeyMsg] = useState("");
  useEffect(() => { try { localStorage.setItem("reels_keys", JSON.stringify(cfg)); } catch {} }, [cfg]);
  const st = {stt:needKey(cfg) ? null : cfg.stt};
  const [file, setFile] = useState(null); const [url, setUrl] = useState(""); const [meta, setMeta] = useState(null);
  const [speech, setSpeech] = useState(""); const [topic, setTopic] = useState("");
  const [proj, setProj] = useState(null); const live = useRef(null); live.current = proj; const commit = (p) => { live.current = p; setProj(p); }; const [stage, setStage] = useState(""); const [heard, setHeard] = useState(""); const [pct, setPct] = useState(0); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [style, setStyle] = useState(() => { try { return {...STYLE0, ...JSON.parse(localStorage.getItem("reels_style") || "{}")}; } catch { return {...STYLE0}; } }); const setS = (patch) => setStyle(s => ({...s, ...patch}));
  const [view, setView] = useState(null); // ролик в предпросмотре
  const [renders, setRenders] = useState({}); // id → {state, url, pct}
  const acRef = useRef(null); const stopRef = useRef(false); const prevCanvas = useRef(null); const fileRef = useRef(null);
  const pkey = file ? `reels_proj_${file.name}_${file.size}` : "";
  useEffect(() => { loadFont(); }, []);
  useEffect(() => { try { localStorage.setItem("reels_style", JSON.stringify(style)); } catch {} }, [style]);
  useEffect(() => { if(!proj || !pkey) return; try { localStorage.setItem(pkey, JSON.stringify(proj)); } catch { /* слишком большой — остаётся только в памяти */ } }, [proj]);
  // для проверки: window.__reelsDebug (только с ?reels_debug=1)
  useEffect(() => { if(/reels_debug=1/.test(location.search)) window.__reelsDebug = {pick:(f) => pick(f), setProj, getProj:() => proj, renders:() => renders}; });

  const pick = (f) => {
    if(!f) return; if(url) URL.revokeObjectURL(url);
    const u = URL.createObjectURL(f); setFile(f); setUrl(u); setErr(""); setRenders({});
    let saved = null; try { saved = JSON.parse(localStorage.getItem(`reels_proj_${f.name}_${f.size}`) || "null"); } catch {}
    setProj(saved);
    const v = document.createElement("video"); v.preload = "metadata"; v.src = u; v.onloadedmetadata = () => setMeta({dur:v.duration, w:v.videoWidth, h:v.videoHeight}); v.onerror = () => setErr(L("Браузер не может открыть это видео. Подходят MP4 (H.264) и MOV с телефона.", "Браузер не може відкрити це відео. Підходять MP4 (H.264) і MOV з телефону."));
  };

  // ИИ для нарезки: выбранный сервис; если у него не вышло — Groq тем же ключом, что распознаёт речь
  const askPlan = async (lines, a, b, want) => {
    const user = `Кусок эфира ${Math.round(a)}–${Math.round(b)} с.${topic ? ` Тема эфира: ${topic.slice(0, 200)}.` : ""} Найди до ${Math.min(Math.max(want, 1), 8)} лучших рилсов.\n\n${lines}`;
    const sys = PLAN_SYSTEM(speech || live.current?.lang || lang);
    const tries = [];
    const own = cfg.llm !== "groq" && cfg.llmKey ? [{provider:cfg.llm, key:cfg.llmKey, model:cfg.llmModel || LLMS[cfg.llm].model}] : [];
    tries.push(...own);
    if(cfg.stt !== "openai" && cfg.sttKey) tries.push({provider:"groq", key:cfg.sttKey, model:cfg.llm === "groq" && cfg.llmModel ? cfg.llmModel : LLMS.groq.model}, {provider:"groq", key:cfg.sttKey, model:LLMS.groq.alt});
    if(cfg.stt === "openai" && cfg.sttKey) tries.push({provider:"openai", key:cfg.sttKey, model:LLMS.openai.model});
    if(!tries.length) return {ok:false, error:L("Нужен ключ ИИ для нарезки", "Потрібен ключ ШІ для нарізки")};
    let last = null, retry = 0;
    for(const x of tries){
      const r = await post("/api/llm", {...x, system:sys, user});
      if(r.ok){ const j = parseJson(r.text); if(j && Array.isArray(j.clips)) return {ok:true, clips:j.clips, model:`${x.provider}/${x.model}`}; last = {error:L("ИИ ответил не в том формате", "ШІ відповів не в тому форматі")}; continue; }
      last = r; if(r.retry_after) retry = Math.max(retry, r.retry_after);
    }
    return {ok:false, retry_after:retry, error:last?.error || "Ошибка ИИ"};
  };

  // ----- 1. звук → расшифровка -----
  const waitFor = async (r) => { for(let w = Math.ceil(r.retry_after) + 2; w > 0; w--){ setStage(`${r.error}. ${L("Продолжу через", "Продовжу через")} ${fmt(w)}`); await sleep(1000); } };
  const transcribe = async (base) => {
    const segT = cfg.stt === "local" ? 120 : 300;
    if(base && base.chunks && base.done < base.chunks.length && (base.segT || 300) !== segT) base = null; // начато с другой длиной кусков — считаем заново
    let p = base || {segT, name:file.name, size:file.size, chunks:null, done:0, segments:[], words:[], clips:null, planned:0};
    if(p.chunks && p.done >= p.chunks.length) return p;
    setStage(L("Готовлю звук из видео…", "Готую звук із відео…")); setPct(0);
    const dur = meta?.dur || 1; let t0 = Date.now(), a0 = 0;
    const ff = makeFF((sec) => setPct(Math.min(99, Math.round(sec / dur * 100))));
    try {
      let r = await ff.call({t:"load", core:FF_CORE, wasm:FF_WASM}); if(!r.ok) throw new Error(L("Не загрузился модуль обработки видео: ", "Не завантажився модуль обробки відео: ") + r.err);
      const ext = (file.name.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || "mp4";
      r = await ff.call({t:"mount", file:new File([file], `input.${ext.toLowerCase()}`)}); if(!r.ok) throw new Error(r.err);
      r = await ff.call({t:"exec", args:["-hide_banner", "-nostdin", "-i", `/in/input.${ext.toLowerCase()}`, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "32k", "-f", "segment", "-segment_time", String(segT), "-reset_timestamps", "1", "-segment_list", "/list.csv", "-segment_list_type", "csv", "/a_%03d.mp3"]});
      if(!r.ok) throw new Error(r.err);
      const csv = await ff.call({t:"read", path:"/list.csv"}); if(!csv.ok) throw new Error(L("В видео нет звука или формат не поддерживается", "У відео немає звуку або формат не підтримується"));
      const list = new TextDecoder().decode(csv.data).trim().split("\n").map(l => { const [f, s, e] = l.split(","); return {f, s:+s, e:+e}; }).filter(x => x.f);
      const total = list[list.length - 1]?.e || dur; t0 = Date.now(); a0 = p.done / list.length;
      if(!p.chunks) p = {...p, chunks:list.map(x => ({s:x.s, e:x.e}))};
      for(let i = p.done; i < list.length; i++){
        if(cfg.stt !== "local") setStage(L(`Распознаю речь: кусок ${i + 1} из ${list.length}`, `Розпізнаю мову: шматок ${i + 1} з ${list.length}`)); setPct(Math.round(i / list.length * 100));
        const rd = await ff.call({t:"read", path:"/" + list[i].f}); if(!rd.ok) throw new Error(rd.err);
        const b64 = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1] || ""); fr.readAsDataURL(new Blob([rd.data], {type:"audio/mpeg"})); });
        let res = null;
        for(let a = 0; a < 6; a++){
          res = cfg.stt === "local" ? await localStt(rd.data.buffer.slice(0), speech || p.lang || "", (m) => {
            if(m.t === "load"){ const mb = `${(m.loaded / 1048576).toFixed(0)} / ${(m.total / 1048576).toFixed(0)} МБ`;
              setStage(m.cached ? L(`Открываю сохранённую модель (не скачивается заново): ${mb}`, `Відкриваю збережену модель (не завантажується заново): ${mb}`) : L(`Скачиваю модель, один раз: ${mb}`, `Завантажую модель, один раз: ${mb}`)); setPct(Math.round(m.loaded / m.total * 100)); return; }
            if(m.t === "ready"){ t0 = Date.now(); a0 = i / list.length; setStage(L("Модель готова. Распознаю первые полминуты…", "Модель готова. Розпізнаю перші пів хвилини…")); setPct(Math.round(a0 * 100)); return; }
            const at = (i + m.part) / list.length; const left = at > a0 ? (Date.now() - t0) * (1 - at) / (at - a0) / 60000 : 0;
            setStage(L(`Распознаю речь: ${fmt(at * total)} из ${fmt(total)}`, `Розпізнаю мову: ${fmt(at * total)} з ${fmt(total)}`) + (left ? L(` · осталось около ${Math.ceil(left)} мин`, ` · лишилось близько ${Math.ceil(left)} хв`) : "")); setPct(Math.round(at * 100)); if(m.text) setHeard(m.text);
          }) : await post("/api/stt", {provider:cfg.stt, key:cfg.sttKey, audio_b64:b64, lang:speech || undefined, prompt:topic || undefined});
          if(res.ok || !res.retry_after) break;
          if(res.retry_after > 3600 || a === 5) break;
          await waitFor(res);
        }
        if(!res?.ok) throw new Error(res?.error || "Ошибка распознавания");
        const off = list[i].s; const segs = [...p.segments]; const words = [...p.words];
        for(const s of res.segments){ if((s.nsp > 0.6 && s.text.length < 60) || JUNK.test(s.text)) continue; segs.push({id:segs.length, start:+(s.start + off).toFixed(2), end:+(s.end + off).toFixed(2), text:s.text}); }
        for(const w of res.words) words.push({s:+(w.start + off).toFixed(2), e:+(w.end + off).toFixed(2), w:w.word});
        p = {...p, lang:speech || langOf(res.language) || p.lang, clips:live.current?.clips || p.clips, segments:segs, words, done:i + 1}; commit(p);
        // рилсы показываем по ходу; если ИИ сейчас занят или в лимите — не ждём, вернёмся к этому окну позже
        if(i < list.length - 1) try { p = await plan(p, list[i].e); } catch { p = live.current; }
      }
      return p;
    } finally { ff.kill(); }
  };
  // ----- 2. смысловая нарезка окнами -----
  const plan = async (p, upTo) => {
    const segs = p.segments; if(upTo && !segs.length) return p; if(!segs.length) throw new Error(L("В видео не нашлось речи", "У відео не знайшлося мовлення"));
    const end = segs[segs.length - 1].end; const WIN = 360, OVER = 60; if(p.win !== WIN) p = {...p, win:WIN, planned:0};
    const wins = []; for(let s = 0; s < end; s += WIN - OVER) { wins.push([s, Math.min(end, s + WIN)]); if(s + WIN >= end) break; }
    for(let i = p.planned || 0; i < wins.length; i++){
      const [a, b] = wins[i]; if(upTo && a + WIN > upTo) break; setStage(L(`Ищу лучшие моменты по смыслу: часть ${i + 1} из ${wins.length}`, `Шукаю найкращі моменти за змістом: частина ${i + 1} з ${wins.length}`)); setPct(Math.round(i / wins.length * 100));
      const part = segs.filter(s => s.end > a && s.start < b); if(!part.length){ p = {...p, planned:i + 1}; continue; }
      const lines = part.map(s => `${s.id}|${s.start.toFixed(1)}-${s.end.toFixed(1)}|${s.text}`).join("\n");
      let r = null;
      for(let t = 0; t < 6; t++){ r = await askPlan(lines, a, b, Math.max(2, Math.round((b - a) / 200))); if(r.ok || !r.retry_after || upTo || r.retry_after > 3600 || t === 5) break; await waitFor(r); }
      if(!r?.ok) throw new Error(r?.error || "Ошибка ИИ");
      const ids = new Set(part.map(s => s.id)); const clips = [...(live.current?.clips || p.clips || [])];
      for(const c0 of r.clips || []){
        let from = parseInt(c0.from), to = parseInt(c0.to); if(!ids.has(from) || !ids.has(to)) continue; if(to < from) [from, to] = [to, from];
        while(to > from && segs[to].end - segs[from].start > 92) to--; // слишком длинный — укорачиваем по фразам
        const d = segs[to].end - segs[from].start; if(d < 12) continue;
        const c = {id:`c${from}_${to}`, from, to, hook:String(c0.hook || "").slice(0, 80), title:String(c0.title || c0.hook || "").slice(0, 90), caption:String(c0.caption || ""), keywords:Array.isArray(c0.keywords) ? c0.keywords.slice(0, 8).map(String) : [], emoji:String(c0.emoji || "").slice(0, 4), score:Math.max(1, Math.min(10, +c0.score || 5)), why:String(c0.why || ""), on:true};
        // пересечение с уже найденным — оставляем более сильный
        const ov = clips.findIndex(x => Math.min(segs[x.to].end, segs[to].end) - Math.max(segs[x.from].start, segs[from].start) > 0.4 * Math.min(d, segs[x.to].end - segs[x.from].start));
        if(ov >= 0){ if(clips[ov].score < c.score) clips[ov] = c; } else clips.push(c);
      }
      p = {...p, clips, planned:i + 1, model:r.model}; commit(p);
    }
    return p;
  };
  const run = async () => {
    if(!file || busy) return; setBusy(true); setErr(""); setHeard("");
    let lock = null; navigator.storage?.persist?.().catch(() => {}); try { lock = await navigator.wakeLock?.request("screen"); } catch {} // пока идёт работа, экран не гаснет
    try {
      let p = await transcribe(proj && proj.size === file.size ? proj : null);
      if(!p.clips || (p.planned || 0) < 9999) p = await plan(p);
      p = {...live.current, planned:9999}; commit(p); setStage(""); setPct(100);
    } catch(e) { setErr(String(e.message || e)); setStage(""); }
    try { await lock?.release(); } catch {}
    setBusy(false);
  };
  const replan = async () => { if(!proj || busy) return; if(!window.confirm(L("Подобрать моменты заново? Текущий список рилсов заменится.", "Підібрати моменти заново? Поточний список рілсів заміниться."))) return;
    setBusy(true); setErr(""); try { const p0 = {...proj, clips:[], planned:0}; commit(p0); const p = await plan(p0); commit({...p, planned:9999}); setStage(""); } catch(e) { setErr(String(e.message || e)); setStage(""); } setBusy(false); };

  const clips = (proj?.clips || []).map(c => ({c, b:proj?.segments?.length ? buildClip(c, proj) : null})).filter(x => x.b).sort((x, y) => (y.c.score - x.c.score) || (x.b.t0 - y.b.t0));
  const upd = (id, patch) => setProj(p => ({...p, clips:p.clips.map(c => c.id === id ? {...c, ...patch} : c)}));
  const nudge = (c, side, dir) => { const n = proj.segments.length; const from = side === "from" ? Math.min(c.to, Math.max(0, c.from + dir)) : c.from; const to = side === "to" ? Math.max(c.from, Math.min(n - 1, c.to + dir)) : c.to; upd(c.id, {from, to, words:undefined}); };
  const getAC = () => { if(!acRef.current) acRef.current = new (window.AudioContext || window.webkitAudioContext)(); return acRef.current; };
  const size = () => /Mobi|Android|iPhone/i.test(navigator.userAgent) ? [720, 1280] : [1080, 1920];

  const preview = async (b) => { stopRef.current = true; await sleep(80); stopRef.current = false; setView(b);
    await sleep(50); const cv = prevCanvas.current; if(!cv) return; cv.width = 540; cv.height = 960;
    try { await playClip({url, clip:b, st:style, canvas:cv, record:false, ac:getAC(), stopRef}); } catch(e) { setErr(String(e.message || e)); } };
  const render = async (b) => {
    if(!pickMime()){ setErr(L("Этот браузер не умеет записывать видео — откройте приложение в Chrome или Safari", "Цей браузер не вміє записувати відео — відкрийте застосунок у Chrome або Safari")); return null; }
    setRenders(r => ({...r, [b.id]:{state:"busy", pct:0}}));
    const cv = document.createElement("canvas"); [cv.width, cv.height] = size();
    try {
      const blob = await playClip({url, clip:b, st:style, canvas:cv, record:true, ac:getAC(), onTime:(t) => setRenders(r => ({...r, [b.id]:{state:"busy", pct:Math.min(99, Math.round(t / b.dur * 100))}}))});
      const u = URL.createObjectURL(blob); const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      const name = `reel-${String(Math.round(b.t0)).padStart(5, "0")}-${slug(b.title)}.${ext}`;
      setRenders(r => ({...r, [b.id]:{state:"done", url:u, name, blob}}));
      return {u, name};
    } catch(e) { setRenders(r => ({...r, [b.id]:{state:"error", error:String(e.message || e)}})); return null; }
  };
  const download = (u, name) => { const a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  const share = async (r) => { try { const f = new File([r.blob], r.name, {type:r.blob.type}); if(navigator.canShare?.({files:[f]})) await navigator.share({files:[f]}); else download(r.url, r.name); } catch {} };
  const renderAll = async () => { setBusy(true); for(const {b, c} of clips){ if(!c.on || renders[b.id]?.state === "done") continue; const r = await render(b); if(r) download(r.u, r.name); } setBusy(false); };

  const [draft, setDraft] = useState(cfg);
  const saveKeys = async () => {
    const own = draft.stt === "local" && draft.llm !== "groq"; const key = (own ? draft.llmKey : draft.sttKey).trim(); const prov = own ? draft.llm : draft.stt === "openai" ? "openai" : "groq";
    if(key.length < 20){ setKeyMsg(L("Вставьте ключ целиком", "Вставте ключ повністю")); return; }
    setKeyMsg(L("Проверяю ключ…", "Перевіряю ключ…"));
    const r = await post("/api/llm", {provider:prov, key, model:(own && draft.llmModel.trim()) || LLMS[prov].model, system:"Ответь JSON {\"ok\":true}", user:"ok"});
    if(!r.ok && /401|не подходит/.test(r.error || "")){ setKeyMsg(L("Ключ не подходит — проверьте, что скопировали его целиком", "Ключ не підходить — перевірте, що скопіювали його повністю")); return; }
    setCfg({...draft, sttKey:draft.sttKey.trim(), llmKey:draft.llmKey.trim(), llmModel:draft.llmModel.trim()}); setKeyMsg("✓ " + L("Сохранено в этом браузере", "Збережено в цьому браузері")); setShowKeys(false);
  };
  return <div style={{maxWidth:880, margin:"0 auto", padding:"16px 14px 48px", display:"grid", gap:14, gridTemplateColumns:"minmax(0,1fr)"}}>
    <section style={box}>
      <div style={{display:"flex", alignItems:"center", gap:8}}><b style={{fontSize:22, flex:1}}>🎬 {L("Рилсы из прямого эфира", "Рілси з прямого ефіру")}</b>
        <button style={mini} onClick={() => setLang(uk ? "ru" : "uk")}>{uk ? "RU" : "UA"}</button></div>
      <span style={{color:MUTED, fontSize:14, lineHeight:1.5}}>{L("Загрузите запись эфира любой длины. Приложение распознает речь, найдёт законченные по смыслу моменты и сделает вертикальные ролики 9:16 с заголовком и субтитрами. Видео никуда не загружается — обрабатывается на этом устройстве.", "Завантажте запис ефіру будь-якої довжини. Застосунок розпізнає мову, знайде завершені за змістом моменти й зробить вертикальні ролики 9:16 із заголовком і субтитрами. Відео нікуди не надсилається — обробляється на цьому пристрої.")}{cfg.stt === "local" ? L(" Речь распознаётся здесь же, без лимита минут; ИИ получает только текст.", " Мова розпізнається тут же, без ліміту хвилин; ШІ отримує лише текст.") : L(" На сервис распознавания уходит только звук.", " На сервіс розпізнавання йде лише звук.")}</span>
    </section>

    {showKeys ? <section style={{...box, borderColor:"rgba(245,197,24,.5)"}}>
      <b>{L("Ключи ИИ (один раз)", "Ключі ШІ (один раз)")}</b>
      <ol style={{margin:0, paddingLeft:20, lineHeight:1.6, fontSize:14}}>
        <li>{L("Откройте", "Відкрийте")} <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" style={{fontWeight:800}}>console.groq.com/keys ↗</a> {L("и войдите (через Google — 1 минута, без карты)", "і увійдіть (через Google — 1 хвилина, без картки)")}</li>
        <li>Create API Key → {L("скопируйте ключ", "скопіюйте ключ")} (gsk_…) → {L("вставьте ниже", "вставте нижче")}</li>
        <li>{PHONE ? L("На телефоне речь распознаёт Groq: бесплатно до 30 минут эфира в час. Длинные эфиры — на компьютере в Chrome (без лимита) или через OpenAI Whisper.", "На телефоні мову розпізнає Groq: безкоштовно до 30 хвилин ефіру за годину. Довгі ефіри — на комп'ютері в Chrome (без ліміту) або через OpenAI Whisper.") : L("Речь распознаётся на этом устройстве — без лимита минут. Ключ нужен, чтобы ИИ выбирал моменты по тексту. (Groq распознаёт сам лишь до 30 минут эфира в час.)", "Мова розпізнається на цьому пристрої — без ліміту хвилин. Ключ потрібен, щоб ШІ обирав моменти за текстом. (Groq сам розпізнає лише до 30 хвилин ефіру за годину.)")}</li></ol>
      <label style={{display:"grid", gap:4, fontSize:13, color:MUTED}}>{L("Распознавание речи", "Розпізнавання мови")}
        <div style={{display:"flex", gap:8, flexWrap:"wrap"}}>
          <select className="input" style={{width:"auto"}} value={draft.stt} onChange={e => setDraft(d => ({...d, stt:e.target.value}))}>{!PHONE && <option value="local">{L("На этом устройстве (без лимитов)", "На цьому пристрої (без лімітів)")}</option>}<option value="groq">Groq Whisper ({L("до 30 мин/час", "до 30 хв/год")})</option><option value="openai">OpenAI Whisper</option></select>
          {!(draft.stt === "local" && draft.llm !== "groq") && <input className="input" style={{flex:1, minWidth:200}} type="password" autoComplete="off" placeholder={draft.stt === "openai" ? "sk-…" : L("ключ Groq: gsk_…", "ключ Groq: gsk_…")} value={draft.sttKey} onChange={e => setDraft(d => ({...d, sttKey:e.target.value}))}/>}</div></label>
      <label style={{display:"grid", gap:4, fontSize:13, color:MUTED}}>{L("ИИ, который выбирает моменты по смыслу", "ШІ, який обирає моменти за змістом")}
        <select className="input" value={draft.llm} onChange={e => setDraft(d => ({...d, llm:e.target.value, llmModel:""}))}>{Object.entries(LLMS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      {draft.llm !== "groq" && <div style={{display:"grid", gap:6}}>
        <small style={{color:MUTED}}>{L("Ключ", "Ключ")}: <a href={LLMS[draft.llm].url} target="_blank" rel="noreferrer">{LLMS[draft.llm].url.replace(/^https:\/\//, "")} ↗</a></small>
        <input className="input" type="password" autoComplete="off" placeholder={L("ключ этого сервиса", "ключ цього сервісу")} value={draft.llmKey} onChange={e => setDraft(d => ({...d, llmKey:e.target.value}))}/>
        <input className="input" autoComplete="off" placeholder={`${L("модель", "модель")}: ${LLMS[draft.llm].model}`} value={draft.llmModel} onChange={e => setDraft(d => ({...d, llmModel:e.target.value}))}/></div>}
      <div style={{display:"flex", gap:8, flexWrap:"wrap"}}><button style={btn(true)} onClick={saveKeys}>{L("Сохранить", "Зберегти")}</button>{!needKey(cfg) && <button style={btn(false)} onClick={() => { setDraft(cfg); setShowKeys(false); }}>{L("Отмена", "Скасувати")}</button>}</div>
      {keyMsg && <small style={{color:keyMsg.startsWith("✓") ? GREEN : keyMsg.endsWith("…") ? MUTED : "#fca5a5"}}>{keyMsg}</small>}
      <small style={{color:MUTED}}>{L("Ключи хранятся только в этом браузере. Сервер их не сохраняет — только передаёт ваш запрос в сервис ИИ.", "Ключі зберігаються лише в цьому браузері. Сервер їх не зберігає — тільки передає ваш запит у сервіс ШІ.")}</small>
    </section>
    : <small style={{color:MUTED}}>🎙 {cfg.stt === "local" ? L("на этом устройстве", "на цьому пристрої") : cfg.stt === "openai" ? "OpenAI Whisper" : "Groq Whisper"} · ✂ {LLMS[cfg.llm]?.label.split(" — ")[0]} {cfg.llm !== "groq" && cfg.llmKey ? `(${cfg.llmModel || LLMS[cfg.llm].model})` : ""}
      <button style={{...mini, marginLeft:8}} onClick={() => { setDraft(cfg); setKeyMsg(""); setShowKeys(true); }}>🔑 {L("Ключи", "Ключі")}</button></small>}

    <section style={box}>
      <b>{L("1. Видео эфира", "1. Відео ефіру")}</b>
      <input ref={fileRef} type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv" style={{display:"none"}} onChange={e => pick(e.target.files?.[0])}/>
      <button style={{...btn(!file), justifySelf:"start"}} onClick={() => fileRef.current?.click()}>{file ? `🎞 ${file.name}` : L("📁 Выбрать видео", "📁 Обрати відео")}</button>
      {file && <small style={{color:MUTED}}>{(file.size / 1048576).toFixed(0)} МБ{meta ? ` · ${fmt(meta.dur)} · ${meta.w}×${meta.h}${meta.w > meta.h ? L(" (горизонтальное)", " (горизонтальне)") : L(" (вертикальное)", " (вертикальне)")}` : ""}{proj?.segments?.length ? ` · ${L("расшифровка уже есть", "розшифровка вже є")}` : ""}{proj?.lang ? ` · ${L("язык", "мова")}: ${{ru:"русский", uk:"українська", en:"English"}[proj.lang]}` : ""}</small>}
      <div style={{display:"flex", gap:8, flexWrap:"wrap"}}>
        <label style={{display:"grid", gap:4, fontSize:13, color:MUTED}}>{L("Язык эфира", "Мова ефіру")}
          <select className="input" style={{margin:0}} value={speech} onChange={e => setSpeech(e.target.value)}><option value="">{L("Определить автоматически", "Визначити автоматично")}</option><option value="ru">Русский</option><option value="uk">Українська</option><option value="en">English</option></select></label>
        <label style={{display:"grid", gap:4, fontSize:13, color:MUTED, flex:1, minWidth:220}}>{L("О чём эфир (необязательно — помогает точнее)", "Про що ефір (необов'язково — допомагає точніше)")}
          <input className="input" style={{margin:0}} value={topic} onChange={e => setTopic(e.target.value)} placeholder={L("например: рассрочка в новостройках Одессы, ЖК Еллада", "наприклад: розстрочка в новобудовах Одеси, ЖК Еллада")}/></label>
      </div>
      <button style={{...btn(true), justifySelf:"start", opacity:!file || !st.stt || busy ? .5 : 1}} disabled={!file || !st.stt || busy} onClick={run}>{busy ? "…" : proj?.clips?.length ? L("🔄 Продолжить / обновить", "🔄 Продовжити / оновити") : L("🚀 Сделать рилсы", "🚀 Зробити рілси")}</button>
      {stage && <div style={{display:"grid", gap:6}}><span style={{fontWeight:700}}>{stage}</span>
        <div style={{height:8, borderRadius:99, background:LINE, overflow:"hidden"}}><div style={{width:`${pct}%`, height:"100%", background:GOLD, transition:"width .4s"}}/></div>
        {heard && <small style={{color:"#d4d4d8", fontStyle:"italic"}}>«{heard}»</small>}
        {cfg.stt === "local" && !clips.length && <small style={{color:MUTED}}>{L("Первые рилсы появятся, когда распознаются 6 минут эфира (на Mac это около 5 минут).", "Перші рілси з'являться, коли розпізнаються 6 хвилин ефіру (на Mac це близько 5 хвилин).")}</small>}
        <small style={{color:MUTED}}>{L("Не закрывайте эту вкладку. Если прервётся — выберите тот же файл и нажмите снова: продолжит с того же места.", "Не закривайте цю вкладку. Якщо перерветься — оберіть той самий файл і натисніть знову: продовжить з того ж місця.")}</small></div>}
      {err && <div role="alert" style={{background:"rgba(239,68,68,.12)", color:"#fca5a5", borderRadius:12, padding:"10px 12px", fontSize:14}}>{err}</div>}
    </section>

    <section style={box}>
      <details open={!clips.length}><summary style={{cursor:"pointer", fontWeight:700}}>{L("2. Оформление текста", "2. Оформлення тексту")}</summary>
        <div style={{display:"flex", gap:14, alignItems:"flex-start", paddingTop:8, fontSize:14}}>
          <StylePreview st={style} uk={uk}/>
          <div style={{display:"grid", gap:12, flex:1, gridTemplateColumns:"minmax(0,1fr)"}}>
            <Chips label={L("Субтитры", "Субтитри")} value={style.sub} onChange={v => setS({sub:v})} options={[["classic", L("Контур", "Контур")], ["box", L("Слово в плашке", "Слово в плашці")], ["karaoke", L("Караоке", "Караоке")], ["plate", L("Тёмная подложка", "Темна підкладка")], ["word", L("По одному слову", "По одному слову")], ["clean", L("Чистый", "Чистий")]]}/>
            <Chips label={L("Как появляются субтитры", "Як з'являються субтитри")} value={style.anim} onChange={v => setS({anim:v})} options={[["pop", L("Вылет", "Виліт")], ["words", L("Слова по очереди", "Слова по черзі")], ["up", L("Снизу вверх", "Знизу вгору")], ["none", L("Без анимации", "Без анімації")]]}/>
            <Chips label={L("Размер субтитров", "Розмір субтитрів")} value={style.size} onChange={v => setS({size:v})} options={[[0.82, L("Меньше", "Менше")], [1, L("Обычный", "Звичайний")], [1.2, L("Крупнее", "Більший")]]}/>
            <div role="group" aria-label={L("Цвет акцента", "Колір акценту")} style={{display:"grid", gap:5}}><span style={{fontSize:13, color:MUTED}}>{L("Цвет акцента", "Колір акценту")}</span><div style={{display:"flex", gap:8, flexWrap:"wrap"}}>
              {[[GOLD, L("жёлтый", "жовтий")], [GREEN, L("зелёный", "зелений")], ["#FF4D8D", L("розовый", "рожевий")], ["#38BDF8", L("голубой", "блакитний")], ["#FF8A3D", L("оранжевый", "помаранчевий")]].map(([c, n]) => <button key={c} type="button" aria-label={n} aria-pressed={style.accent === c} onClick={() => setS({accent:c})} style={{width:40, height:40, borderRadius:99, background:c, cursor:"pointer", border:style.accent === c ? "3px solid #fff" : "3px solid transparent"}}/>)}</div></div>
            <Chips label={L("Заголовок", "Заголовок")} value={style.hook} onChange={v => setS({hook:v})} options={[["accent", L("Цветная плашка", "Кольорова плашка")], ["dark", L("Чёрная", "Чорна")], ["white", L("Белая", "Біла")], ["outline", L("Без плашки", "Без плашки")]]}/>
            <Chips label={L("Как появляется заголовок", "Як з'являється заголовок")} value={style.hookIn} onChange={v => setS({hookIn:v})} options={[["fly", L("Вылетает сверху", "Вилітає згори")], ["pop", L("Выпрыгивает", "Вистрибує")], ["none", L("Сразу на экране", "Одразу на екрані")]]}/>
            {meta && meta.w > meta.h && <label style={{display:"flex", gap:8, alignItems:"center", flexWrap:"wrap"}}>{L("Горизонтальное видео:", "Горизонтальне відео:")}
              <select className="input" style={{margin:0, width:"auto"}} value={style.mode} onChange={e => setStyle(s => ({...s, mode:e.target.value}))}><option value="blur">{L("целиком, фон размытый", "повністю, фон розмитий")}</option><option value="crop">{L("на весь экран (обрезать края)", "на весь екран (обрізати краї)")}</option></select>
              {style.mode === "crop" && <span>{L("сдвиг кадра", "зсув кадру")} <input type="range" min="-1" max="1" step="0.1" value={style.shift} onChange={e => setStyle(s => ({...s, shift:+e.target.value}))}/></span>}</label>}
            <label style={{display:"flex", gap:8, alignItems:"center"}}><input type="checkbox" checked={style.hookAll} onChange={e => setStyle(s => ({...s, hookAll:e.target.checked}))}/>{L("Заголовок весь ролик (иначе — первые 5 секунд)", "Заголовок увесь ролик (інакше — перші 5 секунд)")}</label>
            <label style={{display:"flex", gap:8, alignItems:"center"}}><input type="checkbox" checked={style.upper} onChange={e => setStyle(s => ({...s, upper:e.target.checked}))}/>{L("Субтитры ЗАГЛАВНЫМИ", "Субтитри ВЕЛИКИМИ")}</label>
            <label style={{display:"flex", gap:8, alignItems:"center"}}>{L("Высота субтитров", "Висота субтитрів")} <input type="range" min="0.55" max="0.85" step="0.01" value={style.subY} onChange={e => setStyle(s => ({...s, subY:+e.target.value}))}/></label>
            <label style={{display:"flex", gap:8, alignItems:"center"}}>{L("Подпись внизу", "Підпис унизу")} <input className="input" style={{margin:0, maxWidth:220}} value={style.brand} onChange={e => setStyle(s => ({...s, brand:e.target.value}))} placeholder={L("пусто — без подписи", "порожньо — без підпису")}/></label>
          </div>
        </div></details>
    </section>

    {clips.length > 0 && <section style={box}>
      <div style={{display:"flex", gap:8, alignItems:"center", flexWrap:"wrap"}}>
        <b style={{flex:1}}>{L("3. Рилсы", "3. Рілси")}: {clips.length} <small style={{color:MUTED, fontWeight:400}}>{L("— самые сильные сверху", "— найсильніші зверху")}</small></b>
        <button style={mini} onClick={replan} disabled={busy}>↻ {L("Подобрать заново", "Підібрати заново")}</button>
        <button style={btn(true)} disabled={busy} onClick={renderAll}>⬇ {L("Сохранить все отмеченные", "Зберегти всі позначені")} ({clips.filter(x => x.c.on).length})</button>
      </div>
      {clips.map(({c, b}, i) => { const r = renders[b.id] || {};
        return <article key={c.id} style={{border:`1px solid ${c.on ? "rgba(245,197,24,.45)" : LINE}`, borderRadius:14, padding:12, display:"grid", gap:8, opacity:c.on ? 1 : .55}}>
          <div style={{display:"flex", gap:8, alignItems:"flex-start"}}>
            <input type="checkbox" checked={c.on} onChange={e => upd(c.id, {on:e.target.checked})} style={{width:22, height:22, marginTop:2}} aria-label={L("Включить в сохранение", "Включити в збереження")}/>
            <div style={{flex:1, minWidth:0}}><b>{i + 1}. {c.emoji} {c.title}</b>
              <div style={{fontSize:13, color:MUTED}}>{fmt(b.t0)}–{fmt(b.t1)} · {Math.round(b.dur)} {L("с", "с")} · ⭐ {c.score}/10{c.why ? ` · ${c.why}` : ""}</div></div></div>
          <label style={{display:"grid", gap:4, fontSize:13, color:MUTED}}>{L("Заголовок на видео", "Заголовок на відео")}
            <input className="input" style={{margin:0, fontWeight:800}} value={c.hook} onChange={e => upd(c.id, {hook:e.target.value})}/></label>
          <details><summary style={{cursor:"pointer", fontSize:13, color:MUTED}}>{L("Текст и субтитры", "Текст і субтитри")}</summary>
            <textarea className="input" rows={4} style={{margin:"6px 0 0", width:"100%", boxSizing:"border-box", fontSize:14}} value={b.words.map(w => w.w).join(" ")} onChange={e => upd(c.id, {words:retime(b.words, e.target.value)})}/>
            <small style={{color:MUTED}}>{L("Можно исправить слова — тайминг сохранится.", "Можна виправити слова — таймінг збережеться.")} {L("Зелёным в ролике", "Зеленим у ролику")}: {c.keywords.join(", ") || "—"}</small>
            <input className="input" style={{margin:"6px 0 0"}} value={c.keywords.join(", ")} onChange={e => upd(c.id, {keywords:e.target.value.split(",").map(x => x.trim()).filter(Boolean)})} placeholder={L("ключевые слова через запятую", "ключові слова через кому")}/>
          </details>
          <div style={{display:"flex", gap:6, flexWrap:"wrap", alignItems:"center", fontSize:13}}>
            <span style={{color:MUTED}}>{L("Начало", "Початок")}:</span><button style={mini} onClick={() => nudge(c, "from", -1)}>{L("+ фраза раньше", "+ фраза раніше")}</button><button style={mini} onClick={() => nudge(c, "from", 1)}>{L("− фраза", "− фраза")}</button>
            <span style={{color:MUTED, marginLeft:6}}>{L("Конец", "Кінець")}:</span><button style={mini} onClick={() => nudge(c, "to", -1)}>{L("− фраза", "− фраза")}</button><button style={mini} onClick={() => nudge(c, "to", 1)}>{L("+ фраза дальше", "+ фраза далі")}</button></div>
          <div style={{display:"flex", gap:6, flexWrap:"wrap"}}>
            <button style={btn(false)} onClick={() => preview(b)}>▶ {L("Смотреть", "Дивитися")}</button>
            {r.state !== "done" && <button style={btn(true)} disabled={r.state === "busy"} onClick={async () => { const x = await render(b); if(x) download(x.u, x.name); }}>{r.state === "busy" ? `⏺ ${r.pct || 0}%` : `⬇ ${L("Сохранить MP4", "Зберегти MP4")}`}</button>}
            {r.state === "done" && <><button style={btn(true)} onClick={() => download(r.url, r.name)}>⬇ {L("Скачать", "Завантажити")}</button><button style={btn(false)} onClick={() => share(r)}>📤 {L("Поделиться", "Поділитися")}</button></>}
            <button style={btn(false)} onClick={async () => { try { await navigator.clipboard.writeText(c.caption); } catch {} }}>📋 {L("Текст поста", "Текст посту")}</button>
          </div>
          {r.state === "error" && <small style={{color:"#fca5a5"}}>{r.error}</small>}
          {c.caption && <small style={{color:MUTED, whiteSpace:"pre-wrap"}}>{c.caption}</small>}
        </article>; })}
      <small style={{color:MUTED}}>{L("Ролик записывается в реальном времени (минута ролика ≈ минута). Держите вкладку открытой на экране.", "Ролик записується в реальному часі (хвилина ролика ≈ хвилина). Тримайте вкладку відкритою на екрані.")}{proj?.model ? ` · ${L("подбор", "підбір")}: ${proj.model}` : ""}</small>
    </section>}
    {proj && !busy && proj.planned === 9999 && !clips.length && <section style={box}>{L("ИИ не нашёл в этом эфире законченных сильных моментов. Попробуйте указать тему эфира и нажать «Подобрать заново».", "ШІ не знайшов у цьому ефірі завершених сильних моментів. Спробуйте вказати тему ефіру й натиснути «Підібрати заново».")}<button style={{...btn(false), justifySelf:"start"}} onClick={replan}>↻ {L("Подобрать заново", "Підібрати заново")}</button></section>}

    {view && <div onClick={() => { stopRef.current = true; setView(null); }} style={{position:"fixed", inset:0, zIndex:80, background:"rgba(0,0,0,.85)", display:"grid", placeItems:"center", padding:12}}>
      <div onClick={e => e.stopPropagation()} style={{display:"grid", gap:8, justifyItems:"center"}}>
        <canvas ref={prevCanvas} style={{height:"min(80vh, 960px)", aspectRatio:"9 / 16", borderRadius:16, background:"#000"}}/>
        <div style={{display:"flex", gap:8}}><button style={btn(false)} onClick={() => preview(view)}>↻ {L("Сначала", "Спочатку")}</button><button style={btn(true)} onClick={() => { stopRef.current = true; setView(null); }}>✕ {L("Закрыть", "Закрити")}</button></div>
      </div></div>}
  </div>;
}

// Распознавание речи на устройстве: Whisper работает прямо в браузере, без ключей и лимитов. Звук никуда не отправляется.
// Модель скачивается один раз и остаётся в кеше браузера. Ответ — в том же виде, что у /api/stt: фразы и слова с таймингом.
const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
const SR = 16000;
const LANG = {ru:"russian", uk:"ukrainian", en:"english"};
let pipe = null, loading = null, Tensor = null;

async function load(id){
  const lib = await import(LIB); const { pipeline, env } = lib; Tensor = lib.Tensor;
  env.allowLocalModels = false;
  let gpu = false; try { gpu = !!(await navigator.gpu?.requestAdapter()); } catch {}
  const id0 = gpu ? "whisper-large-v3-turbo_timestamped" : "whisper-small_timestamped";
  let cached = false; try { const c = await caches.open("transformers-cache"); cached = (await c.keys()).filter(q => q.url.includes(id0) && /\.onnx/.test(q.url)).length >= 2; } catch {}
  const files = {};
  const progress_callback = (p) => { if(p.status !== "progress" || !p.total) return; files[p.file] = [p.loaded, p.total];
    const v = Object.values(files); postMessage({id, t:"load", cached, loaded:v.reduce((a, x) => a + x[0], 0), total:v.reduce((a, x) => a + x[1], 0)}); };
  // с видеокартой — точная модель large-v3-turbo (~760 МБ), без неё — лёгкая small на процессоре (~250 МБ, медленнее)
  pipe = gpu
    ? await pipeline("automatic-speech-recognition", "onnx-community/whisper-large-v3-turbo_timestamped", {device:"webgpu", dtype:{encoder_model:"q4", decoder_model_merged:"q4"}, progress_callback})
    : await pipeline("automatic-speech-recognition", "onnx-community/whisper-small_timestamped", {device:"wasm", dtype:"q8", progress_callback});
  return gpu;
}

// Язык речи: один шаг модели, сравниваем вероятности русского, украинского и английского.
async function detect(audio){
  const id = (t) => pipe.tokenizer.model.tokens_to_ids.get(`<|${t}|>`);
  const { input_features } = await pipe.processor(audio);
  const { logits } = await pipe.model({ input_features, decoder_input_ids:new Tensor("int64", BigInt64Array.from([BigInt(id("startoftranscript"))]), [1, 1]) });
  const v = logits.data.slice(-logits.dims.at(-1));
  return Object.keys(LANG).reduce((a, l) => v[id(l)] > v[id(a)] ? l : a, "ru");
}

// Режем звук на окна до 28 с по самому тихому месту, чтобы не разрубать слова.
export function windows(a){
  const out = [], F = SR / 10, rms = (i) => { let s = 0; const e = Math.min(a.length, i + F); for(let k = i; k < e; k++) s += a[k] * a[k]; return Math.sqrt(s / Math.max(1, e - i)); };
  let s = 0;
  while(s < a.length){
    let e = a.length;
    if(a.length - s > 28 * SR){ let best = Infinity; for(let i = s + 23 * SR; i < s + 28 * SR; i += F){ const r = rms(i); if(r < best){ best = r; e = i + F / 2; } } }
    let loud = 0; for(let i = s; i < e; i += F) loud = Math.max(loud, rms(i));
    if(loud > 0.004 && e - s > SR / 4) out.push([s, e]);
    s = e;
  }
  return out;
}
// Слова одного окна: чиним пустые тайминги и срезаем зацикливание (слово или фраза повторяется подряд).
export function clean(chunks, off, dur){
  const w = []; let last = 0;
  for(const c of chunks || []){
    const t = String(c.text || "").trim(); if(!t) continue;
    if(w.length && /^-[\p{L}\p{N}]/u.test(t)){ const q = w[w.length - 1]; q.word += t; if(c.timestamp?.[1]) q.end = +(Math.min(dur, c.timestamp[1]) + off).toFixed(2); continue; } // «устно» + «-разговорная»
    const s = Math.min(dur, Math.max(last, c.timestamp?.[0] ?? last)); const e = Math.min(dur, Math.max(s + 0.05, c.timestamp?.[1] ?? s + 0.3)); last = s;
    w.push({start:+(s + off).toFixed(2), end:+(e + off).toFixed(2), word:t});
  }
  const k = w.map(x => x.word.toLowerCase());
  for(let n = 1; n <= 8; n++) for(let i = 0; i + n * 4 <= k.length; i++){
    let r = 1; while(i + n * (r + 1) <= k.length && k.slice(i, i + n).every((x, j) => x === k[i + n * r + j])) r++;
    if(r >= 4){ w.splice(i + n, n * (r - 1)); k.splice(i + n, n * (r - 1)); }
  }
  return w;
}
// Фразы: конец предложения, пауза или слишком длинно.
export function phrases(words){
  const out = []; let cur = [];
  const flush = () => { if(cur.length) out.push({start:cur[0].start, end:cur[cur.length - 1].end, text:cur.map(x => x.word).join(" ")}); cur = []; };
  for(const w of words){
    if(cur.length && w.start - cur[cur.length - 1].end > 0.8) flush();
    cur.push(w); const d = w.end - cur[0].start;
    if(/[.!?…]$/.test(w.word) || (d > 7 && /[,;:]$/.test(w.word)) || d > 14) flush();
  }
  flush(); return out;
}

self.onmessage = async (ev) => {
  const { id, audio } = ev.data; let lang = ev.data.lang;
  try {
    if(!pipe){ loading = loading || load(id); try { await loading; } catch(e) { loading = null; throw new Error("Не загрузилась модель распознавания: " + (e?.message || e)); } postMessage({id, t:"ready"}); }
    const words = [], wins = windows(audio);
    if(!LANG[lang] && wins.length) try { lang = await detect(audio.slice(...wins[Math.min(1, wins.length - 1)])); } catch { lang = LANG[ev.data.fallback] ? ev.data.fallback : "ru"; }
    for(let i = 0; i < wins.length; i++){
      const [s, e] = wins[i];
      const r = await pipe(audio.slice(s, e), {language:LANG[lang], task:"transcribe", return_timestamps:"word"});
      const got = clean(r.chunks, s / SR, (e - s) / SR); words.push(...got);
      postMessage({id, t:"run", part:(i + 1) / wins.length, text:got.map(x => x.word).join(" ").slice(-160)});
    }
    postMessage({id, t:"done", ok:true, language:lang, words, segments:phrases(words)});
  } catch(e) { postMessage({id, t:"done", ok:false, error:String(e?.message || e).slice(0, 300)}); }
};

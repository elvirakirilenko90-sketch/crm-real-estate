// Распознавание речи: браузер присылает кусок звука (mp3, до ~3 МБ) и ключ пользователя, сервер передаёт его в Whisper.
// Ключ нигде не сохраняется. Ответ: фразы и слова с таймингом (секунды от начала куска).
const STT = {
  groq: { url: "https://api.groq.com/openai/v1/audio/transcriptions", model: "whisper-large-v3" },
  openai: { url: "https://api.openai.com/v1/audio/transcriptions", model: "whisper-1" },
};
// Groq пишет в тексте ошибки, какой именно лимит исчерпан, — показываем это человеку.
const limitText = (t) => {
  const kind = /per day|ASD|RPD/i.test(t) ? "суточный лимит" : /per hour|ASH/i.test(t) ? "часовой лимит" : /per minute|RPM/i.test(t) ? "лимит запросов в минуту" : "лимит";
  const n = /Limit (\d+), Used (\d+)/i.exec(t);
  return `Исчерпан ${kind} распознавания речи${n ? ` (использовано ${n[2]} из ${n[1]})` : ""}`;
};
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST" });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const p = STT[b.provider]; if (!p) return res.json({ ok: false, error: "Неизвестный сервис распознавания" });
    const key = String(b.key || "").trim(); if (key.length < 20) return res.json({ ok: false, need_key: true, error: "Нужен ключ для распознавания речи" });
    const bytes = Buffer.from(String(b.audio_b64 || ""), "base64"); if (bytes.length < 500) return res.json({ ok: true, segments: [], words: [] });
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: "audio/mpeg" }), "part.mp3");
    fd.append("model", p.model);
    fd.append("response_format", "verbose_json");
    fd.append("timestamp_granularities[]", "word"); fd.append("timestamp_granularities[]", "segment");
    fd.append("temperature", "0");
    if (/^(ru|uk|en)$/.test(b.lang || "")) fd.append("language", b.lang);
    if (b.prompt) fd.append("prompt", String(b.prompt).slice(0, 400));
    const r = await fetch(p.url, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd });
    const t = await r.text();
    if (!r.ok) return res.json({ ok: false, status: r.status, retry_after: r.status === 429 ? (Number(r.headers.get("retry-after")) || 30) : 0,
      error: r.status === 401 ? "Ключ распознавания не подходит (401)" : r.status === 429 ? limitText(t) : `Распознавание: ошибка ${r.status}: ${t.slice(0, 200)}` });
    const j = JSON.parse(t);
    res.json({ ok: true, language: j.language || null, duration: j.duration || null,
      segments: (j.segments || []).map((s) => ({ start: +s.start, end: +s.end, text: String(s.text || "").trim(), nsp: s.no_speech_prob })).filter((s) => s.text),
      words: (j.words || []).map((w) => ({ start: +w.start, end: +w.end, word: String(w.word || "").trim() })).filter((w) => w.word) });
  } catch (e) { res.json({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
}

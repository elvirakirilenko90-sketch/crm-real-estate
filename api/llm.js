// Смысловая нарезка: браузер присылает расшифровку куска эфира, инструкцию и ключ пользователя — сервер спрашивает выбранный ИИ.
// Ключ нигде не сохраняется. Запросы идут только на адреса из списка ниже.
const BASE = {
  groq: "https://api.groq.com/openai/v1", openai: "https://api.openai.com/v1", gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1", deepseek: "https://api.deepseek.com/v1", xai: "https://api.x.ai/v1", mistral: "https://api.mistral.ai/v1",
  anthropic: "https://api.anthropic.com/v1",
};
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST" });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const base = BASE[b.provider]; if (!base) return res.json({ ok: false, error: "Неизвестный сервис ИИ" });
    const key = String(b.key || "").trim(); if (key.length < 20) return res.json({ ok: false, need_key: true, error: "Нужен ключ ИИ" });
    const system = String(b.system || "").slice(0, 20000), user = String(b.user || "").slice(0, 150000), model = String(b.model || "").slice(0, 120);
    let r, t;
    if (b.provider === "anthropic") {
      r = await fetch(`${base}/messages`, { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model, max_tokens: 4000, system, messages: [{ role: "user", content: user }] }) });
      t = await r.text();
      if (r.ok) return res.json({ ok: true, text: (JSON.parse(t).content || []).filter((x) => x.type === "text").map((x) => x.text).join("\n") });
    } else {
      const body = { model, messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.3, response_format: { type: "json_object" } };
      const send = () => fetch(`${base}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json", "HTTP-Referer": "https://reels-iz-efira.vercel.app", "X-Title": "Reels" }, body: JSON.stringify(body) });
      r = await send(); t = await r.text();
      if (!r.ok && r.status === 400 && /response_format|json/i.test(t)) { delete body.response_format; r = await send(); t = await r.text(); }
      if (r.ok) return res.json({ ok: true, text: JSON.parse(t).choices?.[0]?.message?.content || "" });
    }
    res.json({ ok: false, status: r.status, retry_after: r.status === 429 ? (Number(r.headers.get("retry-after")) || 30) : 0,
      error: r.status === 401 ? "Ключ ИИ не подходит (401)" : r.status === 429 ? "Лимит ИИ на сейчас исчерпан" : r.status === 402 ? "У сервиса ИИ закончился баланс" : `ИИ: ошибка ${r.status}: ${t.slice(0, 200)}` });
  } catch (e) { res.json({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
}

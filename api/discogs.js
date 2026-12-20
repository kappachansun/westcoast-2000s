// Discogsでジャケ画像を探す中継。合鍵（DISCOGS_TOKEN）はVercelの環境変数にだけ置き、ページには出さない。
// 使い方: /api/discogs?a=アーティスト&t=タイトル（コンピなら va=1）
// 返り値: { img, href, title, format } 見つからなければ img は空
const UA = "westcoast-2000s/1.0 +https://westcoast-2000s.vercel.app";
const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const titleOk = (cand, t) => { const c = norm(cand), n = norm(t); return c === n || c.startsWith(n) || (n.startsWith(c) && c.length > 4); };

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const token = process.env.DISCOGS_TOKEN;
  if (!token) { res.statusCode = 503; return res.end(JSON.stringify({ error: "no-token" })); }
  const q = req.query || {};
  const artist = String(q.a || "").slice(0, 120), title = String(q.t || "").slice(0, 160), va = q.va === "1";
  if (!title) { res.statusCode = 400; return res.end(JSON.stringify({ error: "no-title" })); }
  const call = async params => {
    const u = "https://api.discogs.com/database/search?" + new URLSearchParams({ ...params, per_page: "10" });
    const r = await fetch(u, { headers: { "User-Agent": UA, Authorization: `Discogs token=${token}` } });
    if (r.status === 429) { const e = new Error("rate"); e.rate = true; throw e; }
    if (!r.ok) throw new Error("http " + r.status);
    return (await r.json()).results || [];
  };
  try {
    // 1) CD盤を優先 → 2) 形式を問わない（レコードのみの盤）
    const base = { type: "release", release_title: title };
    if (!va && artist) base.artist = artist;
    let hit = null;
    for (const extra of [{ format: "CD" }, {}]) {
      const rows = await call({ ...base, ...extra });
      // 検索結果の title は「アーティスト - タイトル」形式
      hit = rows.find(r => r.cover_image && !/spacer\.gif/.test(r.cover_image) && titleOk(String(r.title || "").split(" - ").slice(1).join(" - ") || r.title, title));
      if (hit) break;
    }
    // 6時間ルールに合わせ、中継側の保持は1時間まで
    res.setHeader("Cache-Control", "public, s-maxage=3600");
    res.end(JSON.stringify(hit ? {
      img: hit.cover_image, href: "https://www.discogs.com" + (hit.uri || ""), title: hit.title || "", format: (hit.format || []).join(", ")
    } : { img: "" }));
  } catch (e) {
    res.statusCode = e.rate ? 429 : 502;
    res.end(JSON.stringify({ error: e.rate ? "rate" : "upstream" }));
  }
};

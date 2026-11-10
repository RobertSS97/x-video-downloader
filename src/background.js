// Service worker: resolve as URLs dos vídeos (com fallback na API de
// syndication do X) e dispara os downloads.

function resolutionOf(url) {
  const m = /\/(\d+)x(\d+)\//.exec(url || '');
  return m ? Number(m[1]) * Number(m[2]) : 0;
}

function bestVariant(variants) {
  const mp4 = (variants || []).filter((v) => v.url && (v.content_type === 'video/mp4' || /\.mp4(\?|$)/.test(v.url)));
  if (!mp4.length) return null;
  mp4.sort((a, b) => resolutionOf(b.url) - resolutionOf(a.url) || (b.bitrate || 0) - (a.bitrate || 0));
  return mp4[0].url;
}

function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

function videosFromSyndication(data) {
  const pick = (t) =>
    (t?.mediaDetails || [])
      .filter((m) => (m.type === 'video' || m.type === 'animated_gif') && m.video_info?.variants)
      .map((m) => bestVariant(m.video_info.variants))
      .filter(Boolean);
  let urls = pick(data);
  if (!urls.length) urls = pick(data?.quoted_tweet);
  if (!urls.length && data?.video?.variants) {
    // formato alternativo: { video: { variants: [{ type, src }] } }
    const v = data.video.variants
      .filter((x) => x.type === 'video/mp4')
      .map((x) => ({ url: x.src, content_type: x.type }));
    const best = bestVariant(v);
    if (best) urls = [best];
  }
  return urls;
}

async function fetchFromSyndication(id) {
  const url = `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${syndicationToken(id)}`;
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`API de syndication respondeu ${res.status}`);
  const data = await res.json();
  return videosFromSyndication(data);
}

function sanitize(name) {
  return String(name).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 100);
}

async function handleDownload({ id, user, urls }) {
  let list = Array.isArray(urls) ? urls.filter(Boolean) : [];
  if (!list.length) list = await fetchFromSyndication(id);
  if (!list.length) throw new Error('Nenhum vídeo encontrado neste post');

  const base = `${sanitize(user || 'x')}_${id}`;
  await Promise.all(
    list.map((url, i) =>
      chrome.downloads.download({
        url,
        filename: `X Videos/${base}${list.length > 1 ? `_${i + 1}` : ''}.mp4`,
        conflictAction: 'uniquify',
        saveAs: false,
      })
    )
  );
  return list.length;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'xdl-download') return;
  handleDownload(msg)
    .then((count) => sendResponse({ ok: true, count }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // resposta assíncrona
});

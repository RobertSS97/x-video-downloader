// Roda no "MAIN world" da página: intercepta as respostas da API do X
// (GraphQL) e extrai as variantes de vídeo de cada post, enviando-as
// para o content script via window.postMessage.
(() => {
  if (window.__xdlInjected) return;
  window.__xdlInjected = true;

  const SOURCE = 'xdl-inject';
  const API_RE = /\/i\/api\/|\/graphql\/|api\.(x|twitter)\.com/;

  function extract(root) {
    const items = {};
    const seen = new Set();
    const stack = [root];

    const entry = (id) => (items[id] ||= { videos: [] });

    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== 'object' || seen.has(o)) continue;
      seen.add(o);

      if (Array.isArray(o)) {
        for (const x of o) stack.push(x);
        continue;
      }

      // Objeto de tweet (GraphQL): { rest_id, legacy: {...} }
      if (o.rest_id && o.legacy && typeof o.legacy === 'object' && !o.legacy.id_str) {
        o.legacy.id_str = o.rest_id;
      }

      // Objeto "legacy" de tweet: { id_str, extended_entities, ... }
      if (typeof o.id_str === 'string' && ('full_text' in o || 'extended_entities' in o || 'quoted_status_id_str' in o)) {
        const media = o.extended_entities?.media || [];
        const videos = media
          .filter((m) => (m.type === 'video' || m.type === 'animated_gif') && m.video_info?.variants?.length)
          .map((m) => m.video_info.variants);
        if (videos.length) entry(o.id_str).videos = videos;
        if (o.quoted_status_id_str) entry(o.id_str).quoted = o.quoted_status_id_str;
        const rt = o.retweeted_status_result?.result;
        const rtId = rt?.rest_id || rt?.tweet?.rest_id;
        if (rtId) entry(o.id_str).retweeted = rtId;
        const screenName = o.__xdlScreenName;
        if (screenName) entry(o.id_str).user = screenName;
      }

      for (const k in o) {
        const v = o[k];
        if (v && typeof v === 'object') stack.push(v);
      }
    }
    return items;
  }

  function handle(data) {
    try {
      const items = extract(data);
      if (Object.keys(items).length) {
        window.postMessage({ source: SOURCE, items }, location.origin);
      }
    } catch (_) { /* ignora */ }
  }

  // --- XMLHttpRequest ---
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__xdlUrl = String(url);
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__xdlUrl && API_RE.test(this.__xdlUrl)) {
      this.addEventListener('load', function () {
        try {
          let data;
          if (this.responseType === '' || this.responseType === 'text') data = JSON.parse(this.responseText);
          else if (this.responseType === 'json') data = this.response;
          if (data) handle(data);
        } catch (_) { /* resposta não-JSON */ }
      });
    }
    return origSend.apply(this, arguments);
  };

  // --- fetch ---
  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input?.url || String(input);
      if (API_RE.test(url)) {
        res.clone().json().then(handle).catch(() => {});
      }
    } catch (_) { /* ignora */ }
    return res;
  };
})();

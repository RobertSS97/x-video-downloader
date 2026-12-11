// Roda no "MAIN world" da página: lê os dados de posts que o X carrega
// e extrai as variantes de vídeo de cada post, enviando-as para o content
// script via window.postMessage.
//
// Fontes de dados:
//  1. Respostas da API (fetch/XHR para api.x.com/graphql, /i/api etc.),
//     usadas na navegação dentro do site e ao rolar a timeline.
//  2. Scripts embutidos no HTML na primeira carga da página (o X atual
//     usa TanStack Router: os resultados das consultas GraphQL vêm como
//     strings JSON dentro de <script data-tsr-stream-part>, que se
//     removem sozinhos depois de executar).
(() => {
  if (window.__xdlInjected) return;
  window.__xdlInjected = true;

  const SOURCE = 'xdl-inject';
  const API_RE = /\/i\/api\/|\/graphql\/|api\.(x|twitter)\.com/;
  const ID_RE = /^\d+$/;

  function videosOf(mediaList) {
    return (Array.isArray(mediaList) ? mediaList : [])
      .filter((m) => m && (m.type === 'video' || m.type === 'animated_gif') && m.video_info?.variants?.length)
      .map((m) => m.video_info.variants);
  }

  function idOfResult(r) {
    if (!r || typeof r !== 'object') return null;
    const t = r.result || r;
    const id = t.rest_id || t.tweet?.rest_id || r.rest_id;
    return typeof id === 'string' && ID_RE.test(id) ? id : null;
  }

  function extract(root) {
    const items = {};
    const seen = new Set();
    const stack = [root];

    const entry = (id) => (items[id] ||= { videos: [] });
    const addVideos = (id, videos) => {
      if (videos.length && !entry(id).videos.length) entry(id).videos = videos;
    };

    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== 'object' || seen.has(o)) continue;
      seen.add(o);

      if (Array.isArray(o)) {
        for (const x of o) stack.push(x);
        continue;
      }

      // Formato novo (2026): { rest_id, legacy: {...}, media_entities2: [...] }
      // Formato antigo:       { rest_id, legacy: { extended_entities: { media } } }
      const restId = typeof o.rest_id === 'string' && ID_RE.test(o.rest_id) ? o.rest_id : null;
      const isTweet =
        restId &&
        (o.__typename === 'Tweet' || 'media_entities2' in o || o.__isTweetResult || o.legacy?.conversation_id_str || o.legacy?.full_text !== undefined);
      if (isTweet) {
        addVideos(restId, videosOf(o.media_entities2));
        addVideos(restId, videosOf(o.legacy?.extended_entities?.media));
        addVideos(restId, videosOf(o.extended_entities?.media));

        const quoted = idOfResult(o.quoted_tweet_results) || idOfResult(o.quoted_status_result) || o.legacy?.quoted_status_id_str;
        if (quoted && quoted !== restId) entry(restId).quoted = quoted;

        const rt =
          idOfResult(o.retweeted_status_results) ||
          idOfResult(o.retweeted_status_result) ||
          idOfResult(o.legacy?.retweeted_status_result) ||
          idOfResult(o.legacy?.retweeted_status_results);
        if (rt && rt !== restId) entry(restId).retweeted = rt;
      } else if (
        typeof o.id_str === 'string' &&
        ID_RE.test(o.id_str) &&
        ('full_text' in o || 'extended_entities' in o || 'quoted_status_id_str' in o)
      ) {
        // Objeto de tweet da API REST v1.1: { id_str, extended_entities, ... }
        addVideos(o.id_str, videosOf(o.extended_entities?.media));
        if (o.quoted_status_id_str) entry(o.id_str).quoted = o.quoted_status_id_str;
        const rt = idOfResult(o.retweeted_status_result) || o.retweeted_status?.id_str;
        if (rt) entry(o.id_str).retweeted = rt;
      }

      for (const k in o) {
        const v = o[k];
        if (v && typeof v === 'object') stack.push(v);
      }
    }

    // Só envia entradas úteis.
    for (const id of Object.keys(items)) {
      const it = items[id];
      if (!it.videos.length && !it.quoted && !it.retweeted) delete items[id];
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

  // Tenta interpretar um texto como JSON; se não for, procura strings JSON
  // embutidas (formato serializado do TanStack/seroval).
  function handleText(text) {
    if (!text || text.indexOf('video_info') === -1) return;
    try {
      handle(JSON.parse(text));
      return;
    } catch (_) { /* não é JSON puro */ }
    handleEmbedded(text);
  }

  // Decodifica uma string literal JS (conteúdo entre aspas duplas).
  function unescapeJs(s) {
    return s.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, e) => {
      switch (e[0]) {
        case 'u': return String.fromCharCode(parseInt(e.slice(1), 16));
        case 'x': return String.fromCharCode(parseInt(e.slice(1), 16));
        case 'n': return '\n';
        case 'r': return '\r';
        case 't': return '\t';
        case 'b': return '\b';
        case 'f': return '\f';
        case 'v': return '\v';
        case '0': return '\0';
        default: return e; // \" \\ \/ \' etc.
      }
    });
  }

  const STR_RE = /"((?:[^"\\]|\\[\s\S])*)"/g;

  function handleEmbedded(code) {
    STR_RE.lastIndex = 0;
    let m;
    while ((m = STR_RE.exec(code))) {
      const raw = m[1];
      if (raw.length < 50 || raw.indexOf('video_info') === -1) continue;
      const s = unescapeJs(raw);
      const first = s.trimStart()[0];
      if (first !== '{' && first !== '[') continue;
      try {
        handle(JSON.parse(s));
      } catch (_) { /* não é JSON */ }
    }
  }

  // --- Scripts embutidos no HTML (primeira carga) ---
  function scanScript(node) {
    if (node.nodeName !== 'SCRIPT' || node.src || node.__xdlSeen) return;
    node.__xdlSeen = true;
    const text = node.textContent;
    if (text) handleText(text);
  }

  const scriptObserver = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeName === 'SCRIPT') scanScript(n);
        else if (n.querySelectorAll) n.querySelectorAll('script:not([src])').forEach(scanScript);
      }
    }
  });
  scriptObserver.observe(document, { childList: true, subtree: true });
  document.querySelectorAll('script:not([src])').forEach(scanScript);
  // Os scripts de dados só existem na carga inicial; depois disso não é
  // preciso continuar observando o documento inteiro.
  window.addEventListener('load', () => setTimeout(() => scriptObserver.disconnect(), 5000), { once: true });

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
          if (this.responseType === '' || this.responseType === 'text') handleText(this.responseText);
          else if (this.responseType === 'json' && this.response) handle(this.response);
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
        res.clone().text().then(handleText).catch(() => {});
      }
    } catch (_) { /* ignora */ }
    return res;
  };
})();

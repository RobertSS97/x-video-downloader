// Content script: insere o botão de download ao lado de "Salvar" e
// "Compartilhar" em posts que contêm vídeo, e dispara o download.
(() => {
  const BTN_ATTR = 'data-xdl-btn';
  const DOWNLOAD_ICON =
    'M12 16.41l5.7-5.7-1.41-1.42L13 12.59V3h-2v9.59l-3.3-3.3-1.41 1.42L12 16.41zM21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z';
  const CHECK_ICON = 'M9 20c-.264 0-.52-.104-.707-.293l-4.785-4.785 1.414-1.414L9 17.586 19.072 7.5l1.42 1.416L9.708 19.7c-.188.19-.442.3-.708.3z';
  const ERROR_ICON = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z';

  /** tweetId -> { videos: Array<variants[]>, quoted?, retweeted? } */
  const store = new Map();

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.data?.source !== 'xdl-inject') return;
    for (const [id, info] of Object.entries(ev.data.items || {})) {
      const prev = store.get(id) || { videos: [] };
      store.set(id, {
        videos: info.videos?.length ? info.videos : prev.videos,
        quoted: info.quoted || prev.quoted,
        retweeted: info.retweeted || prev.retweeted,
      });
    }
  });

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

  function urlsFromStore(id, depth = 0) {
    const info = store.get(id);
    if (!info || depth > 2) return [];
    const urls = info.videos.map(bestVariant).filter(Boolean);
    if (urls.length) return urls;
    if (info.quoted) {
      const q = urlsFromStore(info.quoted, depth + 1);
      if (q.length) return q;
    }
    if (info.retweeted) return urlsFromStore(info.retweeted, depth + 1);
    return [];
  }

  function tweetInfo(article) {
    const timeLink = article.querySelector('a[href*="/status/"] time')?.closest('a');
    let m = timeLink && /\/([^/]+)\/status\/(\d+)/.exec(timeLink.getAttribute('href'));
    if (!m) m = /\/([^/]+)\/status\/(\d+)/.exec(location.pathname);
    return m ? { user: m[1], id: m[2] } : null;
  }

  function hasVideo(article) {
    return !!article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"], video');
  }

  function setIcon(btn, path) {
    const p = btn.querySelector('svg path');
    if (p) p.setAttribute('d', path);
  }

  function setState(btn, state, title) {
    btn.classList.remove('xdl-loading', 'xdl-done', 'xdl-error');
    if (state) btn.classList.add(`xdl-${state}`);
    btn.title = title || 'Baixar vídeo (maior resolução)';
    setIcon(btn, state === 'done' ? CHECK_ICON : state === 'error' ? ERROR_ICON : DOWNLOAD_ICON);
  }

  function buildButton(template) {
    let wrapper;
    if (template) {
      wrapper = template.cloneNode(true);
      wrapper.querySelectorAll('[data-testid]').forEach((el) => el.removeAttribute('data-testid'));
      const svg = wrapper.querySelector('svg');
      if (svg) svg.innerHTML = `<g><path d="${DOWNLOAD_ICON}"></path></g>`;
    } else {
      wrapper = document.createElement('div');
      wrapper.innerHTML =
        `<button type="button" class="xdl-fallback"><svg viewBox="0 0 24 24" width="20" height="20"><g><path d="${DOWNLOAD_ICON}"></path></g></svg></button>`;
    }
    wrapper.setAttribute(BTN_ATTR, '');
    wrapper.classList.add('xdl-wrapper');
    const btn = wrapper.querySelector('button') || wrapper;
    btn.setAttribute('aria-label', 'Baixar vídeo');
    btn.classList.add('xdl-btn');
    setState(btn, null);
    return { wrapper, btn };
  }

  async function onClick(ev, article, btn) {
    ev.preventDefault();
    ev.stopPropagation();
    if (btn.classList.contains('xdl-loading')) return;

    const info = tweetInfo(article);
    if (!info) {
      setState(btn, 'error', 'Não foi possível identificar o post');
      return;
    }
    setState(btn, 'loading', 'Baixando...');
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'xdl-download',
        id: info.id,
        user: info.user,
        urls: urlsFromStore(info.id),
      });
      if (res?.ok) {
        setState(btn, 'done', `Download iniciado (${res.count} vídeo${res.count > 1 ? 's' : ''})`);
        setTimeout(() => setState(btn, null), 3000);
      } else {
        setState(btn, 'error', res?.error || 'Falha no download');
        setTimeout(() => setState(btn, null), 5000);
      }
    } catch (err) {
      setState(btn, 'error', String(err?.message || err));
      setTimeout(() => setState(btn, null), 5000);
    }
  }

  function processArticle(article) {
    if (article.querySelector(`[${BTN_ATTR}]`) || !hasVideo(article)) return;

    // Pega a barra de ações do próprio post (a última, para ignorar quotes).
    const groups = article.querySelectorAll('[role="group"]');
    const group = groups[groups.length - 1];
    if (!group) return;

    const bookmark = group.querySelector('[data-testid="bookmark"], [data-testid="removeBookmark"]');
    let container, template;
    if (bookmark) {
      template = bookmark.parentElement; // wrapper do botão "Salvar"
      container = template.parentElement; // contém "Salvar" e "Compartilhar"
    } else {
      const share = group.lastElementChild;
      template = share;
      container = group;
    }
    if (!container) return;

    const { wrapper, btn } = buildButton(template);
    btn.addEventListener('click', (ev) => onClick(ev, article, btn));
    container.appendChild(wrapper);
  }

  function scan() {
    document.querySelectorAll('article').forEach(processArticle);
  }

  let scheduled = false;
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      scan();
    });
  });

  function start() {
    observer.observe(document.body, { childList: true, subtree: true });
    scan();
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();

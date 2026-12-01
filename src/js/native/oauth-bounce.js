// Rede de segurança do login Google no APK: se um service worker antigo entregar o app (index.html)
// no endereço da página de retorno (oauth-callback.html), repassa o código ao APK via deep link
// em vez de abrir o PWA no navegador. Com o service worker atualizado isso nem chega a ser necessário.
(function () {
  try {
    if (!/\/oauth-callback\.html$/i.test(location.pathname)) return;
    const sp = new URLSearchParams(location.search || '');
    const hp = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    const out = new URLSearchParams();
    for (const k of ['code', 'state', 'error', 'error_description', 'scope']) {
      const v = sp.get(k) || hp.get(k);
      if (v) out.set(k, v);
    }
    if (!out.toString()) return;
    const qs = '?' + out.toString();
    const deepLink = 'br.com.ledgerly.pro://oauth2redirect' + qs;
    const intentUrl = 'intent://oauth2redirect' + qs + '#Intent;scheme=br.com.ledgerly.pro;package=br.com.ledgerly.pro;end';
    const target = /android/i.test(navigator.userAgent || '') ? intentUrl : deepLink;
    window.__ledgerlyOauthBounce = true;

    const cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#070b14;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center;padding:24px;';
    const box = document.createElement('div');
    const h = document.createElement('h1');
    h.textContent = 'Concluindo login com o Google...';
    h.style.cssText = 'font-size:1.1rem;margin:0 0 10px;color:#f8fafc;';
    const p = document.createElement('p');
    p.textContent = 'Retornando para o aplicativo Ledgerly Pro.';
    p.style.cssText = 'margin:0 0 18px;color:#94a3b8;font-size:.92rem;';
    const a = document.createElement('a');
    a.textContent = 'Abrir Ledgerly Pro';
    a.setAttribute('href', target);
    a.style.cssText = 'display:inline-block;background:#3b82f6;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:10px;font-size:.92rem;';
    box.append(h, p, a);
    cover.appendChild(box);
    document.body.appendChild(cover);
    location.replace(target);
  } catch (_) { /* segue o fluxo normal */ }
})();

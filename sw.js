/* ============================================================
   Service Worker

   アプリ本体（HTML・CSS・JS）だけをキャッシュします。
   電波が無くても起動でき、登録済みの場所を見られます。

   ■ 絶対にキャッシュしないもの
     ・Places API / Routes API への問い合わせ（古い結果を返すと事故のもと）
   他ドメインなので、origin が違えば素通しにするだけで済みます。

   ■ 直したのに反映されないときは CACHE の版を上げてください。
   ============================================================ */
const CACHE = 'tabetora-v11';
const V = 11;

const SHELL = [
  './',
  './index.html',
  `./css/style.css?v=${V}`,
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  `./js/01-utils.js?v=${V}`,
  `./js/02-storage.js?v=${V}`,
  `./js/03-places.js?v=${V}`,
  `./js/04-share.js?v=${V}`,
  `./js/05-ui.js?v=${V}`,
  `./js/06-gourmet.js?v=${V}`,
  `./js/07-routes.js?v=${V}`,
  `./js/08-suggest.js?v=${V}`,
  `./js/09-boot.js?v=${V}`,
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(SHELL.map(u =>
        fetch(u, { cache: 'reload' }).then(res => res.ok ? c.put(u, res) : null).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;

  const url = new URL(req.url);
  if(url.origin !== self.location.origin) return;   // Places API は素通し

  /* 共有シートから開かれたとき（?title=...&text=...&url=...）は、
     キャッシュしてある入口をそのまま返す */
  if((url.searchParams.has('title') || url.searchParams.has('text') || url.searchParams.has('url'))
     && url.pathname === self.location.pathname.replace(/sw\.js$/, '')){
    e.respondWith(caches.match('./index.html').then(r => r || fetch(req)));
    return;
  }

  /* stale-while-revalidate: 表示はキャッシュ優先で即返しつつ、裏で更新する */
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req);
    const network = fetch(req).then(res => {
      if(res && res.ok) c.put(req, res.clone());
      return res;
    }).catch(() => null);
    return hit || (await network) || (await caches.match('./index.html'));
  })());
});

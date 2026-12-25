// 个人工作台 Service Worker：应用外壳缓存优先，启动秒开；数据仍走云端
const CACHE_NAME = 'workspace-shell-v5';
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css?v=5',
  './css/tailwind.css?v=5',
  './js/app.js?v=5',
  './js/vendor/supabase.min.js?v=5',
  './fonts/press-start-2p.ttf',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(SHELL_FILES.map(f => {
        // cache: 'reload' 绕过浏览器 HTTP 缓存，确保新版本外壳一次到位
        const req = new Request(new URL(f, self.registration.scope), { cache: 'reload' });
        return fetch(req).then(res => {
          if (res && res.ok) return cache.put(f, res);
        });
      })))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 非同源请求（Supabase 接口）直接走网络，不缓存
  if (url.origin !== self.location.origin) return;

  // 页面导航：缓存优先秒开，后台静默更新缓存，离线也可打开
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match('./')) || (await cache.match('./index.html'));
      const network = fetch(req).then(res => {
        if (res && res.ok) {
          cache.put(req, res.clone()).catch(() => {});
          cache.put('./index.html', res.clone()).catch(() => {});
        }
        return res;
      });
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      try {
        return await network;
      } catch (e) {
        return (await cache.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // 同源静态资源：缓存优先；新版本通过 SW 版本号和资源 ?v= 更新
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    } catch (e) {
      return cached || Response.error();
    }
  })());
});

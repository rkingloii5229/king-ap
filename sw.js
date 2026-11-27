// ປ່ຽນເລກນີ້ທຸກຄັ້ງທີ່ອັບໂຫຼດ index.html ໃໝ່ ເພື່ອໃຫ້ໂທລະສັບໂຫຼດເວີຊັນໃໝ່
const VERSION = 'king-ap-v4';
const SHELL = ['./', './index.html', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const font = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com' || url.host === 'telegram.org';
  if (url.origin !== location.origin && !font) return;
  // ໃຊ້ຂອງໃນເຄື່ອງກ່ອນ (ໄວ ແລະ ໃຊ້ offline ໄດ້), ແລ້ວອັບເດດຢູ່ເບື້ອງຫຼັງ
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});

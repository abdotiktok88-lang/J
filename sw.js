// ===== كاش التطبيق (مرحلة إصلاح 1) =====
// HTML: network-first (تحديثات فورية + نسخة احتياطية أوفلاين)
// الأصول الثابتة: stale-while-revalidate (فتح سريع + تحديث في الخلفية)
// عند تغيير الكود ارفع رقم CACHE_VERSION حتى يُنظَّف الكاش القديم عند التفعيل.
const CACHE_VERSION = 'fs28-cache-v4';
const CORE_ASSETS = [
  './',
  './index.html',
  './style.css?v=3.0.3',
  './part1.js?v=3.0.3',
  './part2.js?v=3.0.3',
  './champions.js?v=3.0.3',
  './exam_schedule.js?v=3.0.3',
  './unified_pdf_btn.js?v=3.0.3',
  './stars.js?v=3.0.3',
  './daily_challenge.js?v=3.0.3',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './my-photo.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(url) {
  return /\.(?:js|css|png|jpe?g|webp|gif|svg|ico|ttf|woff2?|json)$/i.test(url.pathname);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  // لا نتدخل في Firebase Auth/Database ولا في ملفات كبيرة (PDF/صوت)
  if (/firebaseio\.com$|googleapis\.com$/.test(url.hostname) && url.hostname !== 'fonts.googleapis.com') return;
  if (/\.(?:pdf|mp3|mp4)$/i.test(url.pathname)) return;

  const sameOrigin = url.origin === self.location.origin;
  const isNavigation = req.mode === 'navigate' || (sameOrigin && /\.html?$/i.test(url.pathname));

  if (isNavigation) {
    // network-first للـHTML حتى تصل التحديثات فورًا
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // كاش فقط لأصول نفس الدومين وخطوط جوجل (CORS). سكربتات CDN الخارجية لا تُكاش:
  // تخزينها كـopaque يكسر تنفيذها عند إعادة التحميل (firebase is not defined).
  if ((sameOrigin && isStaticAsset(url)) || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    // stale-while-revalidate
    e.respondWith(
      caches.open(CACHE_VERSION).then((cache) =>
        cache.match(req).then((cached) => {
          const network = fetch(req)
            .then((res) => {
              if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
              return res;
            })
            .catch(() => cached);
          return cached || network;
        })
      )
    );
  }
});

// استيراد مكتبات Firebase Messaging للعمل في الخلفية
// معزول في try/catch: لو فشل CDN الإشعارات، الكاش يفضل شغال
try {
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

firebase.initializeApp({
    apiKey: "AIzaSyAt-e7RSQ_nGWDARMuktaVOY5_mCXCKVmQ",
    authDomain: "foodscienceapp.firebaseapp.com",
    projectId: "foodscienceapp",
    storageBucket: "foodscienceapp.firebasestorage.app",
    messagingSenderId: "713983239462",
    appId: "1:713983239462:web:0c70ceb39a1c3a1be58de7"
});

const messaging = firebase.messaging();

// استقبال الإشعارات والتطبيق مقفول وإظهارها كبانر عائم (Heads-Up)
messaging.onBackgroundMessage((payload) => {
    const title = (payload.notification && payload.notification.title) || (payload.data && payload.data.title) || 'تطبيق علوم الأغذية 🎓';
    const body = (payload.notification && payload.notification.body) || (payload.data && payload.data.body) || 'لديك إشعار جديد ومهم!';
    const targetUrl = (payload.data && payload.data.url) || './';

    const options = {
        body: body,
        icon: 'https://img.icons8.com/fluency/96/graduation-cap.png',
        badge: 'https://img.icons8.com/fluency/96/graduation-cap.png',
        dir: 'rtl',
        lang: 'ar',
        vibrate: [300, 120, 300, 120, 300],
        requireInteraction: true,
        renotify: true,
        tag: (payload.data && payload.data.tag) || ('alert-' + Date.now()),
        data: {
            ...(payload.data || {}),
            url: targetUrl
        }
    };

    return self.registration.showNotification(title, options);
});
} catch (e) { /* FCM غير متاح حاليًا؛ كاش التطبيق يعمل بدونه */ }

// فتح التطبيق (أو الرابط المرفق) عند الضغط على الإشعار
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let target = self.registration.scope;
  if (data.url && /^https?:\/\//i.test(data.url)) target = data.url;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c && target === self.registration.scope) return c.focus();
      }
      return clients.openWindow(target);
    })
  );
});

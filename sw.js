self.addEventListener('install', (e) => {
  self.skipWaiting();
});
self.addEventListener('fetch', (e) => {
  // لا نقوم بالكاش هنا حالياً لمنع تعارض فايربيز، هذا الملف وظيفته تفعيل زر التثبيت فقط.
});

// استيراد مكتبات Firebase Messaging للعمل في الخلفية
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

importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCy3sDfHWKrZXrNSC4XDPZtC_ADAKpS1xo",
  authDomain: "asiku-push.firebaseapp.com",
  projectId: "asiku-push",
  storageBucket: "asiku-push.firebasestorage.app",
  messagingSenderId: "454204261774",
  appId: "1:454204261774:web:fedbbb76c76f22884090df"
});

const messaging = firebase.messaging();

// Menangani notifikasi saat aplikasi ditutup / berjalan di latar belakang HP
messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'Pengingat ASI-Ku 🍼';
  const options = {
    body: payload.notification?.body || 'Cek stok ASI atau jadwal pumping Bunda sekarang.',
    icon: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'><rect width='128' height='128' rx='28' fill='%23FF7597'/><circle cx='64' cy='64' r='46' fill='%23FFFDF9'/><rect x='48' y='40' width='32' height='54' rx='10' fill='%23A2D2FF'/></svg>",
    badge: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'><circle cx='64' cy='64' r='60' fill='%23FF7597'/></svg>",
    vibrate: [200, 100, 200],
    data: { url: payload.fcmOptions?.link || './index.html' }
  };

  return self.registration.showNotification(title, options);
});

// Buka aplikasi saat notifikasi diklik
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./index.html');
    })
  );
});

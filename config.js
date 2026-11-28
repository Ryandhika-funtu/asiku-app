/**
 * KONFIGURASI TERPUSAT ASI-KU
 * File ini juga dapat di-generate ulang otomatis melalui menu "Clone Klien" di dalam aplikasi (Login PIN Admin).
 */
const APP_CONFIG = {
  // Identitas & Branding
  appName: "ASI-Ku",
  tagline: "Catatan Stok & Jadwal Pumping Bunda",
  momName: "Bunda Ratna",
  babyName: "Si Kecil",
  
  // Koneksi Backend Google Apps Script
  gasWebAppUrl: "https://script.google.com/macros/s/AKfycby-mSGghFNO-z4HYI4lNh6sUIbPS_hVnnToIcglvt5wq8GduiIVOBA68U9Aq74NTJrU3A/exec",
  
  // Konfigurasi Firebase Web App
  firebaseConfig: {
    apiKey: "AIzaSyCy3sDfHWKrZXrNSC4XDPZtC_ADAKpS1xo",
    authDomain: "asiku-push.firebaseapp.com",
    projectId: "asiku-push",
    storageBucket: "asiku-push.firebasestorage.app",
    messagingSenderId: "454204261774",
    appId: "1:454204261774:web:fedbbb76c76f22884090df"
  },
  
  // Web Push Certificate (VAPID Key)
  vapidKey: "BLM_YtJzWpI6PcyjvdMepCK6mQ0k8idpkM_XDYFBR9udlewZpAFzmgHb9wgHWtSygYWGJk77tQ1r6SLbx-uOdak",
  
  // Tema Warna
  theme: {
    primary: "#FF7597",      // Soft Rose Pink
    secondary: "#6BCB9F",    // Baby Mint
    accent: "#FFB347",       // Warm Apricot
    bgMain: "#FFFDF9"        // Warm Milk Cream
  }
};

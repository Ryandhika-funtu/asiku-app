/**
 * ASI-Ku Frontend Application Logic
 */

let state = {
  pin: localStorage.getItem('asiku_pin') || '',
  role: localStorage.getItem('asiku_role') || 'user',
  settings: {},
  stok: [],
  pumping: [],
  filterLokasi: 'ALL',
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  timerSeconds: 0,
  timerInterval: null,
  pumpSide: 'Kiri & Kanan',
  chartInstance: null
};

let messaging = null;

// ==========================================
// 1. INITIALIZATION & PWA / iOS DETECTION
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('login-app-title').textContent = APP_CONFIG.appName;
  document.getElementById('header-app-name').textContent = APP_CONFIG.appName;
  document.getElementById('header-greeting').textContent = `Halo, ${APP_CONFIG.momName} 💕`;

  setDefaultDateTimeInputs();
  initFirebasePush();
  checkIosInstallPrompt();

  if (state.pin) {
    verifyAndLoad(state.pin, true);
  }
});

function setDefaultDateTimeInputs() {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toTimeString().slice(0, 5);
  ['pump-date', 'add-tgl'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = dateStr;
  });
  ['pump-time', 'add-jam'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = timeStr;
  });
}

function checkIosInstallPrompt() {
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isIos && !isStandalone) {
    document.getElementById('ios-install-banner').classList.remove('hidden');
  }
}

// ==========================================
// 2. API HELPER (ANTI-CORS TEXT/PLAIN POST)
// ==========================================
async function callGasApi(action, payload = {}, customPin = null) {
  const body = JSON.stringify({
    action: action,
    pin: customPin || state.pin,
    payload: payload
  });

  const response = await fetch(APP_CONFIG.gasWebAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: body
  });

  return await response.json();
}

// ==========================================
// 3. AUTHENTICATION (PIN USER & ADMIN)
// ==========================================
async function handleLogin() {
  const inputPin = document.getElementById('pin-input').value.trim();
  if (!inputPin) {
    showToast('Masukkan PIN terlebih dahulu ya Bunda', 'error');
    return;
  }
  await verifyAndLoad(inputPin, false);
}

async function verifyAndLoad(pin, isSilent) {
  showLoading(true, 'Memeriksa PIN...');
  try {
    const res = await callGasApi('verifyPin', {}, pin);
    if (res.status === 'success') {
      state.pin = pin;
      state.role = res.role;
      localStorage.setItem('asiku_pin', pin);
      localStorage.setItem('asiku_role', res.role);

      document.getElementById('pin-screen').classList.add('hidden');
      document.getElementById('main-app').classList.remove('hidden');

      if (state.role === 'admin') {
        document.getElementById('role-badge').classList.remove('hidden');
        document.getElementById('admin-clone-panel').classList.remove('hidden');
      }

      await refreshDashboard();
      syncFcmTokenSilently();
    } else {
      localStorage.removeItem('asiku_pin');
      if (!isSilent) showToast(res.message || 'PIN salah', 'error');
    }
  } catch (err) {
    showToast('Gagal terhubung ke server: ' + err.message, 'error');
  } finally {
    showLoading(false);
  }
}

function logoutApp() {
  localStorage.removeItem('asiku_pin');
  localStorage.removeItem('asiku_role');
  location.reload();
}

// ==========================================
// 4. DASHBOARD & FIFO STOCK MANAGEMENT
// ==========================================
async function refreshDashboard() {
  showLoading(true, 'Menyinkronkan stok ASI...');
  try {
    const res = await callGasApi('getDashboard');
    if (res.status === 'success') {
      state.settings = res.settings || {};
      state.stok = res.stok || [];
      state.pumping = res.pumping || [];

      if (state.settings.mom_name) {
        document.getElementById('header-greeting').textContent = `Halo, ${state.settings.mom_name} 💕`;
      }

      populateSettingsForm();
      renderSummaryCards();
      renderStockList();
      renderPumpingHistory();
      updateNextPumpingCountdown();
      renderAnalyticsChart();
      renderCalendar();
    } else {
      showToast(res.message || 'Gagal memuat data', 'error');
    }
  } catch (err) {
    showToast('Koneksi bermasalah: ' + err.message, 'error');
  } finally {
    showLoading(false);
  }
}

function getDaysUntilExpiry(expDateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const parts = expDateStr.split('-');
  const exp = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  exp.setHours(0, 0, 0, 0);
  return Math.round((exp - today) / (1000 * 60 * 60 * 24));
}

function renderSummaryCards() {
  const activeStock = state.stok.filter(s => s.status === 'Tersedia');
  let totalMl = 0, chillerMl = 0, chillerBags = 0, freezerMl = 0, freezerBags = 0;

  activeStock.forEach(item => {
    totalMl += item.volume_ml;
    if (item.lokasi === 'Chiller') {
      chillerMl += item.volume_ml;
      chillerBags++;
    } else {
      freezerMl += item.volume_ml;
      freezerBags++;
    }
  });

  document.getElementById('stat-total-ml').textContent = `${totalMl.toLocaleString('id-ID')} ml`;
  document.getElementById('stat-total-bags').textContent = `${activeStock.length} kantong`;
  document.getElementById('stat-chiller-ml').textContent = `${chillerMl.toLocaleString('id-ID')} ml`;
  document.getElementById('stat-chiller-bags').textContent = `${chillerBags} kantong`;
  document.getElementById('stat-freezer-ml').textContent = `${freezerMl.toLocaleString('id-ID')} ml`;
  document.getElementById('stat-freezer-bags').textContent = `${freezerBags} kantong`;
}

function setFilterLokasi(filter) {
  state.filterLokasi = filter;
  document.querySelectorAll('.filter-chip').forEach(btn => {
    if (btn.dataset.filter === filter) {
      btn.className = 'filter-chip px-3.5 py-1.5 rounded-full text-xs font-semibold bg-navyDark text-white whitespace-nowrap';
    } else {
      btn.className = 'filter-chip px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white border border-slate-200 text-slate-600 whitespace-nowrap';
    }
  });
  renderStockList();
}

function renderStockList() {
  const container = document.getElementById('stock-list-container');
  let list = state.stok.filter(s => s.status === 'Tersedia');

  if (state.filterLokasi === 'Chiller') {
    list = list.filter(s => s.lokasi === 'Chiller');
  } else if (state.filterLokasi === 'Freezer') {
    list = list.filter(s => s.lokasi !== 'Chiller');
  } else if (state.filterLokasi === 'EXPIRING') {
    list = list.filter(s => getDaysUntilExpiry(s.tanggal_expired) <= 3);
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="card-soft rounded-3xl p-8 text-center">
        <p class="text-3xl mb-2">🍼</p>
        <p class="font-display text-sm font-bold text-navyDark">Belum ada stok ASI di kategori ini</p>
        <p class="text-xs text-slate-400 mt-1">Tekan tombol "+ Tambah Stok" untuk mencatat hasil perah</p>
      </div>`;
    return;
  }

  container.innerHTML = list.map((item, idx) => {
    const diff = getDaysUntilExpiry(item.tanggal_expired);
    let badgeClass = 'bg-mintLight text-emerald-800';
    let badgeText = `Aman (${diff} hari lagi)`;
    let borderClass = 'border-[#F3E8EE]';

    if (diff < 0) {
      badgeClass = 'bg-rose-100 text-rose-800';
      badgeText = `Expired (${Math.abs(diff)} hari lalu)`;
      borderClass = 'border-rose-300';
    } else if (diff === 0) {
      badgeClass = 'bg-rose-500 text-white';
      badgeText = '⚠️ Expired Hari Ini!';
      borderClass = 'border-rose-400';
    } else if (diff === 1) {
      badgeClass = 'bg-amber-400 text-navyDark';
      badgeText = '⏰ Expired Besok (H-1)';
      borderClass = 'border-amber-300';
    } else if (diff <= 3) {
      badgeClass = 'bg-peachLight text-amber-800';
      badgeText = `Segera Pakai (${diff} hari lagi)`;
    }

    const fifoTag = idx === 0
      ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blush text-white">★ PAKAI DULUAN (FIFO)</span>`
      : '';

    const moveToFreezerBtn = item.lokasi === 'Chiller'
      ? `<button onclick="moveToFreezer('${item.id}')" class="btn-bouncy px-2.5 py-1.5 rounded-xl bg-skyLight text-sky-800 text-[11px] font-semibold">🧊 Pindah Freezer</button>`
      : '';

    return `
      <div class="card-soft rounded-3xl p-4 ${borderClass}">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-1.5 mb-1">
              ${fifoTag}
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-md ${badgeClass}">${badgeText}</span>
            </div>
            <h4 class="font-display text-lg font-bold text-navyDark">${item.volume_ml} ml <span class="text-xs font-sans font-semibold text-slate-500">• ${item.lokasi}</span></h4>
            <p class="text-xs text-slate-500 mt-0.5">Perah: <b>${formatDisplayDate(item.tanggal_perah)}</b> (${item.jam_perah}) • Exp: <b>${formatDisplayDate(item.tanggal_expired)}</b></p>
            ${item.catatan ? `<p class="text-[11px] text-slate-400 italic mt-1">"${item.catatan}"</p>` : ''}
          </div>
        </div>
        <div class="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-slate-100">
          ${moveToFreezerBtn}
          <button onclick="markStockUsed('${item.id}', 'Dibuang')" class="btn-bouncy px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-semibold">Buang</button>
          <button onclick="markStockUsed('${item.id}', 'Terpakai')" class="btn-bouncy px-3.5 py-1.5 rounded-xl bg-mint text-white text-[11px] font-bold shadow-xs">✓ Diminumkan</button>
        </div>
      </div>`;
  }).join('');
}

function openAddStockModal() {
  setDefaultDateTimeInputs();
  document.getElementById('add-vol').value = '';
  document.getElementById('add-note').value = '';
  document.getElementById('modal-add-stock').classList.remove('hidden');
  document.getElementById('modal-add-stock').classList.add('flex');
}

function closeAddStockModal() {
  document.getElementById('modal-add-stock').classList.add('hidden');
  document.getElementById('modal-add-stock').classList.remove('flex');
}

async function submitNewStock() {
  const vol = Number(document.getElementById('add-vol').value);
  if (!vol || vol <= 0) {
    showToast('Masukkan volume ASI (ml) yang valid', 'error');
    return;
  }

  closeAddStockModal();
  showLoading(true, 'Menyimpan kantong ASI...');
  try {
    const res = await callGasApi('addStock', {
      tanggal_perah: document.getElementById('add-tgl').value,
      jam_perah: document.getElementById('add-jam').value,
      volume_ml: vol,
      lokasi: document.getElementById('add-loc').value,
      catatan: document.getElementById('add-note').value
    });
    if (res.status === 'success') {
      showToast('Stok ASI berhasil ditambahkan! 🍼', 'success');
      await refreshDashboard();
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

async function markStockUsed(id, newStatus) {
  showLoading(true, 'Memperbarui status stok...');
  try {
    const res = await callGasApi('updateStockStatus', { id: id, status: newStatus });
    if (res.status === 'success') {
      showToast(newStatus === 'Terpakai' ? 'Alhamdulillah, ASI sudah diminumkan 💕' : 'Stok ditandai dibuang', 'success');
      await refreshDashboard();
    }
  } finally {
    showLoading(false);
  }
}

async function moveToFreezer(id) {
  showLoading(true, 'Memindahkan ke Freezer 2 Pintu...');
  try {
    const res = await callGasApi('moveStockLocation', { id: id, lokasi_baru: 'Freezer 2P' });
    if (res.status === 'success') {
      showToast(`Dipindah ke Freezer! Expired baru: ${formatDisplayDate(res.tanggal_expired)}`, 'success');
      await refreshDashboard();
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 5. PUMPING TIMER & SCHEDULE COUNTDOWN
// ==========================================
function selectPumpSide(side) {
  state.pumpSide = side;
  document.querySelectorAll('.pump-side-btn').forEach(btn => {
    if (btn.textContent.includes(side.split(' ')[0])) {
      btn.className = 'pump-side-btn py-2 rounded-xl bg-white text-navyDark shadow-sm';
    } else {
      btn.className = 'pump-side-btn py-2 rounded-xl text-slate-500';
    }
  });
  const guide = document.getElementById('power-pump-guide');
  if (side === 'Power Pumping') guide.classList.remove('hidden');
  else guide.classList.add('hidden');
}

function toggleTimer() {
  const btn = document.getElementById('btn-timer-toggle');
  const statusText = document.getElementById('timer-status-text');

  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    btn.textContent = '▶ Lanjutkan';
    btn.classList.replace('bg-amber-500', 'bg-blush');
    statusText.textContent = 'Timer dijeda';
    const mins = Math.max(1, Math.round(state.timerSeconds / 60));
    document.getElementById('pump-duration').value = mins;
  } else {
    state.timerInterval = setInterval(() => {
      state.timerSeconds++;
      const m = String(Math.floor(state.timerSeconds / 60)).padStart(2, '0');
      const s = String(state.timerSeconds % 60).padStart(2, '0');
      document.getElementById('timer-display').textContent = `${m}:${s}`;
    }, 1000);
    btn.textContent = '⏸ Jeda Timer';
    btn.classList.replace('bg-blush', 'bg-amber-500');
    statusText.textContent = `Sedang pumping (${state.pumpSide})... Semangat Bunda!`;
  }
}

function resetTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  state.timerSeconds = 0;
  document.getElementById('timer-display').textContent = '00:00';
  document.getElementById('btn-timer-toggle').textContent = '▶ Mulai Pumping';
  document.getElementById('timer-status-text').textContent = 'Tekan Mulai saat siap memompa';
}

async function savePumpingSession() {
  const vol = Number(document.getElementById('pump-volume').value || 0);
  const dur = Number(document.getElementById('pump-duration').value || 15);
  const autoStock = document.getElementById('pump-auto-stock').checked;

  showLoading(true, 'Menyimpan sesi pumping...');
  try {
    const res = await callGasApi('addPumping', {
      tanggal: document.getElementById('pump-date').value,
      jam_mulai: document.getElementById('pump-time').value,
      durasi_menit: dur,
      sisi: state.pumpSide,
      total_ml: vol,
      lokasi_simpan: document.getElementById('pump-location').value,
      simpan_ke_stok: autoStock
    });
    if (res.status === 'success') {
      resetTimer();
      document.getElementById('pump-volume').value = '';
      showToast('Sesi pumping tersimpan! Pengingat berikutnya dijadwalkan ⏰', 'success');
      await refreshDashboard();
      switchTab('home');
    }
  } finally {
    showLoading(false);
  }
}

function renderPumpingHistory() {
  const container = document.getElementById('pumping-history-list');
  if (state.pumping.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 text-center py-4">Belum ada riwayat sesi pumping.</p>`;
    return;
  }
  container.innerHTML = state.pumping.slice(0, 10).map(p => `
    <div class="card-soft rounded-2xl p-3 flex items-center justify-between text-xs">
      <div>
        <p class="font-bold text-navyDark">${formatDisplayDate(p.tanggal)} • ${p.jam_mulai}</p>
        <p class="text-slate-500">${p.sisi} (${p.durasi_menit} menit) → ${p.lokasi_simpan}</p>
      </div>
      <span class="font-display text-sm font-bold text-blush bg-blushLight px-3 py-1 rounded-xl">${p.total_ml} ml</span>
    </div>
  `).join('');
}

function updateNextPumpingCountdown() {
  const elCount = document.getElementById('next-pump-countdown');
  const elLast = document.getElementById('last-pump-info');
  if (!state.pumping || state.pumping.length === 0) return;

  const latest = state.pumping[0];
  const intervalHrs = Number(state.settings.interval_pumping_jam || 3);
  const nextEpoch = latest.timestamp_selesai + (intervalHrs * 3600 * 1000);
  const nextDate = new Date(nextEpoch);
  const jamTarget = nextDate.toTimeString().slice(0, 5);

  const diffMins = Math.round((nextEpoch - Date.now()) / 60000);
  elLast.textContent = `Terakhir: ${latest.jam_mulai} (${latest.total_ml} ml)`;

  if (diffMins <= 0) {
    elCount.textContent = `Sekarang! (Pukul ${jamTarget})`;
    elCount.classList.add('text-blush');
  } else {
    const h = Math.floor(diffMins / 60);
    const m = diffMins % 60;
    elCount.textContent = `Pukul ${jamTarget} (${h > 0 ? h + 'j ' : ''}${m}m lagi)`;
    elCount.classList.remove('text-blush');
  }
}

// ==========================================
// 6. ANALYTICS CHART & INTERACTIVE CALENDAR
// ==========================================
function renderAnalyticsChart() {
  const ctx = document.getElementById('productionChart');
  if (!ctx) return;

  const labels = [];
  const totals = [];
  let sum7Days = 0;

  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().split('T')[0];
    labels.push(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }));

    const daySum = state.pumping
      .filter(p => p.tanggal === iso)
      .reduce((acc, cur) => acc + cur.total_ml, 0);
    totals.push(daySum);
    sum7Days += daySum;
  }

  document.getElementById('avg-daily-ml').textContent = `Rata-rata: ${Math.round(sum7Days / 7)} ml/hari`;

  if (state.chartInstance) state.chartInstance.destroy();
  state.chartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        label: 'Volume (ml)',
        data: totals,
        backgroundColor: '#FF7597',
        borderRadius: 10
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#F3E8EE' } },
        x: { grid: { display: false } }
      }
    }
  });
}

function changeCalMonth(delta) {
  state.calMonth += delta;
  if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; }
  if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; }
  renderCalendar();
}

function renderCalendar() {
  const grid = document.getElementById('calendar-grid');
  const title = document.getElementById('cal-month-title');
  const firstDay = new Date(state.calYear, state.calMonth, 1);
  const lastDay = new Date(state.calYear, state.calMonth + 1, 0);

  title.textContent = firstDay.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

  let cells = '';
  for (let i = 0; i < firstDay.getDay(); i++) {
    cells += `<div></div>`;
  }

  for (let d = 1; d <= lastDay.getDate(); d++) {
    const iso = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const hasPump = state.pumping.some(p => p.tanggal === iso);
    const hasExp = state.stok.some(s => s.status === 'Tersedia' && s.tanggal_expired === iso);

    cells += `
      <button onclick="showCalDayDetail('${iso}')" class="p-2 rounded-xl border border-slate-100 hover:bg-blushLight/40 flex flex-col items-center">
        <span class="text-xs font-bold text-navyDark">${d}</span>
        <div class="flex gap-1 mt-1 h-1.5">
          ${hasPump ? '<span class="w-1.5 h-1.5 rounded-full bg-mint"></span>' : ''}
          ${hasExp ? '<span class="w-1.5 h-1.5 rounded-full bg-blush"></span>' : ''}
        </div>
      </button>`;
  }
  grid.innerHTML = cells;
}

function showCalDayDetail(isoDate) {
  const detailBox = document.getElementById('calendar-day-detail');
  const pumps = state.pumping.filter(p => p.tanggal === isoDate);
  const exps = state.stok.filter(s => s.status === 'Tersedia' && s.tanggal_expired === isoDate);

  const totalPumpMl = pumps.reduce((a, b) => a + b.total_ml, 0);
  detailBox.classList.remove('hidden');
  detailBox.innerHTML = `
    <p class="font-bold text-navyDark mb-1">📅 Tanggal ${formatDisplayDate(isoDate)}</p>
    <p>• Pumping: <b>${pumps.length} sesi</b> (Total ${totalPumpMl} ml)</p>
    <p>• Stok Expired: <b>${exps.length} kantong</b></p>
  `;
}

// ==========================================
// 7. FIREBASE CLOUD MESSAGING (PUSH NOTIF)
// ==========================================
function initFirebasePush() {
  try {
    firebase.initializeApp(APP_CONFIG.firebaseConfig);
    messaging = firebase.messaging();

    messaging.onMessage((payload) => {
      showToast(`${payload.notification.title}: ${payload.notification.body}`, 'success');
    });

    updateNotifStatusBadge();
  } catch (e) {
    console.warn('Firebase init warning:', e);
  }
}

function updateNotifStatusBadge() {
  const dot = document.getElementById('notif-dot');
  const desc = document.getElementById('notif-status-desc');
  if (!('Notification' in window)) {
    desc.textContent = 'Browser ini tidak mendukung notifikasi web.';
    return;
  }
  if (Notification.permission === 'granted') {
    dot.classList.replace('bg-red-500', 'bg-mint');
    desc.textContent = 'Aktif! Pengingat stok & jadwal pumping akan masuk ke HP ini.';
  } else {
    desc.textContent = 'Belum aktif. Tekan tombol Aktifkan untuk menerima pengingat.';
  }
}

async function requestNotificationPermission() {
  if (!messaging) {
    showToast('Firebase belum siap', 'error');
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    updateNotifStatusBadge();
    if (permission === 'granted') {
      await syncFcmTokenSilently(true);
    } else {
      showToast('Izin notifikasi ditolak oleh browser/HP', 'error');
    }
  } catch (err) {
    showToast('Pastikan aplikasi dibuka dari Home Screen (untuk iPhone): ' + err.message, 'error');
  }
}

async function syncFcmTokenSilently(showFeedback = false) {
  if (!messaging || Notification.permission !== 'granted') return;
  try {
    const swReg = await navigator.serviceWorker.register('./firebase-messaging-sw.js');
    const token = await messaging.getToken({
      vapidKey: APP_CONFIG.vapidKey,
      serviceWorkerRegistration: swReg
    });

    if (token) {
      let deviceId = localStorage.getItem('asiku_device_id');
      if (!deviceId) {
        deviceId = 'DEV-' + Math.random().toString(36).substring(2, 10);
        localStorage.setItem('asiku_device_id', deviceId);
      }

      await callGasApi('saveToken', {
        device_id: deviceId,
        device_name: navigator.platform || 'HP Bunda',
        fcm_token: token
      });

      if (showFeedback) showToast('Notifikasi HP berhasil diaktifkan! 🔔', 'success');
    }
  } catch (err) {
    if (showFeedback) showToast('Gagal mendaftarkan token HP: ' + err.message, 'error');
  }
}

async function sendTestNotification() {
  showLoading(true, 'Mengirim tes notifikasi...');
  try {
    const res = await callGasApi('testNotif');
    if (res.status === 'success') {
      showToast(`Terkirim ke ${res.sentCount} perangkat terdaftar!`, 'success');
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 8. SETTINGS & ADMIN CLONE WIZARD
// ==========================================
function populateSettingsForm() {
  const s = state.settings;
  document.getElementById('set-chiller').value = s.durasi_chiller_hari || 4;
  document.getElementById('set-f1p').value = s.durasi_freezer1p_hari || 14;
  document.getElementById('set-f2p').value = s.durasi_freezer2p_hari || 90;
  document.getElementById('set-deep').value = s.durasi_deepfreezer_hari || 180;
  document.getElementById('set-interval').value = s.interval_pumping_jam || 3;
  document.getElementById('set-user-pin').value = s.user_pin || '1234';
}

async function saveAppSettings() {
  showLoading(true, 'Menyimpan pengaturan...');
  try {
    const res = await callGasApi('updateSettings', {
      durasi_chiller_hari: Number(document.getElementById('set-chiller').value),
      durasi_freezer1p_hari: Number(document.getElementById('set-f1p').value),
      durasi_freezer2p_hari: Number(document.getElementById('set-f2p').value),
      durasi_deepfreezer_hari: Number(document.getElementById('set-deep').value),
      interval_pumping_jam: Number(document.getElementById('set-interval').value),
      user_pin: document.getElementById('set-user-pin').value.trim()
    });
    if (res.status === 'success') {
      showToast('Pengaturan berhasil diperbarui!', 'success');
      await refreshDashboard();
    }
  } finally {
    showLoading(false);
  }
}

function generateClientConfig(mode) {
  const appName = document.getElementById('clone-app-name').value.trim() || 'ASI-Ku';
  const momName = document.getElementById('clone-mom-name').value.trim() || 'Bunda';
  const babyName = document.getElementById('clone-baby-name').value.trim() || 'Si Kecil';
  const gasUrl = document.getElementById('clone-gas-url').value.trim() || 'ISI_URL_WEB_APP_GAS_KLIEN';
  const primaryColor = document.getElementById('clone-color').value || '#FF7597';

  const newConfigObj = {
    appName: appName,
    tagline: `Catatan Stok & Jadwal Pumping ${momName}`,
    momName: momName,
    babyName: babyName,
    gasWebAppUrl: gasUrl,
    firebaseConfig: APP_CONFIG.firebaseConfig,
    vapidKey: APP_CONFIG.vapidKey,
    theme: {
      primary: primaryColor,
      secondary: "#6BCB9F",
      accent: "#FFB347",
      bgMain: "#FFFDF9"
    }
  };

  const fileContent = `const APP_CONFIG = ${JSON.stringify(newConfigObj, null, 2)};\n`;

  if (mode === 'copy') {
    navigator.clipboard.writeText(fileContent);
    showToast('Kode config.js klien berhasil disalin ke clipboard!', 'success');
  } else {
    const blob = new Blob([fileContent], { type: 'application/javascript' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'config.js';
    a.click();
    showToast('File config.js klien berhasil diunduh!', 'success');
  }
}

// ==========================================
// 9. UI NAVIGATION, DATE FORMATTER & TOAST
// ==========================================
function switchTab(tabName) {
  ['home', 'pumping', 'analytics', 'settings'].forEach(t => {
    document.getElementById(`tab-${t}`).classList.add('hidden');
  });
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    if (btn.dataset.nav === tabName) {
      btn.className = 'nav-btn flex flex-col items-center py-1.5 rounded-2xl text-blush bg-blushLight/50';
    } else {
      btn.className = 'nav-btn flex flex-col items-center py-1.5 rounded-2xl text-slate-400';
    }
  });

  if (tabName === 'analytics') {
    renderAnalyticsChart();
    renderCalendar();
  }
}

function showLoading(show, text = 'Memuat...') {
  const el = document.getElementById('loading-overlay');
  document.getElementById('loading-text').textContent = text;
  if (show) {
    el.classList.remove('hidden');
    el.classList.add('flex');
  } else {
    el.classList.add('hidden');
    el.classList.remove('flex');
  }
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  const bg = type === 'error' ? 'bg-rose-600 text-white' : 'bg-navyDark text-white';
  toast.className = `${bg} px-4 py-3 rounded-2xl shadow-xl text-xs font-semibold flex items-center justify-between transition-all duration-300`;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

function formatDisplayDate(isoStr) {
  if (!isoStr) return '-';
  const parts = isoStr.split('-');
  if (parts.length !== 3) return isoStr;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return `${parts[2]} ${months[Number(parts[1]) - 1]} ${parts[0]}`;
}

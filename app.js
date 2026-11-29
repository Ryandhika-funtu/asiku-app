/**
 * ASI-Ku Frontend Application Logic
 * (Multi-Tenant Family, Auto-Refresh Foreground, Web Audio Chime & Admin Account Manager)
 */

let state = {
  pin: localStorage.getItem('asiku_pin') || '',
  role: localStorage.getItem('asiku_role') || 'user',
  familyId: localStorage.getItem('asiku_family_id') || '',
  settings: {},
  stok: [],
  pumping: [],
  devices: [],
  accounts: [],
  filterLokasi: 'ALL',
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  timerSeconds: 0,
  timerInterval: null,
  pumpSide: 'Kiri & Kanan',
  chartInstance: null,
  lastSyncEpoch: 0
};

let messaging = null;
let isRequestingNotif = false;

// ==========================================
// 1. INITIALIZATION & AUTO-REFRESH FOREGROUND
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('login-app-title').textContent = APP_CONFIG.appName;
  document.getElementById('header-app-name').textContent = APP_CONFIG.appName;

  setDefaultDateTimeInputs();
  initFirebasePush();
  checkIosInstallPrompt();

  if (state.pin) {
    verifyAndLoad(state.pin, true);
  }

  // Update tampilan countdown pumping setiap 30 detik secara lokal
  setInterval(() => {
    if (state.pin && state.pumping.length > 0) {
      updateNextPumpingCountdown();
    }
  }, 30000);
});

// Auto-refresh saat aplikasi kembali dibuka dari Home Screen / background
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.pin) {
    triggerAutoSyncIfNeeded();
  }
});

window.addEventListener('pageshow', (event) => {
  if (event.persisted && state.pin) {
    triggerAutoSyncIfNeeded();
  }
});

function triggerAutoSyncIfNeeded() {
  // Hindari spam jika baru saja sync dalam 5 detik terakhir
  if (Date.now() - state.lastSyncEpoch < 5000) return;
  setDefaultDateTimeInputs();
  refreshDashboard(true);
}

function setDefaultDateTimeInputs() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  const localIso = new Date(now.getTime() - offsetMs).toISOString();
  const dateStr = localIso.split('T')[0];
  const timeStr = localIso.split('T')[1].slice(0, 5);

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
// 2. IN-APP NOTIFICATION CHIME (WEB AUDIO API)
// ==========================================
function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();

    // Melodi Music Box Lullaby (C6 - E6 - G6 - C7 lembut)
    const melody = [
      { freq: 1046.50, time: 0.00, dur: 0.55 }, // C6
      { freq: 1318.51, time: 0.22, dur: 0.55 }, // E6
      { freq: 1567.98, time: 0.44, dur: 0.65 }, // G6
      { freq: 2093.00, time: 0.68, dur: 0.95 }  // C7 (resonansi kotak musik)
    ];

    melody.forEach((n) => {
      const start = ctx.currentTime + n.time;

      // Nada utama (Music box bell)
      const oscMain = ctx.createOscillator();
      const gainMain = ctx.createGain();
      oscMain.type = 'sine';
      oscMain.frequency.setValueAtTime(n.freq, start);

      gainMain.gain.setValueAtTime(0.0001, start);
      gainMain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gainMain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);

      // Harmonik lembut (sentuhan glockenspiel)
      const oscHarm = ctx.createOscillator();
      const gainHarm = ctx.createGain();
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime(n.freq * 2, start);

      gainHarm.gain.setValueAtTime(0.0001, start);
      gainHarm.gain.linearRampToValueAtTime(0.03, start + 0.015);
      gainHarm.gain.exponentialRampToValueAtTime(0.0001, start + n.dur * 0.5);

      oscMain.connect(gainMain);
      gainMain.connect(ctx.destination);
      oscHarm.connect(gainHarm);
      gainHarm.connect(ctx.destination);

      oscMain.start(start);
      oscMain.stop(start + n.dur + 0.05);
      oscHarm.start(start);
      oscHarm.stop(start + n.dur * 0.5 + 0.05);
    });
  } catch (e) {
    console.warn('Audio chime skipped:', e);
  }
}

// ==========================================
// 3. API HELPER (ANTI-CORS TEXT/PLAIN POST)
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
// 4. AUTHENTICATION (PIN USER & ADMIN)
// ==========================================
async function handleLogin() {
  const inputPin = document.getElementById('pin-input').value.trim();
  if (!inputPin) {
    showToast('Masukkan PIN keluarga terlebih dahulu', 'error');
    return;
  }
  await verifyAndLoad(inputPin, false);
}

async function verifyAndLoad(pin, isSilent) {
  showLoading(true, 'Memverifikasi akses...');
  try {
    const res = await callGasApi('verifyPin', {}, pin);
    if (res.status === 'success') {
      state.pin = pin;
      state.role = res.role;
      state.familyId = res.family_id;
      localStorage.setItem('asiku_pin', pin);
      localStorage.setItem('asiku_role', res.role);
      localStorage.setItem('asiku_family_id', res.family_id);

      document.getElementById('pin-screen').classList.add('hidden');
      document.getElementById('main-app').classList.remove('hidden');

      if (state.role === 'admin') {
        document.getElementById('role-badge').classList.remove('hidden');
        document.getElementById('admin-clone-panel').classList.remove('hidden');
      }

      await refreshDashboard(isSilent);
      syncFcmTokenSilently(false);
    } else {
      localStorage.removeItem('asiku_pin');
      if (!isSilent) showToast(res.message || 'PIN tidak valid', 'error');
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
  localStorage.removeItem('asiku_family_id');
  location.reload();
}

// ==========================================
// 5. DASHBOARD & FIFO STOCK MANAGEMENT
// ==========================================
async function refreshDashboard(isSilent = false) {
  if (!isSilent) showLoading(true, 'Menyinkronkan inventaris ASI...');
  try {
    const res = await callGasApi('getDashboard');
    if (res.status === 'success') {
      state.lastSyncEpoch = Date.now();
      state.settings = res.settings || {};
      state.stok = res.stok || [];
      state.pumping = res.pumping || [];
      state.devices = res.devices || [];
      if (res.accounts) state.accounts = res.accounts;

      updateHeaderIdentity();
      populateSettingsForm();
      renderConnectedDevices();
      renderSummaryCards();
      renderStockList();
      renderPumpingHistory();
      updateNextPumpingCountdown();
      renderAnalyticsChart();
      renderCalendar();
      if (state.role === 'admin') renderAdminAccountsTable();
    } else {
      if (!isSilent) showToast(res.message || 'Gagal memuat data', 'error');
    }
  } catch (err) {
    if (!isSilent) showToast('Gangguan koneksi: ' + err.message, 'error');
  } finally {
    if (!isSilent) showLoading(false);
  }
}

function updateHeaderIdentity() {
  const mom = state.settings.mom_name || APP_CONFIG.momName || 'Bunda';
  const baby = state.settings.baby_name || APP_CONFIG.babyName || 'Si Kecil';
  document.getElementById('header-greeting').textContent = `${mom} • ${baby}`;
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
      btn.className = 'filter-chip px-3.5 py-1.5 rounded-full text-xs font-semibold bg-plumDark text-white whitespace-nowrap';
    } else {
      btn.className = 'filter-chip px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white border border-roseBorder text-rose-900/70 whitespace-nowrap';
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
      <div class="card-girly rounded-2xl p-8 text-center">
        <div class="w-11 h-11 mx-auto mb-2.5 rounded-2xl bg-roseSoft border border-roseBorder flex items-center justify-center text-rosePrimary">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M10 2h4v2.5h-4z"/><rect x="7" y="7" width="10" height="14" rx="3.5"/><path d="M7 13.5h10"/>
          </svg>
        </div>
        <p class="font-heading text-sm font-bold text-plumDark">Belum ada stok ASI pada filter ini</p>
        <p class="text-xs text-rose-900/55 mt-1">Gunakan tombol Tambah Stok untuk mencatat hasil perah baru</p>
      </div>`;
    return;
  }

  container.innerHTML = list.map((item, idx) => {
    const diff = getDaysUntilExpiry(item.tanggal_expired);
    let badgeClass = 'bg-sageSoft text-sageGreen border border-emerald-200';
    let badgeText = `Aman (${diff} hari lagi)`;
    let borderClass = 'border-roseBorder';

    if (diff < 0) {
      badgeClass = 'bg-rose-50 text-rose-700 border border-rose-200';
      badgeText = `Expired (${Math.abs(diff)} hari lalu)`;
      borderClass = 'border-rose-300';
    } else if (diff === 0) {
      badgeClass = 'bg-rose-600 text-white';
      badgeText = 'Expired Hari Ini';
      borderClass = 'border-rose-400';
    } else if (diff === 1) {
      badgeClass = 'bg-amber-100 text-amber-900 border border-amber-300';
      badgeText = 'Expired Besok (H-1)';
      borderClass = 'border-amber-300';
    } else if (diff <= 3) {
      badgeClass = 'bg-peachSoft text-peachText border border-orange-200';
      badgeText = `Segera Gunakan (${diff} hari lagi)`;
    }

    const fifoTag = idx === 0
      ? `<span class="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rosePrimary text-white tracking-wide">PRIORITAS FIFO</span>`
      : '';

    const moveToFreezerBtn = item.lokasi === 'Chiller'
      ? `<button onclick="moveToFreezer('${item.id}')" class="btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-lavenderSoft text-lavenderText border border-purple-200 text-[11px] font-semibold">
           <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/></svg>
           Pindah Freezer
         </button>`
      : '';

    return `
      <div class="card-girly rounded-2xl p-4 ${borderClass}">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5 mb-1.5">
              ${fifoTag}
              <span class="text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}">${badgeText}</span>
            </div>
            <h4 class="font-heading text-base font-bold text-plumDark">${item.volume_ml} ml <span class="text-xs font-sans font-medium text-rose-900/60">• ${item.lokasi}</span></h4>
            <p class="text-xs text-rose-950/70 mt-1">Perah: <b class="text-plumDark">${formatDisplayDate(item.tanggal_perah)}</b> (${item.jam_perah}) • Exp: <b class="text-plumDark">${formatDisplayDate(item.tanggal_expired)}</b></p>
            ${item.catatan ? `<p class="text-[11px] text-rose-900/50 mt-1 truncate">${item.catatan}</p>` : ''}
          </div>
        </div>
        <div class="flex items-center justify-end gap-2 mt-3 pt-3 border-t border-roseBorder/70">
          ${moveToFreezerBtn}
          <button onclick="markStockUsed('${item.id}', 'Dibuang')" class="btn-press px-2.5 py-1.5 rounded-xl bg-roseSoft/70 border border-roseBorder text-rose-900/60 text-[11px] font-semibold hover:text-rose-700">Buang</button>
          <button onclick="markStockUsed('${item.id}', 'Terpakai')" class="btn-press inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sageGreen text-white text-[11px] font-semibold hover:bg-emerald-700">
            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            Diminumkan
          </button>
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
  showLoading(true, 'Menyimpan data stok...');
  try {
    const res = await callGasApi('addStock', {
      tanggal_perah: document.getElementById('add-tgl').value,
      jam_perah: document.getElementById('add-jam').value,
      volume_ml: vol,
      lokasi: document.getElementById('add-loc').value,
      catatan: document.getElementById('add-note').value
    });
    if (res.status === 'success') {
      showToast('Kantong ASI berhasil ditambahkan ke inventaris', 'success');
      await refreshDashboard(false);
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
      showToast(newStatus === 'Terpakai' ? 'Status diperbarui: Sudah diminumkan' : 'Status diperbarui: Dibuang', 'success');
      await refreshDashboard(false);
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
      showToast(`Dipindahkan ke Freezer. Batas simpan baru: ${formatDisplayDate(res.tanggal_expired)}`, 'success');
      await refreshDashboard(false);
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 6. PUMPING TIMER & SCHEDULE COUNTDOWN
// ==========================================
function selectPumpSide(side) {
  state.pumpSide = side;
  const label = document.getElementById('active-side-label');
  if (label) label.textContent = side;

  document.querySelectorAll('.pump-side-btn').forEach(btn => {
    const btnText = btn.textContent.trim();
    const isMatch = (side === 'Kiri & Kanan' && btnText === 'Keduanya') ||
                    (side === 'Power Pumping' && btnText === 'Power') ||
                    (btnText === side);
    if (isMatch) {
      btn.className = 'pump-side-btn py-2 px-1 rounded-lg text-[11px] font-semibold bg-white text-plumDark shadow-2xs truncate';
    } else {
      btn.className = 'pump-side-btn py-2 px-1 rounded-lg text-[11px] font-medium text-rose-900/60 truncate';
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
    btn.className = 'col-span-2 btn-press inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rosePrimary text-white font-semibold text-xs shadow-xs';
    btn.innerHTML = `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg><span>Lanjutkan Timer</span>`;
    statusText.textContent = 'Timer dijeda';
    const mins = Math.max(1, Math.round(state.timerSeconds / 60));
    document.getElementById('pump-duration').value = mins;
  } else {
    state.timerInterval = setInterval(() => {
      state.timerSeconds++;
      const m = String(Math.floor(state.timerSeconds / 60)).padStart(2, '0');
      const s = String(state.timerSeconds % 60).padStart(2, '0');
      document.getElementById('timer-display').textContent = `${m}:${s}`;

      // Bunyikan chime lembut tepat saat mencapai menit ke-20
      if (state.timerSeconds === 1200) {
        playNotificationChime();
        showToast('Durasi pumping telah mencapai 20 menit', 'success');
      }
    }, 1000);
    btn.className = 'col-span-2 btn-press inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-600 text-white font-semibold text-xs shadow-xs';
    btn.innerHTML = `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg><span>Jeda Timer</span>`;
    statusText.textContent = `Sesi aktif (${state.pumpSide})`;
  }
}

function resetTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  state.timerSeconds = 0;
  document.getElementById('timer-display').textContent = '00:00';
  const btn = document.getElementById('btn-timer-toggle');
  btn.className = 'col-span-2 btn-press inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rosePrimary text-white font-semibold text-xs shadow-xs';
  btn.innerHTML = `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg><span>Mulai Timer</span>`;
  document.getElementById('timer-status-text').textContent = 'Siap memulai pencatatan waktu';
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
      simpan_ke_stok: autoStock,
      timestamp_selesai: Date.now()
    });
    if (res.status === 'success') {
      resetTimer();
      document.getElementById('pump-volume').value = '';
      showToast('Sesi pumping tersimpan & pengingat berikutnya dijadwalkan', 'success');
      await refreshDashboard(false);
      switchTab('home');
    }
  } finally {
    showLoading(false);
  }
}

function renderPumpingHistory() {
  const container = document.getElementById('pumping-history-list');
  if (state.pumping.length === 0) {
    container.innerHTML = `<p class="text-xs text-rose-900/50 text-center py-4 bg-white rounded-2xl border border-roseBorder">Belum ada riwayat sesi pumping.</p>`;
    return;
  }
  container.innerHTML = state.pumping.slice(0, 10).map(p => `
    <div class="card-girly rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs">
      <div class="min-w-0">
        <p class="font-bold text-plumDark">${formatDisplayDate(p.tanggal)} • ${p.jam_mulai}</p>
        <p class="text-rose-900/60 mt-0.5 truncate">${p.sisi} (${p.durasi_menit} mnt) • Simpan: ${p.lokasi_simpan}</p>
      </div>
      <span class="shrink-0 text-xs font-bold text-rosePrimary bg-roseSoft border border-roseBorder px-3 py-1 rounded-full">${p.total_ml} ml</span>
    </div>
  `).join('');
}

function updateNextPumpingCountdown() {
  const elCount = document.getElementById('next-pump-countdown');
  const elLast = document.getElementById('last-pump-info');
  if (!state.pumping || state.pumping.length === 0) {
    elCount.textContent = 'Belum ada riwayat';
    elLast.textContent = 'Catat sesi pertama di menu Pumping';
    return;
  }

  const latest = state.pumping[0];
  const intervalHrs = Number(state.settings.interval_pumping_jam || 3);
  const nextEpoch = latest.timestamp_selesai + (intervalHrs * 3600 * 1000);
  const nextDate = new Date(nextEpoch);
  const jamTarget = nextDate.toTimeString().slice(0, 5);

  const diffMins = Math.round((nextEpoch - Date.now()) / 60000);
  elLast.textContent = `Sesi terakhir: ${latest.jam_mulai} (${latest.total_ml} ml)`;

  if (diffMins <= 0) {
    elCount.textContent = `Waktunya Pumping (Sejak Pukul ${jamTarget})`;
    elCount.classList.add('text-rosePrimary');
  } else {
    const h = Math.floor(diffMins / 60);
    const m = diffMins % 60;
    elCount.textContent = `Pukul ${jamTarget} (${h > 0 ? h + ' jam ' : ''}${m} mnt lagi)`;
    elCount.classList.remove('text-rosePrimary');
  }
}

// ==========================================
// 7. ANALYTICS CHART & INTERACTIVE CALENDAR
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
    const offsetMs = d.getTimezoneOffset() * 60000;
    const iso = new Date(d.getTime() - offsetMs).toISOString().split('T')[0];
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
        backgroundColor: '#E15B88',
        borderRadius: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#F6D5E1' } },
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
      <button onclick="showCalDayDetail('${iso}')" class="p-2 rounded-xl border border-roseBorder/60 hover:bg-roseSoft flex flex-col items-center">
        <span class="text-xs font-semibold text-plumDark">${d}</span>
        <div class="flex gap-1 mt-1 h-1.5">
          ${hasPump ? '<span class="w-1.5 h-1.5 rounded-full bg-sageGreen"></span>' : ''}
          ${hasExp ? '<span class="w-1.5 h-1.5 rounded-full bg-rosePrimary"></span>' : ''}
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
    <p class="font-bold text-plumDark mb-1">Ringkasan Tanggal ${formatDisplayDate(isoDate)}</p>
    <p class="text-rose-950/75">• Sesi Pumping: <b class="text-plumDark">${pumps.length} sesi</b> (Total ${totalPumpMl} ml)</p>
    <p class="text-rose-950/75">• Batas Expired Stok: <b class="text-plumDark">${exps.length} kantong</b></p>
  `;
}

// ==========================================
// 8. FIREBASE CLOUD MESSAGING & CONNECTED DEVICES
// ==========================================
function initFirebasePush() {
  try {
    firebase.initializeApp(APP_CONFIG.firebaseConfig);
    messaging = firebase.messaging();

    messaging.onMessage((payload) => {
      playNotificationChime();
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
    desc.textContent = 'Browser ini tidak mendukung Web Push Notification.';
    return;
  }
  if (Notification.permission === 'granted') {
    dot.classList.replace('bg-rose-600', 'bg-sageGreen');
    desc.textContent = 'Aktif. Pengingat stok expired dan jadwal pumping terhubung.';
  } else {
    desc.textContent = 'Belum aktif. Tekan tombol Aktifkan untuk mengizinkan notifikasi.';
  }
}

async function requestNotificationPermission() {
  if (isRequestingNotif) return;
  if (!messaging) {
    showToast('Layanan notifikasi belum siap', 'error');
    return;
  }

  isRequestingNotif = true;
  const bellBtn = document.getElementById('btn-notif-bell');
  if (bellBtn) bellBtn.disabled = true;
  showLoading(true, 'Mendaftarkan perangkat untuk notifikasi...');

  try {
    const permission = await Notification.requestPermission();
    updateNotifStatusBadge();
    if (permission === 'granted') {
      await syncFcmTokenSilently(true);
      await refreshDashboard(true);
    } else {
      showToast('Izin notifikasi ditolak oleh browser/perangkat', 'error');
    }
  } catch (err) {
    showToast('Untuk iPhone, pastikan aplikasi dibuka dari Home Screen: ' + err.message, 'error');
  } finally {
    isRequestingNotif = false;
    if (bellBtn) bellBtn.disabled = false;
    showLoading(false);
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

      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      const devLabel = `${navigator.platform || 'Perangkat'} (${isStandalone ? 'App' : 'Browser'})`;

      await callGasApi('saveToken', {
        device_id: deviceId,
        device_name: devLabel,
        fcm_token: token
      });

      if (showFeedback) {
        playNotificationChime();
        showToast('Notifikasi perangkat berhasil didaftarkan', 'success');
      }
    }
  } catch (err) {
    if (showFeedback) showToast('Gagal mendaftarkan token perangkat: ' + err.message, 'error');
  }
}

function renderConnectedDevices() {
  const container = document.getElementById('connected-devices-list');
  if (!container) return;
  const currentDevId = localStorage.getItem('asiku_device_id') || '';

  if (!state.devices || state.devices.length === 0) {
    container.innerHTML = `<p class="text-[11px] text-rose-900/50">Belum ada perangkat yang mengaktifkan notifikasi.</p>`;
    return;
  }

  container.innerHTML = state.devices.map(d => {
    const isCurrent = d.device_id === currentDevId;
    return `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-roseSoft/50 border border-roseBorder text-[11px]">
        <div class="min-w-0">
          <p class="font-semibold text-plumDark truncate">${d.device_name} ${isCurrent ? '<span class="text-rosePrimary">(Perangkat Ini)</span>' : ''}</p>
          <p class="text-[10px] text-rose-900/50">${d.device_id}</p>
        </div>
        <button onclick="removeDeviceToken('${d.device_id}')" class="shrink-0 px-2 py-1 rounded-lg bg-white border border-roseBorder text-rose-600 font-semibold hover:bg-rose-50">
          Hapus
        </button>
      </div>`;
  }).join('');
}

async function removeDeviceToken(deviceId) {
  showLoading(true, 'Menghapus perangkat...');
  try {
    const res = await callGasApi('deleteToken', { device_id: deviceId });
    if (res.status === 'success') {
      showToast('Token perangkat dihapus', 'success');
      await refreshDashboard(true);
    }
  } finally {
    showLoading(false);
  }
}

async function sendTestNotification() {
  showLoading(true, 'Mengirim tes notifikasi...');
  try {
    const res = await callGasApi('testNotif');
    if (res.status === 'success') {
      playNotificationChime();
      showToast(`Notifikasi tes terkirim ke ${res.sentCount} perangkat`, 'success');
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 9. SETTINGS & PROFILE MANAGEMENT
// ==========================================
function populateSettingsForm() {
  const s = state.settings;
  document.getElementById('set-mom-name').value = s.mom_name || '';
  document.getElementById('set-baby-name').value = s.baby_name || '';
  document.getElementById('set-user-pin').value = s.pin || '1234';
  document.getElementById('set-chiller').value = s.durasi_chiller_hari || 4;
  document.getElementById('set-f1p').value = s.durasi_freezer1p_hari || 14;
  document.getElementById('set-f2p').value = s.durasi_freezer2p_hari || 90;
  document.getElementById('set-deep').value = s.durasi_deepfreezer_hari || 180;
  document.getElementById('set-interval').value = s.interval_pumping_jam || 3;
}

async function saveAppSettings() {
  const newPin = document.getElementById('set-user-pin').value.trim();
  if (!newPin || newPin.length < 4) {
    showToast('PIN minimal 4 digit angka', 'error');
    return;
  }

  showLoading(true, 'Menyimpan profil & pengaturan...');
  try {
    const res = await callGasApi('updateSettings', {
      mom_name: document.getElementById('set-mom-name').value.trim(),
      baby_name: document.getElementById('set-baby-name').value.trim(),
      user_pin: newPin,
      durasi_chiller_hari: Number(document.getElementById('set-chiller').value),
      durasi_freezer1p_hari: Number(document.getElementById('set-f1p').value),
      durasi_freezer2p_hari: Number(document.getElementById('set-f2p').value),
      durasi_deepfreezer_hari: Number(document.getElementById('set-deep').value),
      interval_pumping_jam: Number(document.getElementById('set-interval').value)
    });
    if (res.status === 'success') {
      if (state.role === 'user') {
        state.pin = newPin;
        localStorage.setItem('asiku_pin', newPin);
      }
      showToast('Profil & pengaturan berhasil disimpan', 'success');
      await refreshDashboard(false);
    } else {
      showToast(res.message || 'Gagal menyimpan pengaturan', 'error');
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 10. ADMIN: CLIENT ACCOUNT REGISTRATION & TABLE
// ==========================================
function generateRandomPin() {
  const randomPin = Math.floor(1000 + Math.random() * 9000);
  document.getElementById('new-acc-pin').value = String(randomPin);
}

async function createClientAccount() {
  const momName = document.getElementById('new-acc-mom').value.trim();
  const babyName = document.getElementById('new-acc-baby').value.trim();
  const pin = document.getElementById('new-acc-pin').value.trim();

  if (!momName || !pin) {
    showToast('Nama Bunda dan PIN wajib diisi', 'error');
    return;
  }

  showLoading(true, 'Membuat akun keluarga baru...');
  try {
    const res = await callGasApi('adminCreateAccount', {
      mom_name: momName,
      baby_name: babyName || 'Si Kecil',
      pin: pin
    });
    if (res.status === 'success') {
      document.getElementById('new-acc-mom').value = '';
      document.getElementById('new-acc-baby').value = '';
      document.getElementById('new-acc-pin').value = '';
      state.accounts = res.accounts || [];
      renderAdminAccountsTable();
      showToast(`Akun ${momName} berhasil dibuat (PIN: ${pin})`, 'success');
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

function renderAdminAccountsTable() {
  const tbody = document.getElementById('admin-accounts-tbody');
  if (!tbody) return;

  if (!state.accounts || state.accounts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 px-3 text-center text-rose-900/50">Belum ada akun terdaftar.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.accounts.map(acc => {
    const isActive = acc.status === 'Aktif';
    const statusBadge = isActive
      ? `<span class="px-2 py-0.5 rounded-full bg-sageSoft text-sageGreen font-semibold text-[10px]">Aktif</span>`
      : `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-semibold text-[10px]">Nonaktif</span>`;

    const deleteBtn = acc.family_id === 'FAM-MAIN'
      ? ''
      : `<button onclick="deleteClientAccount('${acc.family_id}', '${acc.mom_name}')" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 font-semibold hover:bg-rose-100">Hapus</button>`;

    return `
      <tr>
        <td class="py-2.5 px-3">
          <p class="font-bold text-plumDark">${acc.mom_name}</p>
          <p class="text-[10px] text-rose-900/60">Bayi: ${acc.baby_name} • ${acc.bag_count || 0} kantong (${acc.total_ml || 0} ml)</p>
        </td>
        <td class="py-2.5 px-2 font-mono font-bold text-plumDark">${acc.pin}</td>
        <td class="py-2.5 px-2">${statusBadge}</td>
        <td class="py-2.5 px-3 text-right">
          <div class="inline-flex items-center gap-1">
            <button onclick="openEditAccountModal('${acc.family_id}')" class="px-2 py-1 rounded-lg bg-lavenderSoft text-lavenderText border border-purple-200 font-semibold">Edit</button>
            ${deleteBtn}
          </div>
        </td>
      </tr>`;
  }).join('');
}

function openEditAccountModal(familyId) {
  const acc = state.accounts.find(a => a.family_id === familyId);
  if (!acc) return;

  document.getElementById('edit-acc-famid').value = acc.family_id;
  document.getElementById('edit-acc-mom').value = acc.mom_name;
  document.getElementById('edit-acc-baby').value = acc.baby_name;
  document.getElementById('edit-acc-pin').value = acc.pin;
  document.getElementById('edit-acc-status').value = acc.status;

  document.getElementById('modal-edit-account').classList.remove('hidden');
  document.getElementById('modal-edit-account').classList.add('flex');
}

function closeEditAccountModal() {
  document.getElementById('modal-edit-account').classList.add('hidden');
  document.getElementById('modal-edit-account').classList.remove('flex');
}

async function submitEditAccount() {
  const familyId = document.getElementById('edit-acc-famid').value;
  const momName = document.getElementById('edit-acc-mom').value.trim();
  const babyName = document.getElementById('edit-acc-baby').value.trim();
  const pin = document.getElementById('edit-acc-pin').value.trim();
  const status = document.getElementById('edit-acc-status').value;

  if (!momName || !pin) {
    showToast('Nama Bunda dan PIN wajib diisi', 'error');
    return;
  }

  closeEditAccountModal();
  showLoading(true, 'Memperbarui akun...');
  try {
    const res = await callGasApi('adminUpdateAccount', {
      family_id: familyId,
      mom_name: momName,
      baby_name: babyName,
      pin: pin,
      status: status
    });
    if (res.status === 'success') {
      state.accounts = res.accounts || [];
      renderAdminAccountsTable();
      showToast('Data akun berhasil diperbarui', 'success');
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

async function deleteClientAccount(familyId, momName) {
  showLoading(true, `Menghapus akun ${momName}...`);
  try {
    const res = await callGasApi('adminDeleteAccount', { family_id: familyId });
    if (res.status === 'success') {
      state.accounts = res.accounts || [];
      renderAdminAccountsTable();
      showToast(`Akun ${momName} telah dihapus`, 'success');
    } else {
      showToast(res.message, 'error');
    }
  } finally {
    showLoading(false);
  }
}

// ==========================================
// 11. UI NAVIGATION, DATE FORMATTER & TOAST
// ==========================================
function switchTab(tabName) {
  ['home', 'pumping', 'analytics', 'settings'].forEach(t => {
    document.getElementById(`tab-${t}`).classList.add('hidden');
  });
  document.getElementById(`tab-${tabName}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    if (btn.dataset.nav === tabName) {
      btn.className = 'nav-btn flex flex-col items-center py-1.5 rounded-xl text-rosePrimary bg-roseSoft';
    } else {
      btn.className = 'nav-btn flex flex-col items-center py-1.5 rounded-xl text-rose-900/40';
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
  const bg = type === 'error' ? 'bg-rose-700 text-white' : 'bg-plumDark text-white';
  toast.className = `${bg} px-4 py-3 rounded-2xl shadow-lg text-xs font-semibold flex items-center justify-between transition-all duration-300`;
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

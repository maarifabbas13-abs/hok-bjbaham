
(function () {
  'use strict';

  // ==========================================================================
  // KONSTANTA & STATE
  // ==========================================================================
  const CHANNELS = [
    { key: 'CASH', label: 'Cash', pos: 'CASH_POS', act: 'CASH_FISIK', isCash: true },
    { key: 'EDC', label: 'EDC', pos: 'EDC_POS', act: 'EDC_AKTUAL', isCash: false },
    { key: 'GOFOOD_INT', label: 'GoFood Int', pos: 'GOFOOD_INT_POS', act: 'GOFOOD_INT_AKTUAL', isCash: false },
    { key: 'GRABFOOD_INT', label: 'GrabFood Int', pos: 'GRABFOOD_INT_POS', act: 'GRABFOOD_INT_AKTUAL', isCash: false },
    { key: 'QRIS_ESB_ORDER', label: 'QRIS ESB Order', pos: 'QRIS_ESB_ORDER_POS', act: 'QRIS_ESB_ORDER_AKTUAL', isCash: false },
    { key: 'QRIS_SHOPEE', label: 'QRIS Shopee', pos: 'QRIS_SHOPEE_POS', act: 'QRIS_SHOPEE_AKTUAL', isCash: false },
    { key: 'SHOPEEFOOD_INT', label: 'ShopeeFood Int', pos: 'SHOPEEFOOD_INT_POS', act: 'SHOPEEFOOD_INT_AKTUAL', isCash: false },
    { key: 'QRIS_ESB', label: 'QRIS ESB', pos: 'QRIS_ESB_POS', act: 'QRIS_ESB_AKTUAL', isCash: false },
  ];
const DAFTAR_KASIR_CADANGAN = [
    // Isi dengan daftar kasir aktif cabang BJBAHM bila diperlukan sebagai cadangan offline:
    // { ID_KASIR_POS: '041256', NAMA_ID_POS: 'NORAN', NAMA_LENGKAP: 'NORAN', STATUS: 'AKTIF' },
  ];

  const state = {
    bootstrap: null,
    activeView: 'handover',
    selectedShiftKode: 'SHIFT_1',
    pendingFiles: [], // { name, mimeType, base64, dataUrl }
    lastSavedKeyUnik: '',
    lastSavedFotoUrl: '',
    session: null, // disimpan di memory/sessionStorage saja
    monitoring: null,
    pendingDecision: null, // { keyUnik, decision }
    editingShift: null, // object data shift yang sedang dikoreksi
    dupCheckTimer: null,
    dupCheckSeq: 0,
    lastAiResult: null,
  };

  // ==========================================================================
  // HELPERS
  // ==========================================================================
  function $(id) { return document.getElementById(id); }

  function escHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseMoney(raw) {
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') return isFinite(raw) ? raw : 0;
    let s = String(raw).trim().replace(/rp/gi, '').replace(/\s+/g, '');
    if (!s || s === '-') return 0;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (/^-?\d+,\d+$/.test(s)) {
      s = s.replace(',', '.');
    }
    const n = Number(s);
    return isFinite(n) ? n : 0;
  }

  function formatRp(num) {
    const n = Number(num || 0);
    const sign = n < 0 ? '-' : '';
    const abs = Math.round(Math.abs(n));
    return sign + 'Rp ' + abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatDiffClass(num) {
    if (num > 0) return 'pos';
    if (num < 0) return 'neg';
    return 'zero';
  }

  function formatInputMoney(el) {
    const raw = String(el.value || '');
    const isNeg = raw.trim().startsWith('-');
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      el.value = isNeg ? '-' : '';
      return;
    }
    el.value = (isNeg ? '-' : '') + digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function bindMoneyFormatting() {
    document.addEventListener('focusin', function (e) {
      if (e.target && e.target.classList && e.target.classList.contains('input-money')) {
        if (e.target.select) e.target.select();
      }
    });
    document.addEventListener('input', function (e) {
      if (e.target && e.target.classList && e.target.classList.contains('input-money')) {
        formatInputMoney(e.target);
        if (e.target.classList.contains('ho-enter')) {
          recalcHandover();
        }
      }
    });
  }
  function getTodayLocalIso() {
    if (state.bootstrap && state.bootstrap.todayIso) return state.bootstrap.todayIso;
    const d = new Date();
    const y = d.getFullYear();
    const m = ('0' + (d.getMonth() + 1)).slice(-2);
    const day = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + day;
  }

  function setLoading(active) {
    $('loadingBar').classList.toggle('active', Boolean(active));
  }

  function toast(msg, type) {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () {
      el.remove();
    }, 4200);
  }

const API_URL = 'https://script.google.com/macros/s/AKfycbxNVHEnued595--wN6XnZ7KUo0O5p0o3TBfTkBgnVvY8FkYdb-Qzlk_tGQLVPcX_uOHRQ/exec';

  function runGas(fnName) {
    const args = Array.prototype.slice.call(arguments, 1);
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: fnName, args: args }),
    })
      .then(function (res) {
        if (!res.ok) {
          throw new Error('Gagal terhubung ke server Apps Script (HTTP ' + res.status + ')');
        }
        return res.json();
      })
      .then(function (data) {
        if (data && data.ok === false && data.error) {
          throw new Error(data.error);
        }
        return data;
      });
  }
  function saveSession(sessionObj) {
    state.session = sessionObj || null;
    try {
      if (state.session) {
        sessionStorage.setItem('hok_bjbahm_session', JSON.stringify(state.session));
      } else {
        sessionStorage.removeItem('hok_bjbahm_session');
      }
    } catch (e) {}
    renderSessionUI();
  }

  function loadStoredSession() {
    try {
      const raw = sessionStorage.getItem('hok_bjbahm_session');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token) return null;
      if (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now()) {
        sessionStorage.removeItem('hok_bjbahm_session');
        return null;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function handleAuthError(err) {
    const msg = String((err && err.message) || err || '');
    if (msg.indexOf('UNAUTHORIZED') !== -1) {
      saveSession(null);
      toast('Sesi berakhir, silakan login Manager kembali.', 'warn');
      switchView('pantau');
      return true;
    }
    return false;
  }

  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      const ok = document.execCommand('copy');
      toast(ok ? 'Ringkasan WA disalin ke clipboard.' : 'Gagal menyalin teks.', ok ? 'success' : 'error');
    } catch (e) {
      toast('Browser tidak mendukung salin otomatis.', 'warn');
    }
    document.body.removeChild(ta);
  }

  // ==========================================================================
  // NAVIGASI
  // ==========================================================================
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.view-section').forEach(function (sec) {
      sec.classList.toggle('active', sec.id === 'view-' + viewName);
    });
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === viewName);
    });

    if (viewName === 'rekap' && state.session) {
      loadRekapDate();
    } else if (viewName === 'pantau' && state.session) {
      loadMonitoring();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderSessionUI() {
    const area = $('headerSessionArea');
    const loggedIn = Boolean(state.session && state.session.token);

    if (loggedIn) {
      const label = state.session.dropdownNama || state.session.namaLengkap || state.session.idManager;
      area.innerHTML =
        '<span class="session-pill" title="' + escHtml(state.session.idManager) + '">' + escHtml(label) + '</span>' +
        '<button type="button" id="btnHeaderLogout" class="btn-ghost-light">Keluar</button>';
      $('btnHeaderLogout').addEventListener('click', doLogout);
    } else {
      area.innerHTML = '<button type="button" id="btnHeaderLogin" class="btn-ghost-light">Login Manager</button>';
      $('btnHeaderLogin').addEventListener('click', function () { switchView('pantau'); });
    }

    $('rekapAuthGate').classList.toggle('hidden', loggedIn);
    $('rekapContent').classList.toggle('hidden', !loggedIn);
    $('pmLoginWrap').classList.toggle('hidden', loggedIn);
    $('pmDashboard').classList.toggle('hidden', !loggedIn);
  }

  // ==========================================================================
  // BOOTSTRAP
  // ==========================================================================
  function renderShiftPills() {
    const wrap = $('hoShiftPills');
    const shifts = (state.bootstrap && state.bootstrap.shifts) || [
      { kode: 'SHIFT_1', hok: 'HOK I', nama: 'SEMI MIDNIGHT' },
      { kode: 'SHIFT_2', hok: 'HOK II', nama: 'OPENING' },
      { kode: 'SHIFT_3', hok: 'HOK III', nama: 'MIDDLE' },
      { kode: 'SHIFT_4', hok: 'HOK IV', nama: 'CLOSING' },
    ];
    wrap.innerHTML = shifts.map(function (s) {
      return '<button type="button" class="shift-pill' + (s.kode === state.selectedShiftKode ? ' active' : '') +
        '" data-shift="' + escHtml(s.kode) + '">' +
        '<span class="hok">' + escHtml(s.hok) + '</span>' +
        '<span class="nm">' + escHtml(s.nama) + '</span>' +
        '</button>';
    }).join('');

    wrap.querySelectorAll('.shift-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedShiftKode = btn.getAttribute('data-shift');
        wrap.querySelectorAll('.shift-pill').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        updateKeyBadge();
        scheduleDuplicateCheck();
      });
    });
  }

  function renderChannelInputs() {
    const wrap = $('hoChannelsWrap');
    wrap.innerHTML = CHANNELS.map(function (ch) {
      return (
        '<div class="channel-row">' +
          '<div class="channel-name">' +
            '<span>' + escHtml(ch.label) + '</span>' +
            '<span id="diffMob_' + ch.key + '" class="channel-diff zero num">Rp 0</span>' +
          '</div>' +
          '<div>' +
            '<span class="channel-col-label">POS</span>' +
            '<input type="text" id="inp_' + ch.pos + '" data-field="' + ch.pos + '" class="input-money ho-enter" inputmode="numeric" placeholder="0">' +
          '</div>' +
          '<div>' +
            '<span class="channel-col-label">' + (ch.isCash ? 'Fisik' : 'Aktual') + '</span>' +
            '<input type="text" id="inp_' + ch.act + '" data-field="' + ch.act + '" class="input-money ho-enter" inputmode="numeric" placeholder="0">' +
          '</div>' +
          '<div id="diffDesk_' + ch.key + '" class="diff-desktop num text-zero">Rp 0</div>' +
        '</div>'
      );
    }).join('');

    // Auto-hitung real-time & Enter-to-next
    const allMoneyInputs = Array.from(document.querySelectorAll('#view-handover .ho-enter'));
    allMoneyInputs.forEach(function (inp, idx) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const next = allMoneyInputs[idx + 1];
          if (next) {
            next.focus();
            if (next.select) next.select();
          } else {
            $('hoCatatan').focus();
          }
        }
      });
    });
  }

  function populateDropdowns() {
    const boot = state.bootstrap;
    if (!boot) return;

    const title = boot.appTitle || 'LEMBAR HANDOVER KASIR';
    document.title = title;
    $('headerTitle').textContent = title;
    $('headerSubtitle').textContent =
      (boot.store.brand || 'Mie Gacoan') + ' ' +
      (boot.store.nama || '') + ' · ' +
      (boot.store.kode || 'BJBAHM');

    // Kasir (pakai data server, fallback ke daftar cadangan bila kosong)
    const kasirSel = $('hoKasirSelect');
    kasirSel.innerHTML = '<option value="">-- Pilih kasir --</option>';
    const kasirSource = (boot.kasir && boot.kasir.length > 0) ? boot.kasir : DAFTAR_KASIR_CADANGAN;
    kasirSource
      .filter(function (k) { return k.STATUS === 'AKTIF'; })
      .forEach(function (k) {
        const opt = document.createElement('option');
        opt.value = k.ID_KASIR_POS;
        opt.textContent = k.ID_KASIR_POS + ' — ' + (k.NAMA_ID_POS || k.NAMA_LENGKAP);
        opt.dataset.namaLengkap = k.NAMA_LENGKAP || '';
        opt.dataset.namaIdPos = k.NAMA_ID_POS || '';
        kasirSel.appendChild(opt);
      });

    // Manager dropdowns (pemberi modal, penerima, login)
    const activeManagers = (boot.managers || []).filter(function (m) { return m.STATUS === 'AKTIF'; });
    ['hoPemberiModal', 'hoManagerPenerima'].forEach(function (selId) {
      const sel = $(selId);
      sel.innerHTML = '<option value="">-- Pilih manager --</option>';
      activeManagers.forEach(function (m) {
        const opt = document.createElement('option');
        opt.value = m.DROPDOWN_NAMA || m.NAMA_LENGKAP;
        opt.textContent = (m.DROPDOWN_NAMA || m.NAMA_LENGKAP) + ' (' + m.JABATAN + ')';
        sel.appendChild(opt);
      });
    });

    const loginSel = $('loginManagerSelect');
    loginSel.innerHTML = '<option value="">-- Pilih Manager --</option>';
    activeManagers.forEach(function (m) {
      const opt = document.createElement('option');
      opt.value = m.ID_MANAGER;
      opt.textContent = (m.DROPDOWN_NAMA || m.NAMA_LENGKAP) + ' — ' + m.JABATAN + (m.PIN_TERPASANG ? '' : ' [PIN belum aktif]');
      loginSel.appendChild(opt);
    });
  }

  function initApp() {
    bindMoneyFormatting();
    renderShiftPills();
    renderChannelInputs();
    state.session = loadStoredSession();
    renderSessionUI();

    const today = getTodayLocalIso();
    $('hoTanggal').value = today;
    $('rekapTanggal').value = today;
    $('pmTanggal').value = today;
    updateKeyBadge();

    setLoading(true);
    runGas('getBootstrapData')
      .then(function (res) {
        state.bootstrap = res;
        populateDropdowns();
        renderShiftPills();
        if (res.todayIso) {
          $('hoTanggal').value = res.todayIso;
          $('rekapTanggal').value = res.todayIso;
          $('pmTanggal').value = res.todayIso;
        }
        updateKeyBadge();
        $('hoBootError').classList.add('hidden');
      })
      .catch(function (err) {
        const box = $('hoBootError');
        box.textContent = 'Gagal memuat data master: ' + err.message;
        box.classList.remove('hidden');
      })
      .finally(function () {
        setLoading(false);
      });
  }

  // ==========================================================================
  // HANDOVER KASIR LOGIC
  // ==========================================================================
  function updateKeyBadge() {
    const tgl = $('hoTanggal').value || 'YYYY-MM-DD';
    const kodeStore = (state.bootstrap && state.bootstrap.store && state.bootstrap.store.kode) || 'BJBAHM';
    const keyUnik = tgl + '|' + kodeStore + '|' + state.selectedShiftKode;
    $('hoKeyBadge').textContent = 'KEY: ' + keyUnik;
    return keyUnik;
  }

  function recalcHandover() {
    let cashPos = 0, cashFisik = 0, nonCashPos = 0, nonCashAktual = 0;

    CHANNELS.forEach(function (ch) {
      const p = parseMoney($('inp_' + ch.pos).value);
      const a = parseMoney($('inp_' + ch.act).value);
      const d = a - p;
      const cls = formatDiffClass(d);

      const mob = $('diffMob_' + ch.key);
      mob.textContent = formatRp(d);
      mob.className = 'channel-diff num ' + cls;

      const desk = $('diffDesk_' + ch.key);
      desk.textContent = formatRp(d);
      desk.className = 'diff-desktop num text-' + cls;

      if (ch.isCash) { cashPos = p; cashFisik = a; }
      else { nonCashPos += p; nonCashAktual += a; }
    });

    const totalPos = cashPos + nonCashPos;
    const totalAktual = cashFisik + nonCashAktual;
    const selisihCash = cashFisik - cashPos;
    const selisihNonCash = nonCashAktual - nonCashPos;
    const totalSelisih = totalAktual - totalPos;
    const omzetNet = totalAktual / 1.1;

    $('kpiNonCashPos').textContent = formatRp(nonCashPos);
    $('kpiNonCashAktual').textContent = formatRp(nonCashAktual);
    $('kpiTotalPos').textContent = formatRp(totalPos);
    $('kpiTotalAktual').textContent = formatRp(totalAktual);
    $('kpiOmzetNet').textContent = formatRp(omzetNet);

    const sc = $('kpiSelisihCash');
    sc.textContent = formatRp(selisihCash);
    sc.className = 'kpi-val num ' + formatDiffClass(selisihCash);

    const snc = $('kpiSelisihNonCash');
    snc.textContent = formatRp(selisihNonCash);
    snc.className = 'kpi-val num ' + formatDiffClass(selisihNonCash);

    const sp = $('kpiSurplus');
    sp.textContent = formatRp(totalSelisih);
    sp.className = 'kpi-val num ' + formatDiffClass(totalSelisih);

    const warnBox = $('hoSelisihWarn');
    if (warnBox) {
      const janggal = totalSelisih < 0 || Math.abs(totalSelisih) > 20000;
      warnBox.classList.toggle('hidden', !janggal);
    }

    return {
      cashPos, cashFisik, nonCashPos, nonCashAktual,
      totalPos, totalAktual, selisihCash, selisihNonCash,
      totalSelisih, omzetNet,
    };
  }

  function scheduleDuplicateCheck() {
    clearTimeout(state.dupCheckTimer);
    const tgl = $('hoTanggal').value;
    const noId = $('hoNoIdKasir').value.trim();
    const banner = $('hoDuplicateBanner');

    if (!tgl || !noId) {
      banner.classList.add('hidden');
      return;
    }

    const seq = ++state.dupCheckSeq;
    state.dupCheckTimer = setTimeout(function () {
      runGas('checkDuplicateKasirId', tgl, state.selectedShiftKode, noId)
        .then(function (res) {
          if (seq !== state.dupCheckSeq) return;
          if (res && res.willDeduct) {
            banner.innerHTML =
              '<strong>Perhatian — ID Kasir Duplikat:</strong> ID <strong>' + escHtml(noId) +
              '</strong> sudah terpakai di <strong>' + escHtml(res.matchedShifts.join(', ')) +
              '</strong>. Saat disimpan, 8 kanal POS, 8 kanal Aktual/Fisik, dan 5 penyesuaian nota akan <strong>otomatis dikurangi</strong> dari shift sebelumnya.';
            banner.classList.remove('hidden');
          } else {
            banner.classList.add('hidden');
          }
        })
        .catch(function () {});
    }, 350);
  }

  // Kompresi foto via Canvas (maks 1280px, JPEG 0.75)
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('Gagal membaca file ' + file.name)); };
      reader.onload = function (ev) {
        const img = new Image();
        img.onerror = function () { reject(new Error('Format gambar tidak valid: ' + file.name)); };
        img.onload = function () {
          const MAX = 1280;
          let w = img.width;
          let h = img.height;
          if (w > MAX || h > MAX) {
            if (w >= h) { h = Math.round((h * MAX) / w); w = MAX; }
            else { w = Math.round((w * MAX) / h); h = MAX; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
          resolve({
            name: (file.name || 'bukti').replace(/\.[^.]+$/, '') + '.jpg',
            mimeType: 'image/jpeg',
            dataUrl: dataUrl,
            base64: dataUrl,
          });
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderPhotoThumbs() {
    const wrap = $('hoFotoThumbs');
    wrap.innerHTML = state.pendingFiles.map(function (f, idx) {
      return (
        '<div class="thumb-item">' +
          '<img src="' + escHtml(f.dataUrl) + '" alt="Bukti ' + (idx + 1) + '">' +
          '<button type="button" class="thumb-rm" data-rm-foto="' + idx + '" aria-label="Hapus foto">&times;</button>' +
        '</div>'
      );
    }).join('');

    wrap.querySelectorAll('[data-rm-foto]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const idx = Number(btn.getAttribute('data-rm-foto'));
        state.pendingFiles.splice(idx, 1);
        renderPhotoThumbs();
      });
    });
  }

  function collectHandoverPayload() {
    const payload = {
      TANGGAL: $('hoTanggal').value,
      SHIFT: state.selectedShiftKode,
      WAKTU_SHIFT: $('hoWaktuShift').value.trim(),
      NAMA_KASIR: $('hoNamaKasir').value.trim(),
      NO_ID_KASIR: $('hoNoIdKasir').value.trim(),
      NAMA_ID_KASIR: $('hoNamaIdKasir').value.trim(),
      MODAL: parseMoney($('hoModal').value),
      PEMBERI_MODAL: $('hoPemberiModal').value,
      MANAGER_PENERIMA: $('hoManagerPenerima').value,
      VOUCHER: parseMoney($('hoVoucher').value),
      COMPLIMENT: parseMoney($('hoCompliment').value),
      RESERVASI: parseMoney($('hoReservasi').value),
      SALAH_INPUT: parseMoney($('hoSalahInput').value),
      PEMBATALAN_VOID: parseMoney($('hoPembatalanVoid').value),
      CATATAN: $('hoCatatan').value.trim(),
      ALASAN_KOREKSI: $('hoAlasanOverwrite').value.trim(),
    };
    CHANNELS.forEach(function (ch) {
      payload[ch.pos] = parseMoney($('inp_' + ch.pos).value);
      payload[ch.act] = parseMoney($('inp_' + ch.act).value);
    });
    return payload;
  }

  async function uploadFotoDanPdfBg(keyUnik, filesToUpload, sessionToken) {
    const statusId = 'hoBgStatus';
    let bgEl = $(statusId);
    if (!bgEl) {
      bgEl = document.createElement('div');
      bgEl.id = statusId;
      bgEl.className = 'mt-8 small';
      $('hoResultBox').appendChild(bgEl);
    }
    bgEl.innerHTML = '⏳ Data sudah tersimpan. Mengunggah foto & menyiapkan PDF...';

    const errors = [];
    try {
      if (filesToUpload.length > 0) {
        const uploadRes = await runGas(
          'uploadBuktiFoto',
          filesToUpload.map(function (f) {
            return { name: f.name, mimeType: f.mimeType, base64: f.base64 };
          }),
          keyUnik,
          sessionToken
        );
        state.lastSavedFotoUrl = uploadRes.linkFotoPendukung || uploadRes.folderUrl || '';
        if (state.lastSavedFotoUrl) {
          bgEl.innerHTML += '<br><a href="' + escHtml(state.lastSavedFotoUrl) + '" target="_blank" rel="noopener">Lihat Folder Foto Bukti</a>';
        }
      }
    } catch (e) {
      errors.push('Upload foto gagal: ' + e.message);
    }

    try {
      const pdfRes = await runGas('exportHandoverPdf', keyUnik, sessionToken);
      if (pdfRes && pdfRes.pdfUrl) {
        bgEl.innerHTML += '<br><a href="' + escHtml(pdfRes.pdfUrl) + '" target="_blank" rel="noopener"><strong>Buka PDF Handover</strong></a>';
      }
    } catch (e) {
      errors.push('PDF gagal: ' + e.message);
    }

    if (errors.length === 0) {
      bgEl.innerHTML = '✓ <strong>Lampiran foto & PDF siap.</strong>' +
        (state.lastSavedFotoUrl ? ' · <a href="' + escHtml(state.lastSavedFotoUrl) + '" target="_blank" rel="noopener">Foto Bukti</a>' : '');
      toast('Foto & PDF selesai diproses.', 'success');
    } else {
      bgEl.innerHTML = '<span style="color:#b91c1c;">⚠ ' + escHtml(errors.join(' | ')) + ' (data angka tetap aman tersimpan)</span> ' +
        '<button type="button" id="btnRetryBg" class="btn btn-outline btn-sm" style="margin-left:6px;">↻ Coba buat ulang</button>';
      const btnRetry = $('btnRetryBg');
      if (btnRetry) {
        btnRetry.addEventListener('click', function () {
          uploadFotoDanPdfBg(keyUnik, filesToUpload, sessionToken);
        });
      }
    }
  }

  async function onSaveHandover() {
    const payload = collectHandoverPayload();
    if (!payload.TANGGAL) { toast('Tanggal wajib diisi.', 'error'); return; }
    if (!payload.NAMA_KASIR) { toast('Nama kasir wajib diisi.', 'error'); return; }
    if (!payload.NO_ID_KASIR) { toast('No. ID Kasir POS wajib diisi.', 'error'); return; }

    // 1. Validasi selisih janggal (minus atau > Rp 20.000)
    const m = recalcHandover();
    const selisihJanggal = m.totalSelisih < 0 || Math.abs(m.totalSelisih) > 20000;
    if (selisihJanggal && !payload.CATATAN) {
      $('hoSelisihWarn').classList.remove('hidden');
      $('hoCatatan').focus();
      toast('Ada selisih janggal. Wajib isi Catatan Handover terlebih dahulu.', 'error');
      return;
    }

    // 2. Konfirmasi tanggal pintar
    const tglObj = new Date(payload.TANGGAL + 'T00:00:00');
    const teksTgl = tglObj.toLocaleDateString('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    const todayIso = getTodayLocalIso();
    const shiftObj = (state.bootstrap && state.bootstrap.shifts || []).find(function (s) {
      return s.kode === state.selectedShiftKode;
    });
    const teksShift = shiftObj ? (shiftObj.hok + ' (' + shiftObj.nama + ')') : state.selectedShiftKode;
    const bedaTanggal = payload.TANGGAL !== todayIso
      ? '\n\n⚠ PERHATIAN: Tanggal ini BERBEDA dengan hari ini (' + todayIso + ').'
      : '';

    if (!confirm('Simpan data ' + teksShift + '\nuntuk tanggal:\n\n' + teksTgl + bedaTanggal + '\n\nPastikan tanggal & shift sudah benar.')) {
      return;
    }

    const btn = $('btnSaveHandover');
    btn.disabled = true;
    setLoading(true);

    try {
      const sessionToken = state.session ? state.session.token : null;
      const filesToUpload = state.pendingFiles.slice(); // salin antrian foto

      // Tahap 1: Simpan angka dulu agar cepat
      const res = await runGas('submitHandover', payload, sessionToken);
      state.lastSavedKeyUnik = res.keyUnik;
      state.pendingFiles = [];
      renderPhotoThumbs();
      $('btnExportPdf').disabled = false;

      let html =
        '<strong>Berhasil disimpan (' + escHtml(res.mode) + ')</strong><br>' +
        'KEY_UNIK: <span class="num">' + escHtml(res.keyUnik) + '</span> · ' +
        'Omzet Net: <strong class="num">' + formatRp(res.metrics.OMZET_NET) + '</strong> · ' +
        'Surplus/Selisih: <strong class="num">' + formatRp(res.metrics.SURPLUS) + '</strong>';

      if (res.deductionApplied && res.deductionApplied.applied) {
        html += '<br>Auto-kurang diterapkan dari: <strong>' + escHtml(res.deductionApplied.matchedShifts.join(', ')) + '</strong> (ID ' + escHtml(res.deductionApplied.noIdKasir) + ').';
      }
      if (res.deductionApplied && res.deductionApplied.warnings && res.deductionApplied.warnings.length > 0) {
        html += '<br><span style="color:#92400e;">Peringatan: ' + res.deductionApplied.warnings.map(escHtml).join(' | ') + '</span>';
      }

      const box = $('hoResultBox');
      box.innerHTML = html;
      box.classList.remove('hidden');
      toast('Handover ' + res.keyUnik + ' tersimpan!', 'success');
      showReceiptModal(res, payload);
      scheduleDuplicateCheck();

      // Tahap 2: Upload foto & buat PDF di latar belakang (tanpa menahan tombol simpan)
      uploadFotoDanPdfBg(res.keyUnik, filesToUpload, sessionToken);
    } catch (err) {
      if (!handleAuthError(err)) {
        toast('Gagal menyimpan: ' + err.message, 'error');
      }
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  async function onExportPdf(keyUnikOverride) {
    const keyUnik = keyUnikOverride || state.lastSavedKeyUnik;
    if (!keyUnik) { toast('Simpan handover terlebih dahulu.', 'warn'); return; }
    setLoading(true);
    try {
      const res = await runGas('exportHandoverPdf', keyUnik, state.session ? state.session.token : null);
      toast('PDF berhasil dibuat!', 'success');
      const box = $('hoResultBox');
      if (!keyUnikOverride && res.pdfUrl) {
        box.innerHTML += '<br><a href="' + escHtml(res.pdfUrl) + '" target="_blank" rel="noopener"><strong>Buka PDF Handover</strong></a>';
        box.classList.remove('hidden');
      }
      if (res.pdfUrl) {
        window.open(res.pdfUrl, '_blank', 'noopener');
      }
      if (state.activeView === 'pantau' && state.session) {
        loadMonitoring();
      }
    } catch (err) {
      toast('Gagal ekspor PDF: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function buildWaSummary() {
    const p = collectHandoverPayload();
    const m = recalcHandover();
    const shiftObj = (state.bootstrap && state.bootstrap.shifts || []).find(function (s) {
      return s.kode === state.selectedShiftKode;
    });
    const shiftLabel = shiftObj ? (shiftObj.hok + ' (' + shiftObj.nama + ')') : state.selectedShiftKode;
    const lines = [
      '*LEMBAR HANDOVER KASIR — BJBAHM*',
      'Tanggal: ' + (p.TANGGAL || '-'),
      'Shift: ' + shiftLabel,
      'Kasir: ' + (p.NAMA_KASIR || '-') + ' (ID: ' + (p.NO_ID_KASIR || '-') + ')',
      'Modal: ' + formatRp(p.MODAL),
      '---------------------------',
      'Total POS: ' + formatRp(m.totalPos),
      'Total Aktual: ' + formatRp(m.totalAktual),
      'Non-Cash POS: ' + formatRp(m.nonCashPos),
      'Non-Cash Aktual: ' + formatRp(m.nonCashAktual),
      'Selisih Cash: ' + formatRp(m.selisihCash),
      'Selisih Non-Cash: ' + formatRp(m.selisihNonCash),
      '*TOTAL SELISIH / SURPLUS: ' + formatRp(m.totalSelisih) + '*',
      '*OMZET NET: ' + formatRp(m.omzetNet) + '*',
    ];
    if (p.CATATAN) lines.push('Catatan: ' + p.CATATAN);
    return lines.join('\n');
  }

 function showReceiptModal(res, payload) {
    const m = res.metrics || {};
    const jam = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    $('receiptBody').innerHTML =
      '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:12px;background:#f8fafc;">' +
        '<div style="font-weight:800;font-size:15px;">LEMBAR HANDOVER KASIR — BJBAHM</div>' +
        '<div class="small text-muted">Tersimpan pukul ' + escHtml(jam) + ' · KEY: <span class="num">' + escHtml(res.keyUnik) + '</span></div>' +
        '<hr style="border:none;border-top:1px dashed #cbd5e1;margin:8px 0;">' +
        '<div class="shift-kv">' +
          '<span class="k">Tanggal</span><span class="v num">' + escHtml(payload.TANGGAL) + '</span>' +
          '<span class="k">Kasir</span><span class="v">' + escHtml(payload.NAMA_KASIR) + ' (' + escHtml(payload.NO_ID_KASIR) + ')</span>' +
          '<span class="k">Modal</span><span class="v num">' + formatRp(payload.MODAL) + '</span>' +
          '<span class="k">Total POS</span><span class="v num">' + formatRp(m.TOTAL_POS) + '</span>' +
          '<span class="k">Total Aktual</span><span class="v num">' + formatRp(m.TOTAL_AKTUAL) + '</span>' +
          '<span class="k">Total Selisih</span><span class="v num text-' + formatDiffClass(m.SURPLUS) + '">' + formatRp(m.SURPLUS) + '</span>' +
          '<span class="k">Omzet Net</span><span class="v num">' + formatRp(m.OMZET_NET) + '</span>' +
        '</div>' +
      '</div>';
    openModal('modalReceipt');
  }

  function resetHandoverForm() {
    document.querySelectorAll('#view-handover .ho-enter').forEach(function (i) { i.value = ''; });
    $('hoCatatan').value = '';
    $('hoAlasanOverwrite').value = '';
    $('hoResultBox').classList.add('hidden');
    $('hoAiStatusBar').classList.add('hidden');
    state.pendingFiles = [];
    state.lastSavedFotoUrl = '';
    state.lastAiResult = null;
    renderPhotoThumbs();
    recalcHandover();
    toast('Form direset.', 'info');
  }

  // ==========================================================================
  // AI KOREKSI STRUK (GEMINI VISION)
  // ==========================================================================
  async function runAiStrukAnalysis(imageList) {
    if (!imageList || imageList.length === 0) {
      toast('Pilih foto struk terlebih dahulu.', 'warn');
      return;
    }

    const btn = $('btnAiScanStruk');
    const bar = $('hoAiStatusBar');
    btn.disabled = true;
    bar.textContent = 'Menganalisis ' + imageList.length + ' foto struk dengan Gemini Vision AI...';
    bar.className = 'alert alert-info';
    bar.classList.remove('hidden');
    setLoading(true);

    try {
      const currentPayload = collectHandoverPayload();
      const sessionToken = state.session ? state.session.token : null;
      const res = await runGas(
        'cekStrukDenganAI',
        imageList.slice(0, 3).map(function (f) {
          return { name: f.name, mimeType: f.mimeType, base64: f.base64 };
        }),
        currentPayload,
        sessionToken
      );
      state.lastAiResult = res;
      renderAiResultModal(res);
      bar.textContent =
        'AI selesai (' + res.detectedChannelCount + ' kanal POS terbaca, ' +
        res.diffCount + ' field berbeda/baru). Periksa popup hasil koreksi.';
      bar.className = 'alert ' + (res.diffCount > 0 ? 'alert-warn' : 'alert-success');
      openModal('modalAiResult');
    } catch (err) {
      bar.textContent = 'Gagal analisis AI: ' + err.message;
      bar.className = 'alert alert-danger';
      if (!handleAuthError(err)) {
        toast('AI Koreksi Struk gagal: ' + err.message, 'error');
      }
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  function renderAiResultModal(res) {
    const ex = res.extracted || {};
    $('aiMetaSummary').innerHTML =
      '<strong>ID Kasir AI:</strong> <span class="num">' + escHtml(ex.NO_ID_KASIR || '—') + '</span>' +
      (ex.NAMA_ID_KASIR ? ' (' + escHtml(ex.NAMA_ID_KASIR) + ')' : '') +
      ' · <strong>Tanggal:</strong> <span class="num">' + escHtml(ex.TANGGAL || '—') + '</span>' +
      ' · <strong>Keyakinan:</strong> ' + escHtml(ex.CONFIDENCE || 'MEDIUM') +
      ' · <strong>Model:</strong> <span class="num">' + escHtml(res.model || '') + '</span>';

    const checkEl = $('aiCheckAlert');
    if (ex.TOTAL_POS_STRUK !== null) {
      if (res.totalCheckOk) {
        checkEl.innerHTML =
          '<strong>Cross-check Struk Cocok:</strong> Jumlah 8 kanal AI (<span class="num">' + formatRp(res.extractedChannelSum) +
          '</span>) sesuai dengan Total Struk (<span class="num">' + formatRp(ex.TOTAL_POS_STRUK) + '</span>).';
        checkEl.className = 'alert alert-success';
      } else {
        checkEl.innerHTML =
          '<strong>Perlu Dicek:</strong> Jumlah 8 kanal AI (<span class="num">' + formatRp(res.extractedChannelSum) +
          '</span>) berbeda <span class="num">' + formatRp(res.totalCheckDiff) +
          '</span> dari Total Struk (<span class="num">' + formatRp(ex.TOTAL_POS_STRUK) + '</span>). Periksa kemungkinan baris terpotong/belum terbaca.';
        checkEl.className = 'alert alert-warn';
      }
      checkEl.classList.remove('hidden');
    } else {
      checkEl.classList.add('hidden');
    }

    const comps = res.comparisons || [];
    if (comps.length === 0) {
      $('aiCompareBody').innerHTML = '<tr><td colspan="5" class="text-muted">Tidak ada field yang terbaca dari foto ini.</td></tr>';
    } else {
      $('aiCompareBody').innerHTML = comps.map(function (c, idx) {
        const canApply = c.aiValue !== null;
        const checked = c.status === 'DIFF' || c.status === 'AI_ONLY';
        const formDisp = c.type === 'money' ? formatRp(c.formValue) : (c.formValue || '—');
        const aiDisp = c.aiValue === null ? '—' : (c.type === 'money' ? formatRp(c.aiValue) : c.aiValue);
        const badgeCls =
          c.status === 'MATCH' ? 'badge-disetujui' :
          c.status === 'DIFF' ? 'badge-arsip' :
          c.status === 'AI_ONLY' ? 'badge-terkirim' : 'badge-empty';
        const badgeLbl =
          c.status === 'MATCH' ? 'COCOK' :
          c.status === 'DIFF' ? 'BEDA' :
          c.status === 'AI_ONLY' ? 'BARU' : 'HANYA FORM';

        return (
          '<tr>' +
            '<td><input type="checkbox" style="min-height:auto;width:16px;height:16px;" class="ai-chk" data-idx="' + idx + '" data-status="' + escHtml(c.status) + '"' +
              (canApply ? '' : ' disabled') + (canApply && checked ? ' checked' : '') + '></td>' +
            '<td><strong>' + escHtml(c.field) + '</strong></td>' +
            '<td class="r num">' + escHtml(formDisp) + '</td>' +
            '<td class="r num"><strong>' + escHtml(aiDisp) + '</strong></td>' +
            '<td><span class="badge ' + badgeCls + '">' + badgeLbl + '</span></td>' +
          '</tr>'
        );
      }).join('');
    }

    $('aiCatatanWrap').textContent = ex.CATATAN_AI ? ('Catatan AI: ' + ex.CATATAN_AI) : '';
  }

  function applySelectedAiFields() {
    if (!state.lastAiResult || !Array.isArray(state.lastAiResult.comparisons)) return;
    const comps = state.lastAiResult.comparisons;
    const fieldMap = {
      NO_ID_KASIR: 'hoNoIdKasir',
      NAMA_ID_KASIR: 'hoNamaIdKasir',
      VOUCHER: 'hoVoucher',
      COMPLIMENT: 'hoCompliment',
      RESERVASI: 'hoReservasi',
      SALAH_INPUT: 'hoSalahInput',
      PEMBATALAN_VOID: 'hoPembatalanVoid',
    };
    CHANNELS.forEach(function (ch) { fieldMap[ch.pos] = 'inp_' + ch.pos; });

    let appliedCount = 0;
    let idChanged = false;
    document.querySelectorAll('#aiCompareBody .ai-chk:checked').forEach(function (chk) {
      const c = comps[Number(chk.getAttribute('data-idx'))];
      if (!c || c.aiValue === null) return;
      const elId = fieldMap[c.field];
      const el = elId ? $(elId) : null;
      if (!el) return;

      el.value = c.type === 'money' ? String(c.aiValue) : String(c.aiValue);
      appliedCount++;
      if (c.field === 'NO_ID_KASIR') {
        idChanged = true;
        // Coba sinkronkan dropdown kasir jika cocok string exact
        const kasirSel = $('hoKasirSelect');
        for (let i = 0; i < kasirSel.options.length; i++) {
          if (kasirSel.options[i].value === String(c.aiValue)) {
            kasirSel.selectedIndex = i;
            if (!$('hoNamaKasir').value.trim()) {
              $('hoNamaKasir').value = kasirSel.options[i].dataset.namaLengkap || '';
            }
            if (!$('hoNamaIdKasir').value.trim() && kasirSel.options[i].dataset.namaIdPos) {
              $('hoNamaIdKasir').value = kasirSel.options[i].dataset.namaIdPos;
            }
            break;
          }
        }
      }
    });

    recalcHandover();
    if (idChanged) scheduleDuplicateCheck();
    closeModal('modalAiResult');
    toast(appliedCount + ' field hasil AI diterapkan ke form.', 'success');
  }

  // ==========================================================================
  // REKAP HARIAN
  // ==========================================================================
  function recalcRekapPreview() {
    const omzetCash = (state.monitoring && state.monitoring.summary && state.monitoring.tanggal === $('rekapTanggal').value)
      ? state.monitoring.summary.OMZET_CASH
      : 0;
    const lain2 = parseMoney($('rkPendapatanLain2').value);
    const cicilan = parseMoney($('rkCicilanSetoran').value);
    const setoranBank = omzetCash + lain2;
    const onHand = setoranBank - cicilan;
    $('rkSetoranBank').textContent = formatRp(setoranBank);
    $('rkOnHandOmzet').textContent = formatRp(onHand);
  }

  async function loadRekapDate() {
    if (!state.session) return;
    const tgl = $('rekapTanggal').value || getTodayLocalIso();
    setLoading(true);
    try {
      const res = await runGas('getMonitoringData', tgl, state.session.token);
      state.monitoring = res;
      const rk = res.rekapHarian;
      $('rekapKeyInfo').textContent = 'KEY_HARIAN: ' + rk.KEY_HARIAN;
      $('rkTotalOmzet').textContent = formatRp(res.summary.TOTAL_OMZET);
      $('rkOmzetNet').textContent = formatRp(res.summary.OMZET_NET);
      $('rkCicilanSetoran').value = rk.CICILAN_SETORAN || '';
      $('rkPendapatanParkir').value = rk.PENDAPATAN_PARKIR || '';
      $('rkPendapatanLain2').value = rk.PENDAPATAN_LAIN2 || '';
      $('rkReservasi').value = rk.RESERVASI || '';
      $('rkCatatan').value = rk.CATATAN || '';
      $('rkAlasan').value = '';
      $('rkMetaInfo').textContent = rk.EXISTS
        ? 'Terakhir diperbarui oleh ' + rk.UPDATED_BY + ' pada ' + rk.UPDATED_AT
        : 'Belum ada data REKAP_HARIAN untuk tanggal ini.';
      recalcRekapPreview();
    } catch (err) {
      if (!handleAuthError(err)) toast('Gagal memuat rekap: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function onSaveRekap() {
    if (!state.session) { switchView('pantau'); return; }
    const payload = {
      TANGGAL: $('rekapTanggal').value,
      CICILAN_SETORAN: parseMoney($('rkCicilanSetoran').value),
      PENDAPATAN_PARKIR: parseMoney($('rkPendapatanParkir').value),
      PENDAPATAN_LAIN2: parseMoney($('rkPendapatanLain2').value),
      RESERVASI: parseMoney($('rkReservasi').value),
      CATATAN: $('rkCatatan').value.trim(),
      ALASAN: $('rkAlasan').value.trim(),
    };
    const btn = $('btnSaveRekap');
    btn.disabled = true;
    setLoading(true);
    try {
      const res = await runGas('submitRekapHarian', payload, state.session.token);
      toast('Rekap Harian ' + res.keyHarian + ' tersimpan (' + res.mode + ').', 'success');
      await loadRekapDate();
    } catch (err) {
      if (!handleAuthError(err)) toast('Gagal simpan rekap: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  // ==========================================================================
  // PANTAU MANAGER & AUTH
  // ==========================================================================
  async function onLoginSubmit(e) {
    e.preventDefault();
    const idManager = $('loginManagerSelect').value;
    const pin = $('loginPin').value.trim();
    const errBox = $('loginError');
    errBox.classList.add('hidden');

    if (!idManager || !/^\d{6}$/.test(pin)) {
      errBox.textContent = 'Pilih Manager dan masukkan PIN 6 digit angka.';
      errBox.classList.remove('hidden');
      return;
    }

    const btn = $('btnDoLogin');
    btn.disabled = true;
    setLoading(true);
    try {
      const res = await runGas('loginManager', idManager, pin);
      if (!res || !res.ok) {
        errBox.textContent = (res && res.error) || 'Login gagal.';
        errBox.classList.remove('hidden');
        $('loginPin').value = '';
        return;
      }
      saveSession(res.session);
      $('loginPin').value = '';
      toast('Selamat datang, ' + (res.session.dropdownNama || res.session.namaLengkap), 'success');
      await loadMonitoring();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  async function doLogout() {
    const token = state.session ? state.session.token : '';
    saveSession(null);
    state.monitoring = null;
    if (token) {
      try { await runGas('logoutManager', token); } catch (e) {}
    }
    toast('Anda telah keluar.', 'info');
  }

  function statusBadge(status) {
    const s = String(status || 'BELUM_INPUT').toUpperCase();
    if (s === 'DISETUJUI') return '<span class="badge badge-disetujui">DISETUJUI</span>';
    if (s === 'REVISI') return '<span class="badge badge-revisi">REVISI</span>';
    if (s === 'TERKIRIM') return '<span class="badge badge-terkirim">TERKIRIM</span>';
    return '<span class="badge badge-empty">BELUM INPUT</span>';
  }

  async function loadMonitoring() {
    if (!state.session) return;
    const tgl = $('pmTanggal').value || getTodayLocalIso();
    setLoading(true);
    try {
      const res = await runGas('getMonitoringData', tgl, state.session.token);
      state.monitoring = res;

      $('pmKpiProgress').textContent = res.summary.submittedCount + ' / ' + res.summary.totalShifts + ' (' + res.summary.approvedCount + ' OK)';
      $('pmKpiOmzet').textContent = formatRp(res.summary.TOTAL_OMZET);
      $('pmKpiOmzetNet').textContent = formatRp(res.summary.OMZET_NET);
      const spEl = $('pmKpiSurplus');
      spEl.textContent = formatRp(res.summary.SURPLUS);
      spEl.className = 'kpi-val num ' + formatDiffClass(res.summary.SURPLUS);
      $('pmKpiOnHand').textContent = formatRp(res.summary.ON_HAND_OMZET);

      const isSuperAdmin = Boolean(res.viewer && res.viewer.isSuperAdmin);

      // Kartu 4 Shift
      $('pmShiftCards').innerHTML = res.shifts.map(function (sh) {
        if (!sh.filled) {
          return (
            '<div class="shift-card">' +
              '<div class="shift-card-head">' +
                '<div><strong>' + escHtml(sh.hok) + '</strong><div class="small text-muted">' + escHtml(sh.nama) + '</div></div>' +
                statusBadge('BELUM_INPUT') +
              '</div>' +
              '<div class="small text-muted">Belum ada laporan handover masuk untuk shift ini.</div>' +
            '</div>'
          );
        }
        const d = sh.data;
        const links = [];
        if (d.LINK_FOTO_PENDUKUNG) {
          links.push('<a href="' + escHtml(d.LINK_FOTO_PENDUKUNG) + '" target="_blank" rel="noopener">Foto Bukti</a>');
        }
        if (d.LINK_PDF_HANDOVER) {
          links.push('<a href="' + escHtml(d.LINK_PDF_HANDOVER) + '" target="_blank" rel="noopener">PDF Handover</a>');
        }
        return (
          '<div class="shift-card">' +
            '<div class="shift-card-head">' +
              '<div><strong>' + escHtml(sh.hok) + ' — ' + escHtml(sh.nama) + '</strong>' +
              '<div class="small text-muted">' + escHtml(d.NAMA_KASIR) + ' (ID: <span class="num">' + escHtml(d.NO_ID_KASIR) + '</span>)</div></div>' +
              statusBadge(sh.status) +
            '</div>' +
            '<div class="shift-kv">' +
              '<span class="k">Total POS</span><span class="v num">' + formatRp(d.TOTAL_POS) + '</span>' +
              '<span class="k">Total Aktual</span><span class="v num">' + formatRp(d.TOTAL_AKTUAL) + '</span>' +
              '<span class="k">Surplus / Selisih</span><span class="v num text-' + formatDiffClass(d.SURPLUS) + '">' + formatRp(d.SURPLUS) + '</span>' +
              '<span class="k">Omzet Net</span><span class="v num">' + formatRp(d.OMZET_NET) + '</span>' +
              (d.DISETUJUI_OLEH ? '<span class="k">Disetujui oleh</span><span class="v">' + escHtml(d.DISETUJUI_OLEH) + '</span>' : '') +
              (d.CATATAN ? '<span class="k">Catatan</span><span class="v" style="font-weight:500;">' + escHtml(d.CATATAN) + '</span>' : '') +
              (links.length ? '<span class="k">Dokumen</span><span class="v">' + links.join(' · ') + '</span>' : '') +
            '</div>' +
            '<div class="btn-row mt-8">' +
              '<button type="button" class="btn btn-success btn-sm" data-dec="DISETUJUI" data-key="' + escHtml(sh.keyUnik) + '">Setujui</button>' +
              '<button type="button" class="btn btn-warn btn-sm" data-dec="REVISI" data-key="' + escHtml(sh.keyUnik) + '">Revisi</button>' +
              '<button type="button" class="btn btn-outline btn-sm" data-correct="' + escHtml(sh.keyUnik) + '">Koreksi</button>' +
              '<button type="button" class="btn btn-outline btn-sm" data-pdf="' + escHtml(sh.keyUnik) + '">PDF</button>' +
              (isSuperAdmin ? '<button type="button" class="btn btn-danger btn-sm" data-dec="ARSIP" data-key="' + escHtml(sh.keyUnik) + '">Arsip</button>' : '') +
            '</div>' +
          '</div>'
        );
      }).join('');

      // Bind aksi kartu shift
      $('pmShiftCards').querySelectorAll('[data-dec]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openDecisionModal(btn.getAttribute('data-key'), btn.getAttribute('data-dec'));
        });
      });
      $('pmShiftCards').querySelectorAll('[data-correct]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openCorrectionModal(btn.getAttribute('data-correct'));
        });
      });
      $('pmShiftCards').querySelectorAll('[data-pdf]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          onExportPdf(btn.getAttribute('data-pdf'));
        });
      });

      // Tabel 8 kanal harian
      $('pmChannelTableBody').innerHTML = (res.channelTotals || []).map(function (c) {
        const meta = CHANNELS.find(function (x) { return x.key === c.key; });
        return (
          '<tr>' +
            '<td><strong>' + escHtml(meta ? meta.label : c.key) + '</strong></td>' +
            '<td class="r num">' + formatRp(c.pos) + '</td>' +
            '<td class="r num">' + formatRp(c.aktual) + '</td>' +
            '<td class="r num text-' + formatDiffClass(c.selisih) + '"><strong>' + formatRp(c.selisih) + '</strong></td>' +
          '</tr>'
        );
      }).join('');

      // Riwayat Koreksi
      const hist = res.riwayatKoreksi || [];
      if (hist.length === 0) {
        $('pmHistoryWrap').innerHTML = '<div class="small text-muted">Belum ada riwayat koreksi/approval untuk tanggal ini.</div>';
      } else {
        $('pmHistoryWrap').innerHTML =
          '<div class="table-wrap"><table><thead><tr>' +
            '<th>Waktu</th><th>Shift Key</th><th>Aktor</th><th>Aksi</th><th>Alasan</th>' +
          '</tr></thead><tbody>' +
          hist.map(function (h) {
            return (
              '<tr>' +
                '<td class="num">' + escHtml(h.TIMESTAMP_KOREKSI) + '</td>' +
                '<td class="num">' + escHtml(h.KEY_UNIK) + '</td>' +
                '<td>' + escHtml(h.MANAGER_ID) + '</td>' +
                '<td><span class="badge badge-terkirim">' + escHtml(h.JENIS_AKSI) + '</span></td>' +
                '<td>' + escHtml(h.ALASAN) + '</td>' +
              '</tr>'
            );
          }).join('') +
          '</tbody></table></div>';
      }
    } catch (err) {
      if (!handleAuthError(err)) toast('Gagal memuat pantau: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function openDecisionModal(keyUnik, decision) {
    state.pendingDecision = { keyUnik: keyUnik, decision: decision };
    const req = decision === 'REVISI' || decision === 'ARSIP';
    $('decModalTitle').textContent =
      decision === 'DISETUJUI' ? 'Setujui Handover' :
      decision === 'REVISI' ? 'Minta Revisi Handover' : 'Arsipkan Handover (Soft Delete)';
    $('decModalInfo').textContent = 'Target: ' + keyUnik + (decision === 'ARSIP' ? ' (khusus SUPER_ADMIN)' : '');
    $('decAlasanReq').style.display = req ? 'inline' : 'none';
    $('decAlasan').value = '';
    $('decError').classList.add('hidden');
    $('btnConfirmDecision').className =
      'btn ' + (decision === 'DISETUJUI' ? 'btn-success' : decision === 'REVISI' ? 'btn-warn' : 'btn-danger');
    openModal('modalDecision');
  }

  async function onConfirmDecision() {
    if (!state.pendingDecision || !state.session) return;
    const keyUnik = state.pendingDecision.keyUnik;
    const decision = state.pendingDecision.decision;
    const alasan = $('decAlasan').value.trim();

    if ((decision === 'REVISI' || decision === 'ARSIP') && !alasan) {
      $('decError').textContent = 'Alasan wajib diisi untuk aksi ' + decision + '.';
      $('decError').classList.remove('hidden');
      return;
    }

    const btn = $('btnConfirmDecision');
    btn.disabled = true;
    setLoading(true);
    try {
      await runGas('updateHandoverStatus', keyUnik, decision, alasan, state.session.token);
      closeModal('modalDecision');
      toast('Status ' + keyUnik + ' diperbarui ke ' + decision + '.', 'success');
      await loadMonitoring();
    } catch (err) {
      if (!handleAuthError(err)) {
        $('decError').textContent = err.message;
        $('decError').classList.remove('hidden');
      }
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  function openCorrectionModal(keyUnik) {
    if (!state.monitoring) return;
    const sh = state.monitoring.shifts.find(function (s) { return s.keyUnik === keyUnik; });
    if (!sh || !sh.data) return;

    state.editingShift = sh;
    $('corModalTitle').textContent = 'Koreksi ' + sh.hok + ' (' + keyUnik + ')';
    $('corAlasan').value = '';
    $('corCatatan').value = sh.data.CATATAN || '';
    $('corError').classList.add('hidden');

    const fields = ['MODAL', 'VOUCHER', 'COMPLIMENT', 'RESERVASI', 'SALAH_INPUT', 'PEMBATALAN_VOID'];
    CHANNELS.forEach(function (ch) { fields.push(ch.pos, ch.act); });

    $('corFieldsWrap').innerHTML = fields.map(function (f) {
      return (
        '<div class="field">' +
          '<label>' + escHtml(f) + '</label>' +
          '<input type="text" class="input-money" inputmode="numeric" data-cor-field="' + escHtml(f) + '" value="' + escHtml(sh.data[f] || 0) + '">' +
        '</div>'
      );
    }).join('');
    openModal('modalCorrect');
  }

  async function onSaveCorrection() {
    if (!state.editingShift || !state.session) return;
    const alasan = $('corAlasan').value.trim();
    if (!alasan) {
      $('corError').textContent = 'Alasan koreksi wajib diisi.';
      $('corError').classList.remove('hidden');
      return;
    }

    const base = Object.assign({}, state.editingShift.data);
    base.SHIFT = state.editingShift.kode;
    base.CATATAN = $('corCatatan').value.trim();
    // Saat koreksi langsung di baris yang sudah net, matikan auto-deduct agar tidak double-kurang
    base.AUTO_DEDUCT_DUPLICATE_ID = false;

    $('corFieldsWrap').querySelectorAll('[data-cor-field]').forEach(function (inp) {
      base[inp.getAttribute('data-cor-field')] = parseMoney(inp.value);
    });

    const btn = $('btnSaveCorrection');
    btn.disabled = true;
    setLoading(true);
    try {
      await runGas('submitManagerCorrection', base, alasan, state.session.token);
      closeModal('modalCorrect');
      toast('Koreksi berhasil disimpan & dicatat di RIWAYAT_KOREKSI.', 'success');
      await loadMonitoring();
    } catch (err) {
      if (!handleAuthError(err)) {
        $('corError').textContent = err.message;
        $('corError').classList.remove('hidden');
      }
    } finally {
      btn.disabled = false;
      setLoading(false);
    }
  }

  // ==========================================================================
  // EVENT BINDING
  // ==========================================================================
  document.addEventListener('DOMContentLoaded', function () {
    // Navigasi
    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', function () { switchView(btn.getAttribute('data-nav')); });
    });
    document.querySelectorAll('[data-open-login]').forEach(function (btn) {
      btn.addEventListener('click', function () { switchView('pantau'); });
    });
    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () { closeModal(btn.getAttribute('data-close-modal')); });
    });

    // Handover events
    $('hoTanggal').addEventListener('change', function () { updateKeyBadge(); scheduleDuplicateCheck(); });
    $('hoNoIdKasir').addEventListener('input', scheduleDuplicateCheck);
    $('hoKasirSelect').addEventListener('change', function () {
      const sel = $('hoKasirSelect');
      const opt = sel.options[sel.selectedIndex];
      if (!sel.value) return;
      $('hoNoIdKasir').value = sel.value;
      $('hoNamaIdKasir').value = opt.dataset.namaIdPos || '';
      $('hoNamaKasir').value = opt.dataset.namaLengkap || opt.dataset.namaIdPos || '';
      scheduleDuplicateCheck();
    });

    $('btnPickFoto').addEventListener('click', function () { $('hoFotoInput').click(); });
    $('hoFotoInput').addEventListener('change', async function (ev) {
      const files = Array.from(ev.target.files || []);
      if (files.length === 0) return;
      const slots = Math.max(0, 10 - state.pendingFiles.length);
      if (slots === 0) { toast('Maksimal 10 foto.', 'warn'); ev.target.value = ''; return; }
      setLoading(true);
      try {
        const sliced = files.slice(0, slots);
        for (let i = 0; i < sliced.length; i++) {
          const compressed = await compressImage(sliced[i]);
          state.pendingFiles.push(compressed);
        }
        renderPhotoThumbs();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        ev.target.value = '';
        setLoading(false);
      }
    });

    $('btnSaveHandover').addEventListener('click', onSaveHandover);
    $('btnAiScanStruk').addEventListener('click', function () {
      if (state.pendingFiles.length > 0 && confirm('Gunakan foto bukti yang sudah dipilih (' + Math.min(state.pendingFiles.length, 3) + ' foto) untuk AI Koreksi Struk?\n\nKlik Batal untuk memilih foto struk baru.')) {
        runAiStrukAnalysis(state.pendingFiles);
      } else {
        $('hoAiFotoInput').click();
      }
    });
    $('hoAiFotoInput').addEventListener('change', async function (ev) {
      const files = Array.from(ev.target.files || []);
      if (files.length === 0) return;
      setLoading(true);
      try {
        const sliced = files.slice(0, 3);
        const compressedList = [];
        for (let i = 0; i < sliced.length; i++) {
          compressedList.push(await compressImage(sliced[i]));
        }
        ev.target.value = '';
        await runAiStrukAnalysis(compressedList);
      } catch (err) {
        toast(err.message, 'error');
        ev.target.value = '';
        setLoading(false);
      }
    });
    $('btnAiSelectAllDiff').addEventListener('click', function () {
      document.querySelectorAll('#aiCompareBody .ai-chk:not(:disabled)').forEach(function (chk) {
        const st = chk.getAttribute('data-status');
        chk.checked = (st === 'DIFF' || st === 'AI_ONLY');
      });
    });
    $('btnApplyAi').addEventListener('click', applySelectedAiFields);
    $('btnExportPdf').addEventListener('click', function () { onExportPdf(); });
    $('btnShowSummary').addEventListener('click', function () {
      $('waSummaryText').textContent = buildWaSummary();
      openModal('modalSummary');
    });
    $('btnCopyWa').addEventListener('click', function () {
      const txt = $('waSummaryText').textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () {
          toast('Ringkasan WA disalin ke clipboard.', 'success');
        }).catch(function () {
          fallbackCopyText(txt);
        });
      } else {
        fallbackCopyText(txt);
      }
    });
    $('btnResetHandover').addEventListener('click', resetHandoverForm);

    // Rekap events
    $('btnLoadRekap').addEventListener('click', loadRekapDate);
    $('rekapTanggal').addEventListener('change', loadRekapDate);
    $('rkPendapatanLain2').addEventListener('input', recalcRekapPreview);
    $('rkCicilanSetoran').addEventListener('input', recalcRekapPreview);
    $('btnSaveRekap').addEventListener('click', onSaveRekap);

    // Pantau / Login events
    $('loginForm').addEventListener('submit', onLoginSubmit);
    $('btnLogout').addEventListener('click', doLogout);
    $('btnRefreshPantau').addEventListener('click', loadMonitoring);
    $('pmTanggal').addEventListener('change', loadMonitoring);
    $('btnConfirmDecision').addEventListener('click', onConfirmDecision);
    $('btnSaveCorrection').addEventListener('click', onSaveCorrection);

    initApp();
  });
})();

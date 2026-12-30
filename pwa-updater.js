/**
 * pwa-updater.js — Registrasi PWA HP & Auto-Update Otomatis sesuai GitHub Pages
 * Aktif hanya saat diakses lewat GitHub Pages / hosting HTTPS mandiri (tidak mengganggu GAS).
 */
(function (win, doc) {
  'use strict';

  var host = String((win.location && win.location.hostname) || '').toLowerCase();
  var proto = String((win.location && win.location.protocol) || '').toLowerCase();
  var isGasHost =
    host === 'script.google.com' ||
    host.indexOf('googleusercontent.com') !== -1 ||
    host.indexOf('script.googleusercontent.com') !== -1;

  if (isGasHost || (proto !== 'https:' && host !== 'localhost' && host !== '127.0.0.1')) {
    return;
  }

  var state = {
    currentVersion: String(win.__RSM_BUILD_VERSION__ || ''),
    latestVersion: '',
    deferredPrompt: null,
    swReg: null,
    updateReady: false,
    checking: false,
    applying: false,
    lastCheckMs: 0,
    bannerDismissedVersion: ''
  };

  var RELOAD_GUARD_KEY = 'rsm_pwa_last_reload_v1';

  function isStandaloneApp_() {
    try {
      if (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches) return true;
      if (win.navigator && win.navigator.standalone === true) return true;
      if (doc.referrer && doc.referrer.indexOf('android-app://') === 0) return true;
      if (typeof win.AndroidBridge !== 'undefined') return true;
    } catch (_e) {}
    return false;
  }

  function isIosDevice_() {
    var ua = String((win.navigator && win.navigator.userAgent) || '');
    var platform = String((win.navigator && win.navigator.platform) || '');
    var isTouchMac = platform === 'MacIntel' && win.navigator.maxTouchPoints > 1;
    return /iPhone|iPad|iPod/i.test(ua) || isTouchMac;
  }

  function isAndroidDevice_() {
    var ua = String((win.navigator && win.navigator.userAgent) || '');
    return /Android/i.test(ua);
  }

  function isUserActiveOnLoggedInPage_() {
    try {
      var dashEl = doc.getElementById('dashboard-page');
      if (dashEl && !dashEl.classList.contains('d-none')) return true;
      var umkmEl = doc.getElementById('publik-umkm-page');
      if (umkmEl && !umkmEl.classList.contains('d-none')) return true;
      var pubDashEl = doc.getElementById('publik-dashboard-page');
      if (pubDashEl && !pubDashEl.classList.contains('d-none')) return true;
      if (doc.querySelector('.modal.show')) return true;
      var userInp = doc.getElementById('user');
      var passInp = doc.getElementById('pass');
      if ((userInp && userInp.value.trim()) || (passInp && passInp.value)) return true;
    } catch (_e) {}
    return false;
  }

  function showToastNotice_(icon, title, text, timerMs) {
    if (typeof win.Swal !== 'undefined' && win.Swal && typeof win.Swal.fire === 'function') {
      return win.Swal.fire({
        toast: true,
        position: 'top-end',
        icon: icon || 'info',
        title: title || '',
        text: text || '',
        showConfirmButton: false,
        timer: timerMs || 3500,
        timerProgressBar: true
      });
    }
    return Promise.resolve();
  }

  function syncPwaButtons_() {
    var standalone = isStandaloneApp_();
    var installIds = [
      'btnWelcomeInstallPwa',
      'btnLoginInstallPwa',
      'btnPwaInstallHeader'
    ];
    for (var i = 0; i < installIds.length; i++) {
      var el = doc.getElementById(installIds[i]);
      if (!el) continue;
      if (standalone) {
        el.classList.add('d-none');
      } else {
        el.classList.remove('d-none');
      }
    }

    var checkBtn = doc.getElementById('btnPwaCheckUpdateHeader');
    if (checkBtn) {
      checkBtn.classList.remove('d-none');
      checkBtn.classList.add('d-inline-flex', 'align-items-center', 'justify-content-center');
    }

    var badge = doc.getElementById('badgePwaUpdateHeader');
    if (badge) {
      if (state.updateReady) badge.classList.remove('d-none');
      else badge.classList.add('d-none');
    }

    var verTag = doc.getElementById('rsmPwaVersionLabel');
    if (verTag && state.currentVersion) {
      verTag.textContent = 'v' + state.currentVersion;
      verTag.classList.remove('d-none');
    }
  }

  function renderUpdateFloatingBanner_(remoteVer) {
    if (!remoteVer || state.bannerDismissedVersion === remoteVer) return;
    var existing = doc.getElementById('rsmPwaUpdateToastBar');
    if (existing) {
      var verSpan = existing.querySelector('[data-rsm-new-ver]');
      if (verSpan) verSpan.textContent = 'v' + remoteVer;
      return;
    }

    var bar = doc.createElement('div');
    bar.id = 'rsmPwaUpdateToastBar';
    bar.style.cssText =
      'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:10950;' +
      'width:min(94vw,470px);background:linear-gradient(135deg,#0c3b66,#1e40af 55%,#0f172a);' +
      'color:#fff;border:1px solid rgba(56,189,248,0.75);border-radius:16px;' +
      'padding:11px 14px;box-shadow:0 16px 38px rgba(2,8,23,0.62);' +
      'display:flex;align-items:center;justify-content:space-between;gap:10px;font-family:inherit;';

    bar.innerHTML =
      '<div style="display:flex;align-items:center;gap:10px;min-width:0;">' +
      '<div style="width:34px;height:34px;border-radius:10px;flex-shrink:0;background:linear-gradient(135deg,#facc15,#f59e0b);color:#0f172a;display:flex;align-items:center;justify-content:center;font-weight:800;"><i class="fas fa-cloud-download-alt"></i></div>' +
      '<div style="min-width:0;">' +
      '<div style="font-size:0.82rem;font-weight:800;color:#fef08a;line-height:1.2;">Update Terbaru GitHub Tersedia</div>' +
      '<div style="font-size:0.71rem;color:rgba(226,232,240,0.92);">Versi <span data-rsm-new-ver>v' + remoteVer + '</span> siap dipasang otomatis.</div>' +
      '</div></div>' +
      '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
      '<button type="button" id="btnApplyRsmPwaUpdate" style="border:0;border-radius:999px;padding:6px 12px;font-size:0.74rem;font-weight:800;background:#facc15;color:#0f172a;cursor:pointer;white-space:nowrap;">Update Sekarang</button>' +
      '<button type="button" id="btnDismissRsmPwaUpdate" aria-label="Tutup" style="border:1px solid rgba(255,255,255,0.28);background:transparent;color:#e2e8f0;border-radius:999px;width:26px;height:26px;font-size:0.72rem;cursor:pointer;">&times;</button>' +
      '</div>';

    doc.body.appendChild(bar);

    var applyBtn = doc.getElementById('btnApplyRsmPwaUpdate');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        applyGitHubUpdateNow_(remoteVer, false);
      });
    }
    var dismissBtn = doc.getElementById('btnDismissRsmPwaUpdate');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        state.bannerDismissedVersion = remoteVer;
        if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
      });
    }
  }

  async function purgeRsmCachesAndActivateSw_() {
    try {
      if ('caches' in win) {
        var cacheNames = await win.caches.keys();
        await Promise.all(
          cacheNames
            .filter(function (k) { return k.indexOf('rsm-pwa-') === 0; })
            .map(function (k) { return win.caches.delete(k); })
        );
      }
    } catch (_e) {}

    try {
      if (state.swReg) {
        if (state.swReg.waiting) {
          state.swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await state.swReg.update();
      }
    } catch (_e2) {}
  }

  async function applyGitHubUpdateNow_(targetVersion, silentToast) {
    if (state.applying) return;
    state.applying = true;

    try {
      win.sessionStorage.setItem(
        RELOAD_GUARD_KEY,
        JSON.stringify({ version: targetVersion || state.latestVersion || 'next', ts: Date.now() })
      );
    } catch (_e) {}

    if (silentToast) {
      showToastNotice_('info', 'Memperbarui Sistem dari GitHub...', 'Memuat versi terbaru secara otomatis', 2200);
    }

    await purgeRsmCachesAndActivateSw_();

    setTimeout(function () {
      try {
        var url = new URL(win.location.href);
        url.searchParams.set('_ghu', String(Date.now()));
        win.location.replace(url.toString());
      } catch (_err) {
        win.location.reload();
      }
    }, 350);
  }

  function wasRecentlyReloadedFor_(targetVersion) {
    try {
      var raw = win.sessionStorage.getItem(RELOAD_GUARD_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.ts) return false;
      var within60s = Date.now() - Number(parsed.ts) < 60000;
      return within60s && (!targetVersion || parsed.version === targetVersion);
    } catch (_e) {
      return false;
    }
  }

  function handleDetectedNewVersion_(remoteVer, isManualCheck) {
    state.updateReady = true;
    state.latestVersion = remoteVer || state.latestVersion || 'baru';
    syncPwaButtons_();

    if (isManualCheck) {
      applyGitHubUpdateNow_(state.latestVersion, true);
      return;
    }

    // Jika sedang di halaman awal/login tanpa input form & belum baru reload, auto-update langsung
    if (!isUserActiveOnLoggedInPage_() && !wasRecentlyReloadedFor_(state.latestVersion)) {
      applyGitHubUpdateNow_(state.latestVersion, true);
      return;
    }

    renderUpdateFloatingBanner_(state.latestVersion);
  }

  async function cekUpdateAplikasiGitHub_(manual) {
    if (state.checking) return;
    var now = Date.now();
    if (!manual && now - state.lastCheckMs < 40000) return;

    state.checking = true;
    state.lastCheckMs = now;

    if (manual) {
      showToastNotice_('info', 'Memeriksa Update GitHub...', 'Menghubungkan ke server GitHub Pages', 1800);
    }

    try {
      if (state.swReg && typeof state.swReg.update === 'function') {
        state.swReg.update().catch(function () {});
      }

      var res = await fetch('./version.json?_ts=' + Date.now(), {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });

      if (!res || !res.ok) {
        if (manual) {
          showToastNotice_('warning', 'Gagal Memeriksa Update', 'Pastikan koneksi internet aktif.', 3000);
        }
        return;
      }

      var info = await res.json();
      var remoteVer = info && info.version ? String(info.version).trim() : '';

      if (remoteVer && state.currentVersion && remoteVer !== state.currentVersion) {
        if (!manual && wasRecentlyReloadedFor_(remoteVer)) {
          // CDN GitHub masih merespon HTML lama setelah auto-reload; tampilkan tombol manual agar tidak loop
          renderUpdateFloatingBanner_(remoteVer);
          return;
        }
        handleDetectedNewVersion_(remoteVer, Boolean(manual));
        return;
      }

      if (manual) {
        if (state.swReg && state.swReg.waiting) {
          handleDetectedNewVersion_(remoteVer || state.currentVersion, true);
          return;
        }
        showToastNotice_(
          'success',
          'Aplikasi Sudah Versi Terbaru',
          'Versi aktif: v' + (state.currentVersion || remoteVer || '-'),
          2800
        );
      }
    } catch (_err) {
      if (manual) {
        showToastNotice_('warning', 'Tidak Dapat Terhubung', 'Cek koneksi internet HP Anda.', 2800);
      }
    } finally {
      state.checking = false;
    }
  }

  function showManualInstallGuide_() {
    var isIos = isIosDevice_();
    var htmlBody = isIos
      ? '<div class="text-start small" style="line-height:1.6;">' +
        '<p class="mb-2">Agar aplikasi terpasang di Layar Utama iPhone / iPad dan <b>otomatis update sesuai GitHub</b>:</p>' +
        '<ol class="ps-3 mb-2">' +
        '<li>Buka link ini di browser <b>Safari</b> (bukan WhatsApp in-app browser).</li>' +
        '<li>Ketuk tombol <b>Bagikan (Share)</b> <i class="fas fa-share-square text-primary"></i> di bawah/atas layar.</li>' +
        '<li>Pilih <b>Tambah ke Layar Utama</b> (<i>Add to Home Screen</i>).</li>' +
        '<li>Ketuk <b>Tambah</b> di pojok kanan atas.</li>' +
        '</ol></div>'
      : '<div class="text-start small" style="line-height:1.6;">' +
        '<p class="mb-2">Jika dialog instalasi otomatis belum muncul di browser ini, pasang secara manual dalam 3 langkah:</p>' +
        '<ol class="ps-3 mb-2">' +
        '<li>Pastikan link dibuka lewat <b>Google Chrome / Edge</b> (jika dari WhatsApp, pilih <b>Buka di Chrome</b>).</li>' +
        '<li>Ketuk ikon menu titik tiga <b>(&vellip;)</b> di pojok kanan atas browser.</li>' +
        '<li>Pilih <b>Tambahkan ke layar utama</b> atau <b>Install aplikasi</b>, lalu konfirmasi <b>Install</b>.</li>' +
        '</ol>' +
        '<div class="alert alert-success py-2 px-3 mb-0 small"><i class="fas fa-sync-alt me-1"></i>Aplikasi di HP akan otomatis menyinkronkan pembaruan dari GitHub setiap kali dibuka.</div>' +
        '</div>';

    if (typeof win.Swal !== 'undefined' && win.Swal && typeof win.Swal.fire === 'function') {
      win.Swal.fire({
        icon: 'info',
        title: isIos ? 'Install di iPhone / iPad (Safari)' : 'Install Sistem Ronda di HP',
        html: htmlBody,
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#0c3b66'
      });
    } else {
      win.alert(
        isIos
          ? 'Di Safari iPhone: Ketuk Bagikan (Share) -> pilih Tambah ke Layar Utama (Add to Home Screen).'
          : 'Di Chrome Android: Ketuk titik tiga pojok kanan atas -> pilih Tambahkan ke layar utama / Install aplikasi.'
      );
    }
  }

  async function installAplikasiHpRsm_() {
    if (isStandaloneApp_()) {
      if (typeof win.Swal !== 'undefined' && win.Swal && typeof win.Swal.fire === 'function') {
        var ask = await win.Swal.fire({
          icon: 'success',
          title: 'Aplikasi Sudah Terpasang',
          html:
            '<div class="small">Sistem Ronda berjalan dalam mode Aplikasi HP.<br>Versi aktif: <b>v' +
            (state.currentVersion || '-') +
            '</b></div>',
          showCancelButton: true,
          confirmButtonText: 'Cek Update GitHub',
          cancelButtonText: 'Tutup',
          confirmButtonColor: '#0c3b66'
        });
        if (ask.isConfirmed) cekUpdateAplikasiGitHub_(true);
      }
      return;
    }

    if (state.deferredPrompt && typeof state.deferredPrompt.prompt === 'function') {
      try {
        state.deferredPrompt.prompt();
        var choice = await state.deferredPrompt.userChoice;
        state.deferredPrompt = null;
        if (choice && choice.outcome === 'accepted') {
          showToastNotice_('success', 'Menginstall ke HP...', 'Ikon Sistem Ronda sedang ditambahkan ke Layar Utama', 3200);
          syncPwaButtons_();
          return;
        }
      } catch (_err) {
        state.deferredPrompt = null;
      }
    }

    showManualInstallGuide_();
  }

  function registerServiceWorkerAndWatchers_() {
    if (!('serviceWorker' in win.navigator)) return;

    win.navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then(function (reg) {
        state.swReg = reg;

        if (reg.waiting && win.navigator.serviceWorker.controller) {
          handleDetectedNewVersion_(state.latestVersion || 'terbaru', false);
        }

        reg.addEventListener('updatefound', function () {
          var newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', function () {
            if (newWorker.state === 'installed' && win.navigator.serviceWorker.controller) {
              handleDetectedNewVersion_(state.latestVersion || 'terbaru', false);
            }
          });
        });

        setTimeout(function () {
          cekUpdateAplikasiGitHub_(false);
        }, 2500);

        setInterval(function () {
          cekUpdateAplikasiGitHub_(false);
        }, 10 * 60 * 1000);
      })
      .catch(function (_err) {});

    win.navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (state.applying) return;
      if (wasRecentlyReloadedFor_('')) return;
      if (!isUserActiveOnLoggedInPage_()) {
        try {
          win.sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({ version: 'sw-ctrl', ts: Date.now() }));
        } catch (_e) {}
        win.location.reload();
      }
    });
  }

  win.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    state.deferredPrompt = e;
    syncPwaButtons_();
  });

  win.addEventListener('appinstalled', function () {
    state.deferredPrompt = null;
    showToastNotice_('success', 'Berhasil Terpasang!', 'Sistem Ronda siap dibuka langsung dari Layar Utama HP.', 3500);
    syncPwaButtons_();
  });

  doc.addEventListener('visibilitychange', function () {
    if (doc.visibilityState === 'visible') {
      cekUpdateAplikasiGitHub_(false);
    }
  });

  win.addEventListener('focus', function () {
    cekUpdateAplikasiGitHub_(false);
  });

  win.installAplikasiHpRsm_ = installAplikasiHpRsm_;
  win.cekUpdateAplikasiGitHub_ = cekUpdateAplikasiGitHub_;
  win.isRsmAndroidOrStandalone_ = isStandaloneApp_;
  win.isRsmAndroidDevice_ = isAndroidDevice_;

  function init_() {
    // Bersihkan query cache-buster sementara setelah auto-update selesai
    try {
      var u = new URL(win.location.href);
      if (u.searchParams.has('_ghu')) {
        u.searchParams.delete('_ghu');
        win.history.replaceState({}, '', u.toString());
      }
    } catch (_e) {}

    syncPwaButtons_();
    registerServiceWorkerAndWatchers_();
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init_);
  } else {
    init_();
  }
})(window, document);

import { EN_MESSAGES } from './en.js';

export const SUPPORTED_LANGUAGES = ['id', 'en'];

const ID_MESSAGES = {
  'app.title': 'Rutinitas Hafiz',

  'onboarding.title': 'Pengaturan Awal',
  'onboarding.subtitle': 'Atur bahasa, format waktu, tema, dan respons ketukan sebelum memulai.',
  'onboarding.saveBtn': 'Simpan',

  'common.cancel': 'BATAL',
  'common.selectAll': 'PILIH SEMUA',
  'common.clearAll': 'HAPUS SEMUA',
  'common.dropdownAria': 'Pilihan Dropdown',

  'home.start': 'MULAI',
  'home.finish': 'SELESAI',
  'home.jumpStartAria': "Buka Al-Qur'an di awal rentang ini",
  'home.logHead': 'LOG',
  'home.checkScheduleAria': 'Buka tab Jadwal untuk memeriksa peringatan jadwal',
  'home.checkSchedule': 'CEK JADWAL →',
  'home.resetTimer': 'RESET',
  'home.resetTimerAria': 'Atur ulang timer',
  'home.prevSpanAria': 'Rentang sebelumnya',
  'home.nextSpanAria': 'Rentang berikutnya',
  'home.openIbadahStatsAria': 'Buka Ibadah & Statistik',

  'settings.helpAria': 'Panduan Aplikasi',

  'sched.dayAria': 'Pilih Hari Jadwal',
  'day.0': 'Minggu',
  'day.1': 'Senin',
  'day.2': 'Selasa',
  'day.3': 'Rabu',
  'day.4': 'Kamis',
  'day.5': 'Jumat',
  'day.6': 'Sabtu',
  'day.short0': 'MINGGU',
  'day.short1': 'SENIN',
  'day.short2': 'SELASA',
  'day.short3': 'RABU',
  'day.short4': 'KAMIS',
  'day.short5': 'JUMAT',
  'day.short6': 'SABTU',
  'sched.addActivity': '+ Tambah Aktivitas',
  'sched.vizDay': 'AKTIVITAS HARI TERPILIH',
  'sched.vizSafe': 'AMAN',
  'sched.profileLabel': 'Profil Jadwal Aktivitas',
  'sched.activePreset': 'Preset Aktif',
  'sched.profile1': 'Profil 1',
  'sched.profile2': 'Profil 2',
  'sched.profile3': 'Profil 3',
  'sched.profileHint': 'Mengganti preset daftar aktivitas saja. Progres hafalan dan waktu shalat tetap sama.',
  'sched.filterAria': 'Filter kategori jadwal',
  'sched.filterAll': 'Semua',
  'sched.filterHifz': 'Hafalan',
  'sched.filterReading': 'Bacaan',
  'sched.filterIbadah': 'Sunnah & Shalat',
  'sched.filterCustom': 'Aktivitas',
  'sched.ibadahBadgePrayer': 'IBADAH',
  'sched.ibadahBadgeSunnah': 'SUNNAH',
  'sched.ibadahBadgeFast': 'PUASA',
  'sched.rawatibSummary': '8 waktu · Subuh–Isya',
  'sched.sunnahDone': 'Selesai',
  'sched.sunnahMark': 'Tandai',

  'hifz.programMode': 'Mode Program Harian',
  'hifz.corpusLabel': 'Daftar Hafalan',
  'hifz.sabqiListBtn': 'DAFTAR SABQI',
  'hifz.manzilListBtn': 'DAFTAR MANZIL',
  'hifz.targetPerDay': 'Target per hari',
  'hifz.modeAria': 'Mode Target Harian',
  'hifz.modeQuarter': '1/4 Halaman per Hari',
  'hifz.modeHalf': '1/2 Halaman per Hari',
  'hifz.modeOne': '1 Halaman per Hari',
  'hifz.modeMulti': 'Beberapa Halaman (N Halaman)',
  'hifz.modeAyah': 'Target Ayat (N Ayat)',
  'hifz.scopeAria': 'Pilih target hafalan',
  'hifz.fullMushaf': 'Seluruh mushaf',
  'hifz.startPage': 'Mulai halaman',
  'hifz.endPage': 'Sampai halaman',
  'hifz.currentPage': 'Halaman Saat Ini',
  'hifz.halfTop': 'ATAS',
  'hifz.halfBottom': 'BAWAH',
  'hifz.quarterSlotLabel': 'Bagian Baris (1/4 Halaman)',
  'hifz.quarterSlotAria': 'Bagian 1/4 Halaman',
  'hifz.pagesPerDay': 'Halaman per Hari',
  'hifz.currentSurah': 'Surah Saat Ini (1–114)',
  'hifz.currentSurahAria': 'Surah Saat Ini',
  'hifz.startAyah': 'Ayat Mulai',
  'hifz.endSurah': 'Surah Akhir Target',
  'hifz.endSurahAria': 'Surah akhir target',
  'hifz.endAyah': 'Ayat Akhir Target',
  'hifz.ayahsPerDay': 'Jumlah Ayat per Hari',
  'hifz.approxPage': 'Halaman (Otomatis)',
  'hifz.stopNewLabel': 'Stop Hafalan Baru',
  'hifz.manzilTitle': 'Hafalan Lama (Manzil)',
  'hifz.totalCategory': 'Kategori Total Hafalan',
  'hifz.priorJuzLabel': 'Juz Hafalan Lama',
  'hifz.priorJuzAria': 'Pilih Juz Hafalan Lama',
  'hifz.manzilCycleDay': 'Siklus Manzil Hari Ke-',
  'hifz.manzilCycleAria': 'Hari Siklus Manzil',
  'hifz.lvControlsLabel': 'Pengaturan Manzil Sesi Maghrib & Target Halaman',
  'hifz.lvPace10': '10 HALAMAN/HARI',
  'hifz.lvPace20': '20 HALAMAN/HARI',
  'hifz.hvControlsLabel': 'Pengaturan Manzil Sesi Maghrib & Target Juz',
  'hifz.hvPace1': '1 JUZ/HARI',
  'hifz.hvPace2': '2 JUZ/HARI',

  'prayer.sourceLabel': 'Sumber Waktu Shalat',
  'prayer.sourceManual': 'Input Manual',
  'prayer.sourceGps': 'Lokasi GPS (Otomatis)',
  'prayer.subuh': 'SUBUH',
  'prayer.dzuhur': 'DZUHUR',
  'prayer.ashar': 'ASHAR',
  'prayer.maghrib': 'MAGHRIB',
  'prayer.isya': 'ISYA',
  'prayer.detectGps': 'DETEKSI GPS',
  'prayer.lat': 'LINTANG',
  'prayer.lon': 'BUJUR',
  'prayer.applyCoords': 'TERAPKAN KOORDINAT MANUAL',
  'prayer.methodAria': 'Metode Hisab Waktu Shalat',
  'prayer.methodKemenag': 'KEMENAG RI (20° / 18° +2 MENIT IHTIYAT)',
  'prayer.methodMwl': 'MUSLIM WORLD LEAGUE (18° / 17°)',
  'prayer.methodIsna': 'ISNA AMERIKA UTARA (15° / 15°)',
  'prayer.methodMakkah': 'UMM AL-QURA MAKKAH (18.5° / 90 MENIT)',
  'prayer.methodEgypt': 'OTORITAS MESIR (19.5° / 17.5°)',
  'prayer.subuhOffset': 'Jeda Mulai Setelah Subuh',
  'prayer.off0': '+0 Menit',
  'prayer.off10': '+10 Menit',
  'prayer.off15': '+15 Menit',
  'prayer.off20': '+20 Menit',
  'prayer.off30': '+30 Menit',

  'sys.deviceTime': 'Waktu perangkat',
  'sys.openDateTime': 'BUKA SETELAN WAKTU HP',
  'sys.language': 'Bahasa',
  'sys.timeFormat': 'Format Waktu',
  'sys.timeFormat24': '24 Jam (19:15)',
  'sys.timeFormat12': '12 Jam (7:15 PM)',
  'sys.theme': 'Tema aplikasi',
  'sys.themeSystem': 'Ikuti perangkat',
  'sys.themeLight': 'Terang',
  'sys.themeDark': 'Gelap',
  'sys.tapFeedback': 'Respons Ketukan Tombol',
  'sys.tapFeedbackOff': 'Mati',
  'sys.tapFeedbackHaptic': 'Getar Ringan',
  'sys.tapFeedbackSound': 'Suara Klik',
  'sys.tapFeedbackBoth': 'Getar + Suara',
  'sys.lockScreen': 'Layar kunci',
  'sys.lockHintPrefix': 'Aktif: tampil langsung saat layar kunci menyala. Butuh izin ',
  'sys.lockHintStrong': 'Tampilkan di atas aplikasi lain',
  'sys.lockHintSuffix': ' di Android.',
  'sys.openOverlay': 'BUKA IZIN TAMPIL DI ATAS LAYAR',
  'sys.notif': 'Notifikasi',
  'sys.notifHintPrefix': 'Mengikuti jadwal berjalan (malam hari menampilkan target bacaan/hafalan Subuh). Izinkan notifikasi dan pilih ',
  'sys.notifHintStrong': 'Tampilkan konten',
  'sys.notifHintSuffix': ' di setelan layar kunci Android bila perlu.',
  'sys.openNotif': 'BUKA SETELAN NOTIFIKASI ANDROID',
  'sys.alarmTitle': 'Alarm Selesai Timer',
  'sys.testAlarm': 'TES SUARA ALARM',
  'sys.alarmDesc': 'Berbunyi walau layar mati atau pindah aplikasi.',
  'sys.alarmDescWeb': 'Berbunyi selama halaman aplikasi sedang terbuka di layar.',
  'sys.launcherMode': 'Mode Launcher Layar Utama',
  'sys.openHomeSettings': 'BUKA SETELAN LAYAR UTAMA',
  'launcher.openAria': 'Buka Daftar Aplikasi',
  'launcher.title': 'Aplikasi',
  'launcher.closeAria': 'Tutup daftar aplikasi',
  'launcher.searchPh': 'Cari aplikasi...',
  'launcher.searchAria': 'Cari aplikasi',
  'launcher.empty': 'Tidak ada aplikasi yang dapat dibuka.',
  'launcher.noMatch': 'Tidak ada aplikasi yang cocok.',
  'launcher.pin': 'Sematkan ke Atas',
  'launcher.unpin': 'Lepas Sematan',
  'launcher.appInfo': 'Info Aplikasi',
  'launcher.uninstall': 'Copot Pemasangan',
  'launcher.removeShortcut': 'Hapus Pintasan',
  'sys.timerNotifHint': 'Izin notifikasi Android belum aktif agar alarm berbunyi saat layar mati atau di luar aplikasi.',
  'sys.openTimerNotif': 'IZINKAN NOTIFIKASI ALARM',
  'sys.exactAlarmHint': 'Izin alarm tepat waktu belum aktif di Android agar bunyi tidak tertunda saat layar mati.',
  'sys.openExactAlarm': 'IZINKAN ALARM TEPAT WAKTU',
  'sys.alarmVolZeroHint': 'Volume Alarm Android sedang 0. Naikkan volume alarm di tombol volume HP agar bunyi terdengar saat layar mati.',
  'sys.backupTitle': 'Cadangan & Pemulihan Data',
  'sys.exportBtn': 'Download Jadwal & Settings',
  'sys.importBtn': 'Upload Jadwal & Settings',
  'sys.dailyResetTitle': 'Pengaturan Ulang Harian',
  'sys.resetTodayBtn': 'Reset Aktivitas Hari Ini',
  'sys.advTitle': 'Pengaturan Lanjutan',
  'sys.advEvalStart': 'Mulai Evaluasi (Mode Hafalan)',
  'sys.advSleepStart': 'Mulai Waktu Tidur',
  'sys.advEvalSleepHint': 'Batas evaluasi (18:00–23:40) minimal 15 menit sebelum tidur (19:00–23:59).',
  'sys.advManzilMins': 'Manzil Subuh (Menit)',
  'sys.advSabqiMins': 'Sabqi Subuh (Menit)',
  'sys.advSabaqMins': 'Sabaq Subuh (Menit)',
  'sys.advHifzWinMins': 'Rentang Hafalan Subuh (Menit)',
  'sys.advReadDurMins': 'Durasi Bacaan Subuh (Menit)',
  'sys.advReset': 'Kembalikan ke Bawaan',
  'sys.quranSource': 'Sumber Al-Quran: QUL · KFGQPC V2',

  'modal.delTitle': 'Hapus Aktivitas?',
  'modal.delBodyPrefix': 'Apakah Anda yakin ingin menghapus ',
  'modal.delDefaultName': 'aktivitas ini',
  'modal.delBodySuffix': ' dari jadwal?',
  'modal.delConfirm': 'YA, HAPUS',
  'modal.juzTitle': 'Pindah Target Hafalan?',
  'modal.juzBodyDefault': 'Masih ada item Sabqi aktif pada target saat ini.',
  'modal.juzConfirm': 'YA, PINDAH TARGET',

  'editor.addTitle': 'TAMBAH AKTIVITAS BARU',
  'editor.closeAria': 'Tutup editor aktivitas',
  'editor.titlePh': 'Judul aktivitas (contoh: Olahraga Sore / Belajar Mandiri)',
  'editor.notePh': 'Catatan (opsional)',
  'editor.daysLabel': 'Hari Aktif Rutinitas',
  'editor.timeLabel': 'Waktu',
  'editor.startTime': 'Waktu Mulai',
  'editor.prayerAnchorAria': 'Jangkar Shalat',
  'editor.atSubuh': 'SAAT SUBUH',
  'editor.atDzuhur': 'SAAT DZUHUR',
  'editor.atAshar': 'SAAT ASHAR',
  'editor.atMaghrib': 'SAAT MAGHRIB',
  'editor.atIsya': 'SAAT ISYA',
  'editor.shiftMins': 'Geser (Menit)',
  'editor.afterBlockAria': 'Setelah Aktivitas',
  'editor.afterDawn': 'SETELAH HAFALAN SUBUH',
  'editor.afterMaghrib': 'SETELAH MANZIL MAGHRIB',
  'editor.afterGapMins': 'Jeda Setelah Aktivitas (Menit)',
  'editor.specialTitle': 'Aktivitas Spesial',
  'editor.flagHifz': 'Hafalan',
  'editor.flagCommute': 'Perjalanan',
  'editor.durTitle': 'Durasi',
  'editor.winMins': 'Rentang (Menit)',
  'editor.conflictTitle': 'Jika Bentrok',
  'editor.conflictPolicyAria': 'Kebijakan Bentrok',
  'editor.policyStrict': 'Tetap',
  'editor.policyShift': 'Geser',
  'editor.policySkip': 'Lewati',
  'editor.timerTitle': 'Timer',
  'editor.timerMins': 'Timer (Menit)',
  'editor.saveBtn': 'SIMPAN AKTIVITAS',
  'editor.anchorFixed': 'Jadwal Jam',
  'editor.anchorPrayer': 'Shalat +/− Menit',
  'editor.anchorAfter': 'Setelah Aktivitas',

  'help.title': 'Panduan Aplikasi',
  'help.closeAria': 'Tutup panduan',
  'help.tabsAria': 'Pilih buku panduan',
  'help.tabHafalan': 'Hafalan',
  'help.tabJadwal': 'Jadwal',
  'help.tabQuran': "Al-Qur'an",
  'help.tabBackup': 'Cadangan',
  'help.tabIbadah': 'Ibadah',

  'quran.readerAria': "Pembaca Al-Qur'an",
  'quran.nextPageAria': 'Halaman berikutnya',
  'quran.prevPageAria': 'Halaman sebelumnya',
  'quran.searchBtnAria': 'Cari halaman, surah, ayat, atau target hafalan',
  'quran.hifzToggleAria': 'Mode uji hafalan',
  'quran.textAria': "Teks Al-Qur'an",
  'quran.pageAyahsAria': 'Ayat-ayat halaman',
  'quran.searchTitle': "Cari & Navigasi Al-Qur'an",
  'quran.searchCloseAria': 'Tutup pencarian',
  'quran.jumpTargetLabel': 'Loncat kepada target',
  'quran.jumpTargetAria': 'Loncat kepada target hafalan aktif',
  'quran.pickPageLabel': 'Pilih halaman',
  'quran.pickSurahLabel': 'Pilih surah',
  'quran.goPageLabel': 'Lompat ke halaman',
  'quran.goBtn': 'Buka',
  'quran.goAyahLabel': 'Lompat ke Ayat',
  'quran.goAyahAria': 'Lompat ke ayat atau surah dan ayat',
  'quran.goAyahPh': 'Ayat / Surah,ayat',
  'quran.backHome': 'Kembali ke Beranda',
  'quran.hifzDockAria': 'Alat Uji Hafalan',
  'quran.styleCapsuleAria': 'Gaya sembunyi kapsul (ganti ke kosong)',
  'quran.nextAyahAria': 'Buka ayat berikutnya',
  'quran.revealWordAria': 'Buka satu kata',
  'quran.prevAyahAria': 'Tutup kembali ayat sebelumnya',
  'quran.modeTwoWordsAria': 'Mode tampilkan dua kata awal (ganti ke nomor ayat saja)',

  'nav.mainAria': 'Navigasi Utama',
  'nav.home': 'Beranda',
  'nav.schedule': 'Jadwal',
  'nav.hifz': 'Hafalan',
  'nav.prayer': 'Ibadah',
  'nav.system': 'Sistem',
  'nav.quran': "Qur'an",
  'nav.quranAria': "Baca Al-Qur'an",

  'day.full0': 'MINGGU',
  'day.full1': 'SENIN',
  'day.full2': 'SELASA',
  'day.full3': 'RABU',
  'day.full4': 'KAMIS',
  'day.full5': 'JUMAT',
  'day.full6': 'SABTU',
  'day.abbr0': 'Min',
  'day.abbr1': 'Sen',
  'day.abbr2': 'Sel',
  'day.abbr3': 'Rab',
  'day.abbr4': 'Kam',
  'day.abbr5': 'Jum',
  'day.abbr6': 'Sab',

  'month.0': 'Januari',
  'month.1': 'Februari',
  'month.2': 'Maret',
  'month.3': 'April',
  'month.4': 'Mei',
  'month.5': 'Juni',
  'month.6': 'Juli',
  'month.7': 'Agustus',
  'month.8': 'September',
  'month.9': 'Oktober',
  'month.10': 'November',
  'month.11': 'Desember',

  'prayer.nameSubuh': 'Subuh',
  'prayer.nameDzuhur': 'Dzuhur',
  'prayer.nameAshar': 'Ashar',
  'prayer.nameMaghrib': 'Maghrib',
  'prayer.nameIsya': 'Isya',

  'quran.pageShort': 'Hal.',
  'quran.page': 'Halaman',
  'quran.pages': 'Halaman',
  'quran.line': 'Baris',
  'quran.lines': 'Baris',
  'quran.ayah': 'Ayat',
  'quran.ayahs': 'Ayat',
  'quran.cycle': 'Putaran',

  'ibadah.presetsTitle': 'Pelacakan Ibadah & Sunnah',
  'ibadah.presetsHint': 'Aktifkan ibadah yang ingin dicatat dan ditampilkan di Beranda, linimasa Ibadah, serta statistik 12 bulan tanpa menggeser jadwal hafalan maupun aktivitas harian.',
  'ibadah.preset.prayer_5': 'SHALAT 5 WAKTU',
  'ibadah.presetSub.prayer_5': 'Catat Berjamaah, Awal, atau Akhir Waktu · 5 waktu harian',
  'ibadah.preset.tahajjud': 'TAHAJJUD & WITIR',
  'ibadah.presetSub.tahajjud': 'Sebelum Subuh (−45 menit) · 30 menit',
  'ibadah.preset.dzikir_pagi': 'DZIKIR PAGI',
  'ibadah.presetSub.dzikir_pagi': 'Setelah Subuh (+25 menit) · 15 menit',
  'ibadah.preset.dhuha': 'SHALAT DHUHA',
  'ibadah.presetSub.dhuha': 'Pagi 08:30 · 15 menit',
  'ibadah.preset.rawatib': 'SHALAT RAWATIB',
  'ibadah.presetSub.rawatib': 'Hitung harian (0–8)',
  'ibadah.preset.dzikir_petang': 'DZIKIR PETANG',
  'ibadah.presetSub.dzikir_petang': 'Setelah Ashar (+15 menit) · 15 menit',
  'ibadah.preset.puasa_senin_kamis': 'PUASA SENIN-KAMIS',
  'ibadah.presetSub.puasa_senin_kamis': 'Khusus Senin & Kamis · Subuh hingga Maghrib',

  'ibadahModal.title': 'Ibadah & Statistik',
  'ibadahModal.closeAria': 'Tutup Ibadah & Statistik',
  'ibadahModal.tabsAria': 'Pilih tampilan Ibadah',
  'ibadahModal.tabToday': 'Hari Ini',
  'ibadahModal.tabStats': 'Statistik',
  'ibadahModal.emptyTodayNote': 'Belum ada pelacakan shalat atau sunnah yang diaktifkan. Aktifkan di tab Ibadah untuk mencatat amalan hari ini.',
  'ibadahModal.openWorshipSettings': 'Buka Pengaturan Ibadah',
  'ibadahModal.activePrayerKicker': 'SHALAT AKTIF SEKARANG',
  'ibadahModal.beforeSubuhKicker': 'BELUM MASUK WAKTU SUBUH',
  'ibadahModal.beforeSubuhNote': 'Shalat Subuh hari ini masuk pukul {time}. Daftar shalat hari ini akan terbuka setelah Subuh.',
  'ibadahModal.activeBadge': 'AKTIF',
  'ibadahModal.upcomingBadge': 'BELUM MASUK',
  'ibadahModal.todayPrayersLabel': 'CATATAN SHALAT HARI INI',
  'ibadahModal.todaySunnahLabel': 'AMALAN SUNNAH HARI INI',
  'ibadahModal.monThuOnly': 'Khusus Senin & Kamis',
  'ibadahModal.monThuTag': 'Sen & Kam',
  'ibadahModal.qualJ': 'Berjamaah',
  'ibadahModal.qualA': 'Awal Waktu',
  'ibadahModal.qualL': 'Akhir Waktu',
  'ibadahModal.qualNone': 'Tidak Terdata',
  'ibadahModal.sunnahName.tahajjud': 'Tahajjud & Witir',
  'ibadahModal.sunnahName.dzikir_pagi': 'Dzikir Pagi',
  'ibadahModal.sunnahName.dhuha': 'Shalat Dhuha',
  'ibadahModal.sunnahName.rawatib': 'Shalat Rawatib',
  'ibadahModal.sunnahName.dzikir_petang': 'Dzikir Petang',
  'ibadahModal.sunnahName.puasa_senin_kamis': 'Puasa Senin-Kamis',
  'ibadahModal.sunnahTimeTahajjud': 'Sebelum Subuh · {start}–{end}',
  'ibadahModal.sunnahTimeDzikirPagi': 'Setelah Subuh · {start}–{end}',
  'ibadahModal.sunnahTimeDhuha': 'Pagi · {start}–{end}',
  'ibadahModal.sunnahTimeRawatib': 'Hitung harian (0–8)',
  'ibadahModal.sunnahTimeDzikirPetang': 'Setelah Ashar · {start}–{end}',
  'ibadahModal.sunnahTimePuasa': 'Subuh–Maghrib · {start}–{end}',
  'ibadahModal.rangeTabsAria': 'Pilih rentang waktu statistik',
  'ibadahModal.range30d': '30 Hari',
  'ibadahModal.range12m': '12 Bulan',
  'ibadahModal.summaryKicker': 'RINGKASAN KUALITAS SHALAT',
  'ibadahModal.summaryCounts': '{logged} dari {elapsed} waktu tercatat · {unrecorded} Tidak Terdata',
  'ibadahModal.noPrayerRecords': 'Belum ada data shalat pada rentang ini.',
  'ibadahModal.heatmapKicker': 'KALENDER SHALAT 30 HARI',
  'ibadahModal.tapDayHint': 'Ketuk tanggal untuk melihat rincian',
  'ibadahModal.todayTag': 'HARI INI',
  'ibadahModal.noElapsedToday': 'Belum ada waktu shalat yang masuk hari ini.',
  'ibadahModal.trackingNotStarted': 'Belum mulai pelacakan pada tanggal ini.',
  'ibadahModal.sunnahRecordedLabel': 'Sunnah tercatat',
  'ibadahModal.noSunnahThatDay': 'Tidak ada sunnah tercatat',
  'ibadahModal.chart12mKicker': 'GRAFIK 12 BULAN TERAKHIR',
  'ibadahModal.tapMonthHint': 'Ketuk batang bulan untuk melihat rincian',
  'ibadahModal.noElapsedMonth': 'Belum ada data',
  'ibadahModal.byPrayerKicker': 'PER WAKTU SHALAT',
  'ibadahModal.sunnahStatsKicker': 'KONSISTENSI SUNNAH',
  'ibadahModal.noSunnahRecords': 'Belum ada catatan sunnah pada rentang ini.',
  'ibadahModal.sunnahRatio': '{done}/{applicable} hari ({pct}%)',
  'ibadahModal.rawatibRatio': '{done}/{target} ({pct}%)',
  'ibadahModal.rawatibDetailChip': 'Rawatib {count}/{max}',
  'ibadahModal.rawatibStepMinusAria': 'Kurangi hitungan Rawatib',
  'ibadahModal.rawatibStepPlusAria': 'Tambah hitungan Rawatib',
  'ibadahModal.trend12mLabel': 'Tren 12 bulan'
};

let lastAppliedDomLang = null;

export function normalizeLang(lang) {
  return lang === 'en' ? 'en' : 'id';
}

export function isEnLang(lang) {
  return normalizeLang(lang) === 'en';
}

export function getPrayerLabel(prayerKey, lang = 'id', uppercase = true) {
  const keyMap = {
    subuh: 'prayer.nameSubuh',
    dzuhur: 'prayer.nameDzuhur',
    ashar: 'prayer.nameAshar',
    maghrib: 'prayer.nameMaghrib',
    isya: 'prayer.nameIsya'
  };
  const msgKey = keyMap[String(prayerKey || 'dzuhur').toLowerCase()] || 'prayer.nameDzuhur';
  const label = t(lang, msgKey);
  return uppercase ? label.toUpperCase() : label;
}

export function getDayName(dow, lang = 'id', style = 'title') {
  const d = ((Math.round(Number(dow) || 0) % 7) + 7) % 7;
  if (style === 'full') return t(lang, `day.full${d}`);
  if (style === 'short') return t(lang, `day.abbr${d}`);
  return t(lang, `day.${d}`);
}

export function getMonthName(monthIdx, lang = 'id') {
  const m = Math.max(0, Math.min(11, Math.round(Number(monthIdx) || 0)));
  return t(lang, `month.${m}`);
}

export function formatDurationMins(mins, lang = 'id', style = 'upper') {
  const n = Math.round(Number(mins) || 0);
  if (isEnLang(lang)) {
    if (style === 'short') return `${n}m`;
    if (style === 'lower') return n === 1 ? '1 minute' : `${n} minutes`;
    return n === 1 ? '1 MIN' : `${n} MINS`;
  }
  if (style === 'short') return `${n}m`;
  if (style === 'lower') return `${n} menit`;
  return `${n} MENIT`;
}

export function formatProfileDisplayName(rawName, lang = 'id') {
  const name = String(rawName || '').trim();
  if (!isEnLang(lang)) return name;
  if (name === 'Profil 1') return 'Profile 1';
  if (name === 'Profil 2') return 'Profile 2';
  if (name === 'Profil 3') return 'Profile 3';
  return name;
}

export function formatGpsLabelDisplay(rawLabel, lang = 'id') {
  const lbl = String(rawLabel || '').trim();
  if (!isEnLang(lang)) return lbl;
  if (lbl === 'Koordinat Manual') return 'Manual Coordinates';
  if (lbl === 'GPS Perangkat') return 'Device GPS';
  if (lbl === 'Tersimpan') return 'Saved';
  return lbl;
}

export function t(lang, key, vars = null) {
  const safeLang = normalizeLang(lang);
  const dict = safeLang === 'en' ? EN_MESSAGES : ID_MESSAGES;
  const template = Object.prototype.hasOwnProperty.call(dict, key)
    ? dict[key]
    : (Object.prototype.hasOwnProperty.call(ID_MESSAGES, key) ? ID_MESSAGES[key] : key);
  if (!vars || typeof vars !== 'object') return template;
  return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token) => (
    Object.prototype.hasOwnProperty.call(vars, token) && vars[token] !== undefined
      ? String(vars[token])
      : match
  ));
}

export function applyStaticDomTranslations(lang, force = false) {
  const safeLang = normalizeLang(lang);
  if (typeof document === 'undefined' || !document.documentElement) return false;

  document.documentElement.lang = safeLang;
  if (typeof document.documentElement.setAttribute === 'function') {
    document.documentElement.setAttribute('lang', safeLang);
  }

  if (!force && lastAppliedDomLang === safeLang) return false;
  lastAppliedDomLang = safeLang;

  document.title = t(safeLang, 'app.title');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && el.textContent !== val) {
      el.textContent = val;
    }
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key) {
      el.placeholder = val;
      if (typeof el.setAttribute === 'function') el.setAttribute('placeholder', val);
    }
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (!key) return;
    const val = t(safeLang, key);
    if (val && val !== key && typeof el.setAttribute === 'function') {
      el.setAttribute('aria-label', val);
    }
  });

  return true;
}

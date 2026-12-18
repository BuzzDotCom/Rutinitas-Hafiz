<div align="center">

# Rutinitas Hafiz

**Quran memorization, revision, and daily routine planner**

An offline-first Android and PWA app for planning Quran memorization, organizing Sabaq/Sabqi/Manzil sessions, and synchronizing daily routines with prayer times.

<p>
  <a href="#android-apk">
    <img src="https://img.shields.io/badge/Android-APK-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android APK" />
  </a>
  <a href="#ios-iphone--ipad-pwa">
    <img src="https://img.shields.io/badge/iOS-Safari_PWA-000000?style=for-the-badge&logo=safari&logoColor=white" alt="iOS Safari PWA" />
  </a>
</p>

</div>

---

## Bahasa Indonesia

**Rutinitas Hafiz** membantu Anda menjaga target hafalan Al-Qur'an dan rutinitas harian. Jadwal aktivitas dapat dijalankan secara tetap, berdasarkan waktu shalat, atau berantai setelah aktivitas lain. Aplikasi mendukung Mode Hafalan dan Mode Bacaan dengan penyimpanan data lokal.

### Instalasi

#### Android APK

Untuk penggunaan Android yang paling lengkap, unduh APK dari halaman **[Releases](https://github.com/BuzzDotCom/Rutinitas-Hafiz/releases)**. Versi APK mendukung fitur Android seperti aplikasi layar depan, alarm, dan notifikasi tepat waktu.

#### iOS / iPhone / iPad (PWA)

1. Buka aplikasi melalui **Safari**.
2. Ketuk tombol **Share**.
3. Pilih **Add to Home Screen** / **Tambah ke Layar Utama**.
4. Aktifkan **Open as Web App** apabila tersedia.
5. Ketuk **Add**.

#### Jalankan sebagai PWA

Aplikasi web dapat dibuka langsung di browser modern. Untuk pengalaman lebih mirip aplikasi asli, tambahkan halaman ke layar utama pada perangkat Android atau iOS.

### Ringkasan fitur

- Jadwal harian otomatis yang dapat dikaitkan dengan waktu Subuh, Zuhur, Asar, Maghrib, dan Isya.
- Program hafalan **Sabaq, Sabqi, dan Manzil**.
- Mode Hafalan atau Mode Bacaan.
- Target harian per 1/4 halaman, 1/2 halaman, satu halaman, beberapa halaman, atau jumlah ayat.
- Mushaf Al-Qur'an terintegrasi dengan navigasi halaman, surah, ayat, dan target aktif.
- Mode uji hafalan untuk menyembunyikan, membuka, dan mundur kata atau ayat.
- Timer sesi dengan alarm, tampilan tema terang/gelap, dan opsi data cadangan dalam format JSON.
- Cadangan dan pemulihan data lokal.

## Sistem hafalan Sabaq, Sabqi, dan Manzil

### Sabaq — hafalan baru

Sabaq adalah bagian hafalan baru yang ditargetkan setiap hari. Target dapat dikonfigurasi berdasarkan:

- **1/4 halaman per hari**
- **1/2 halaman per hari**
- **1 halaman per hari**
- **Beberapa halaman per hari**
- **Jumlah ayat tertentu per hari**

Target dapat dibatasi pada seluruh mushaf atau rentang halaman tertentu. Pada mode ayat, Anda dapat memilih surah awal, ayat awal, surah akhir, ayat akhir, dan jumlah ayat per hari. Minggu dapat diatur sebagai evaluasi saja agar tidak ada penambahan hafalan baru.

### Sabqi — pengulangan dekat

Sabqi adalah pengulangan hafalan baru dari tujuh hari terakhir. Aplikasi memelihara daftar Sabqi aktif dan menandai item setelah melewati siklus pengulangan yang ditentukan. Gunakan Daftar Sabqi untuk memeriksa rentang yang masih aktif.

### Manzil — muraja'ah hafalan lama

Manzil adalah muraja'ah hafalan yang sudah berpindah ke tahap jangka panjang. Pengaturannya dibagi berdasarkan volume hafalan:

- **Di bawah 7 juz:** target Manzil dapat diatur dalam halaman, misalnya 10 atau 20 halaman per hari, serta sesi Maghrib.
- **7 juz atau lebih:** target dapat diatur per juz atau satu/dua juz per hari, serta sesi Maghrib.

Aplikasi dapat membangun jadwal Subuh yang berisi Manzil, Sabqi, dan Sabaq secara berurutan sesuai durasi dan rentang yang dikonfigurasi.

## Mushaf dan alat uji hafalan

Buka tab **Al-Qur'an** pada bilah navigasi untuk membuka Mushaf. Reader mendukung tampilan 604 halaman, swipe untuk berpindah halaman, serta pencarian berdasarkan:

- Target hafalan aktif
- Nomor halaman
- Nama atau nomor surah
- Rujukan ayat
- Format pencarian seperti `Surah,Ayat`

### Mode uji hafalan

Ketuk ikon buku terbuka pada bagian atas Mushaf untuk mengaktifkan Mode Uji Hafalan. Dalam mode ini, teks halaman disembunyikan sehingga Anda dapat mengingat dan mengoreksi hafalan secara bertahap.

Kontrol yang tersedia:

| Kontrol | Fungsi |
| --- | --- |
| Gaya sembunyi | Mengubah teks tersembunyi menjadi kapsul atau ruang kosong. |
| `<` | Membuka ayat berikutnya yang belum lengkap. |
| `+1` | Membuka satu kata berikutnya. |
| `>` | Menutup kembali ayat atau rangkaian terakhir yang sudah dibuka. |
| `A` / mode ayat | Beralih antara dua kata pertama yang tetap terlihat dan hanya nomor ayat yang tetap terlihat. |

Anda juga dapat mengetuk kata tersembunyi untuk membuka teks hingga kata tersebut, atau mengetuk penanda ayat untuk membuka hafalan sampai ayat yang dipilih. Progres pengungkapan disetel ulang saat berpindah halaman.

### Navigasi Mushaf

- Ketuk pencarian di header untuk membuka panel navigasi.
- Gunakan panah kiri dan kanan untuk berpindah halaman.
- Pilih target aktif untuk langsung melompat ke awal atau rentang target hafalan.
- Ketuk kembali ke beranda untuk menutup reader.

Catatan: Mushaf menggunakan sumber Al-Qur'an **QUL · KFGQPC V2**. Buka tautan sumber dari pengaturan jika Anda memerlukan atribusi atau informasi pembuat Mushaf.

## Pengaturan jadwal

Di halaman **Jadwal / Jadwal Harian**, Anda dapat mengatur:

- Profil jadwal 1-3
- Waktu tetap
- Waktu relatif terhadap shalat dengan penyesuaian menit
- Aktivitas berantai setelah aktivitas lain
- Hari aktif rutinitas
- Durasi, fleksibilitas, timer, dan kebijakan bentrok
- Lokasi GPS atau koordinat manual
- Metode kalkulasi waktu shalat

Tiga preset profil memungkinkan Anda mengubah susunan aktivitas tanpa mengubah progres hafalan dan konfigurasi waktu shalat.

## Cadangan dan pemulihan

Buka menu sistem/pengaturan untuk mengekspor atau mengimpor data aplikasi dalam format JSON. Cadangan dapat digunakan untuk memindahkan konfigurasi dan progres antara perangkat atau memulihkan data setelah pemasangan ulang.

Sebelum memindahkan perangkat, cadangkan data dan simpan berkas JSON di lokasi yang aman.

---

## English

**Rutinitas Hafiz** helps you maintain a consistent Quran memorization (*Hifz*) and revision (*Muraja'ah*) routine. Activities can be scheduled at fixed times, relative to prayer times, or after other activities. The app supports separate memorization and reading modes and stores its data locally.

### Installation

#### Android APK

Download the Android APK from the **[Releases](https://github.com/BuzzDotCom/Rutinitas-Hafiz/releases)** page for the most complete Android experience, including lock-screen overlays, alarms, and exact notifications.

#### iOS / iPhone / iPad (PWA)

1. Open the app in **Safari**.
2. Tap **Share**.
3. Select **Add to Home Screen**.
4. Enable **Open as Web App** if available.
5. Tap **Add**.

#### PWA

The app can also run directly in a modern browser. Adding it to the home screen provides a more app-like experience on Android and iOS.

### Key features

- Daily schedules synchronized with Subuh, Dhuhr, Asr, Maghrib, and Isha.
- Structured **Sabaq, Sabqi, and Manzil** memorization.
- Separate **Memorization** and **Reading** modes.
- Daily targets by quarter page, half page, full page, multiple pages, or verse count.
- Built-in Mushaf navigation for pages, surahs, verses, and active targets.
- Hide-and-reveal memorization testing in the Mushaf reader.
- Session timers with alarms, light/dark themes, and JSON backup/restore.
- Offline-first local storage.

## Memorization system

### Sabaq — new memorization

Sabaq is the new memorization target for the day. It supports:

- Quarter page per day
- Half page per day
- One page per day
- A custom number of pages per day
- A custom verse range and verse count per day

For verse targets, choose the starting surah and verse, ending surah and verse, and number of verses per day. Sunday can be configured as evaluation-only, without adding new material.

### Sabqi — recent revision

Sabqi reviews recent new memorization. The app maintains an active Sabqi list for the previous seven days and tracks each item's review status. Use the Sabqi list to see which ranges are still due.

### Manzil — long-term revision

Manzil covers older memorization that has moved into long-term revision:

- **Below 7 juz:** configure daily Manzil targets in pages, such as 10 or 20 pages, and optionally add a Maghrib Manzil session.
- **At least 7 juz:** configure one or two juz per day and optionally add a Maghrib Manzil session.

The Fajr plan can combine Manzil, Sabqi, and Sabaq in sequence according to the configured session durations and available memorization window.

## Mushaf and memorization testing

Open the **Quran** tab to use the integrated Mushaf reader. It includes a 604-page navigation experience and can jump to:

- An active memorization or reading target
- A page number
- A surah
- A verse
- A formatted reference such as `Surah,Verse`

### Memorization test mode

Tap the open-book icon in the Mushaf header to enter Memorization Test Mode. The reader masks the text so you can recall it incrementally.

The bottom dock provides five controls:

| Control | Action |
| --- | --- |
| Hide style | Switch hidden words between capsule placeholders and blank space. |
| `<` | Reveal the next ayah that is not fully shown. |
| `+1` | Reveal one more word. |
| `>` | Hide the last ayah or sequence that was revealed. |
| `A` | Switch between two visible starting words and verse-number-only mode. |

You can also tap an individual hidden word to reveal everything through that word, or tap a verse marker to reveal all ayahs through that marker. Reveal progress resets when you change pages.

### Mushaf navigation

- Tap the search title in the header to open navigation.
- Use the page arrows to move between pages.
- Select an active target to jump directly to it.
- Swipe or use the page search to move across the 604-page Mushaf.
- Tap **Back to Home** to close the reader.

The Mushaf text is sourced from **QUL · KFGQPC V2**. The source attribution link is available in the app settings.

## Schedule setup

In **Schedule / Daily Schedule**, configure:

- Schedule profiles 1-3
- Fixed start times
- Prayer-relative times with minute offsets
- Activities chained after another activity
- Active weekdays
- Duration, flexibility, timer, and conflict behavior
- GPS or manual coordinates
- Prayer-time calculation method

Schedule profiles let you switch activity arrangements without changing memorization progress or prayer-time configuration.

## Backup and restore

Open the system/settings menu to export or import app data as JSON. Backups preserve local configuration and memorization progress. Keep a backup before changing devices or reinstalling.

---

## Build from source

Requirements:

- Android Studio or Android SDK
- JDK 17 or newer
- Gradle Wrapper included in this repository

Build the debug APK:

```bash
./gradlew assembleDebug
```

The APK is written to:

```text
app/build/outputs/apk/debug/
```

You can also open the project in Android Studio and use **Build > Build Bundle(s) / APK(s) > Build APK(s)**.

## Repository structure

```text
app/src/main/
├── AndroidManifest.xml
├── assets/
│   └── Rutinitas.html       # Bundled web app
├── assetsSource/src/
│   ├── index.html           # Source HTML
│   └── ...                  # Styles and source modules
├── java/                    # Android host and WebView bridge
└── res/                     # Android resources
```

## Contributing

1. Fork the repository.
2. Create a focused feature branch.
3. Keep Quran, scheduling, and storage behavior consistent between the English and Indonesian interfaces.
4. Test both the Android WebView build and responsive PWA layout.
5. Open a pull request describing the user-facing behavior and affected files.

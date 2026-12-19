import { dom } from './dom-refs.js';
import { closeCustomSelectPopover } from './custom-select.js';
import { store } from '../state/store.js';
import { normalizeLang } from '../i18n/index.js';
import { HELP_BOOKS_EN } from '../i18n/help-en.js';

export const HELP_BOOKS = [
  {
    id: 'hafalan',
    tabLabel: 'Hafalan',
    title: 'Panduan Hafalan',
    chapters: [
      {
        id: 'hafalan_konsep',
        title: 'Apa Itu Sabaq, Sabqi, dan Manzil?',
        subtitle: 'Pengenalan dasar tiga pilar hafalan dan alur harian',
        blocks: [
          {
            type: 'p',
            parts: [
              'Agar hafalan baru cepat melekat sekaligus hafalan lama tidak mudah hilang, program hafalan membagi bacaan harian menjadi tiga bagian yang saling menyambung:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Sabaq (Hafalan Baru):'], ' bagian ayat atau halaman baru yang Anda hafalkan hari ini sesuai target harian.'],
              [['b', 'Sabqi (Hafalan 1–7 Hari Terakhir):'], ' pengulangan hafalan baru yang baru saja Anda setorkan selama sepekan terakhir. Daftar Sabqi menampung maksimal ', ['b', '7 bagian terbaru'], ' (urutan #1 paling lama sampai #7 paling baru).'],
              [['b', 'Manzil (Hafalan Lama):'], ' penjagaan hafalan yang sudah kuat — berasal dari bagian Sabqi yang telah lulus diulang 7 hari, ditambah juz yang sudah Anda tandai pada ', ['b', 'Juz Hafalan Lama'], '.']
            ]
          },
          {
            type: 'p',
            parts: [
              ['b', 'Hubungannya setiap hari: '],
              'Setiap pagi Subuh Anda menjaga dari yang paling lama terlebih dahulu (',
              ['b', 'Manzil'],
              '), lalu menguatkan hafalan sepekan terakhir (',
              ['b', 'Sabqi'],
              '), barulah menambah hafalan baru (',
              ['b', 'Sabaq'],
              ').'
            ]
          },
          {
            type: 'example',
            title: 'Contoh Perjalanan Halaman 1 (Target 1 Halaman/Hari)',
            items: [
              [['b', 'Hari 1:'], ' Manzil dan Sabqi masih kosong. Anda menghafal ', ['b', 'Sabaq: Halaman 1'], '. Malam hari saat evaluasi memilih ', ['b', 'SABAQ SELESAI'], ' → Halaman 1 masuk ke Sabqi (Hari 1/7).'],
              [['b', 'Hari 2:'], ' Pagi mengulang ', ['b', 'Sabqi: Halaman 1'], ', lalu menghafal ', ['b', 'Sabaq: Halaman 2'], '. Malam hari memilih ', ['b', 'SABAQ SELESAI'], ' → Halaman 1 naik menjadi Hari 2/7, dan Halaman 2 masuk sebagai Hari 1/7.'],
              [['b', 'Hari 3–8:'], ' Sabqi terus menampung hingga 7 halaman terbaru. Pada pagi Hari 8, Halaman 1 sudah berada di Hari 7/7 bersama Halaman 2–7, dan Sabaq-nya Halaman 8.'],
              [['b', 'Mulai Hari 9:'], ' Setelah genap 7 kali diulang di Sabqi dengan lancar, Halaman 1 otomatis ', ['b', 'lulus masuk ke Manzil'], '! Kini Manzil memutar Halaman 1, Sabqi menjaga Halaman 2–8, dan Sabaq maju ke Halaman 9.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_mode',
        title: 'Mode Bacaan vs. Mode Hafalan',
        subtitle: 'Memilih rutinitas tilawah harian atau program hafalan penuh',
        blocks: [
          {
            type: 'p',
            parts: [
              'Saat pertama kali digunakan, aplikasi berjalan pada ',
              ['b', 'Mode Bacaan'],
              '. Anda dapat berpindah antara Mode Bacaan dan Mode Hafalan kapan saja melalui tombol di paling atas menu Hafalan.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Mode Bacaan:'], ' sesi pagi berjudul ', ['b', 'Bacaan Al-Quran Subuh'], ' berdurasi ', ['b', '30 menit'], ' dengan 1 langkah saja (Target Bacaan). Tidak ada Manzil, tidak ada Sabqi, tidak ada rentang 90 menit, dan tidak ada Evaluasi Sebelum Tidur. Jadwal malam berlangsung hingga ', ['b', 'Waktu Tidur'], ', hari Minggu tetap berjalan seperti biasa, dan posisi bacaan langsung maju setiap kali sesi Subuh ditandai selesai.'],
              [['b', 'Mode Hafalan:'], ' sesi pagi berjudul ', ['b', 'Hafalan Al-Quran Subuh'], ' berdurasi ', ['b', '90 menit'], ' dengan alur 3 langkah (Manzil → Sabqi → Sabaq), pilihan sesi Manzil Maghrib, Evaluasi Sebelum Tidur serta aturan hari Minggu.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Catatan penting: '],
              'Berpindah mode tidak menghapus catatan hafalan maupun posisi bacaan Anda karena keduanya tersimpan terpisah. Jika pada hari yang sama Anda sudah menyelesaikan Bacaan Subuh lalu beralih ke Mode Hafalan (selama belum ada catatan Manzil/Sabqi hari itu), sesi Hafalan Subuh otomatis dibuka kembali agar Anda tetap bisa menjalankan muraja\'ah hari itu.'
            ]
          }
        ]
      },
      {
        id: 'hafalan_subuh',
        title: 'Alur 3 Langkah Pagi Subuh',
        subtitle: 'Urutan Manzil, Sabqi, Sabaq, rentang 90 menit, dan pratinjau',
        blocks: [
          {
            type: 'p',
            parts: [
              'Pada Mode Hafalan, blok utama Subuh dimulai setelah waktu Subuh ditambah jeda persiapan (bawaan +15 menit) dan dirancang untuk diselesaikan dalam rentang waktu ',
              ['b', '90 menit'],
              '.'
            ]
          },
          {
            type: 'ol',
            items: [
              [['b', 'Langkah 1 · Manzil:'], ' menjaga hafalan lama (30 menit saat Hafalan < 7 Juz; pada > 7 Juz menjadi 45 menit, atau 40 menit bila memakai Manzil Maghrib). Setelah timer berjalan, pilih ', ['b', 'MANZIL SELESAI'], ' jika lancar atau ', ['b', 'ULANGI MANZIL BESOK'], ' jika belum lancar.'],
              [['b', 'Langkah 2 · Sabqi:'], ' mengulang hafalan 7 hari terakhir (30 menit saat < 7 Juz; 20 menit saat > 7 Juz). Setelah timer berjalan, pilih ', ['b', 'SABQI SELESAI'], ' atau ', ['b', 'ULANGI SABQI BESOK'], '.'],
              [['b', 'Langkah 3 · Sabaq:'], ' menambah hafalan baru (30 menit saat < 7 Juz; pada > 7 Juz menjadi 25 menit, atau 30 menit bila memakai Manzil Maghrib).']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Rentang 90 menit & hitungan lewat waktu:'], ' kotak timer di sebelah kanan mulai menghitung mundur dari ', ['b', '01:30:00'], ' saat Anda mengetuk ', ['b', 'MULAI LANGKAH 1'], '. Jika melebihi 90 menit, label berubah menjadi ', ['b', 'RENTANG 90 MENIT · LEWAT'], ' (seperti ', ['b', '+00:01'], ') dan aktivitas fleksibel setelahnya otomatis bergeser agar tidak bertabrakan.'],
              [['b', 'Target lebih dari satu bagian:'], ' bila target Manzil atau Sabqi terpecah di beberapa lokasi terpisah, tombol ', ['b', '<'], ' dan ', ['b', '>'], ' muncul setelah timer berjalan untuk meninjau setiap bagian sampai bagian terakhir. Mengetuk kotak ', ['b', 'MULAI'], ' akan langsung membuka halaman tersebut di Al-Qur\'an.'],
              [['b', 'Mengintip target besok (Pratinjau):'], ' sebelum waktu Subuh atau setelah waktu tidur, ketuk kartu langkah atau tombol ', ['b', '<'], ' / ', ['b', '>'], ' / ', ['b', 'SABQI'], ' / ', ['b', 'SABAQ'], ' untuk meninjau target hari berikutnya.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_sabaq',
        title: 'Target Hafalan Baru (Sabaq)',
        subtitle: 'Lima ukuran target harian, cakupan juz, dan aturan Minggu',
        blocks: [
          {
            type: 'p',
            parts: [
              'Di dalam bagian ',
              ['b', 'Hafalan Baru (Sabaq)'],
              ' (atau ',
              ['b', 'Target Bacaan'],
              ' pada Mode Bacaan), Anda bisa menyesuaikan ukuran target harian dan batas cakupan mushaf:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', '1/4 Halaman per Hari:'], ' membagi halaman normal 15 baris menjadi Baris 1–4, 5–8, 9–12, dan 13–15 (pada halaman 1 dan 2 yang berisi 8 baris, pembagiannya menyesuaikan otomatis).'],
              [['b', '1/2 Halaman per Hari:'], ' membagi halaman menjadi bagian ', ['b', 'ATAS'], ' dan ', ['b', 'BAWAH'], '.'],
              [['b', '1 Halaman per Hari:'], ' satu halaman utuh setiap hari.'],
              [['b', 'Beberapa Halaman (N Halaman):'], ' 1 sampai 20 halaman per hari. Jika lebih dari 1 halaman dalam satu langkah 30 menit, aplikasi memberi pengingat bahwa target berisiko kurang lancar.'],
              [['b', 'Target Ayat (N Ayat):'], ' 1 sampai 150 ayat per hari. Jika lebih dari 15 ayat dalam 30 menit, muncul pengingat untuk mempertimbangkan menurunkan target.']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Cakupan hafalan / bacaan:'], ' pilih ', ['b', 'Seluruh mushaf'], ' (Halaman 1–604), pilih salah satu dari ', ['b', 'Juz 1–30'], ', atau atur batas ', ['b', 'Mulai halaman'], ' dan ', ['b', 'Sampai halaman'], ' sendiri (atau Surah dan Ayat awal/akhir pada mode Target Ayat).'],
              [['b', 'Konfirmasi pindah Juz:'], ' pada Mode Hafalan, jika Anda sedang menargetkan satu Juz tertentu dan masih memiliki sisa antrean Sabqi dari Juz tersebut, aplikasi akan meminta konfirmasi sebelum pindah karena mengganti Juz akan mengosongkan antrean Sabqi Juz yang lama.'],
              [['b', 'Aturan hari Minggu:'], ' secara bawaan (', ['b', 'MINGGU: EVALUASI SAJA'], '), hari Minggu dikhususkan untuk evaluasi Sabqi 7 hari terakhir tanpa Sabaq baru. Jika ingin tetap menghafal baru di hari Minggu, ketuk tombolnya menjadi ', ['b', 'MINGGU: SABAQ BARU AKTIF'], '.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_sabqi',
        title: 'Sabqi 7 Hari & Syarat Naik ke Manzil',
        subtitle: 'Cara Sabqi menua, tertahan, dan meluluskan satu Juz utuh',
        blocks: [
          {
            type: 'p',
            parts: [
              'Setiap item di ',
              ['b', 'Daftar Sabqi'],
              ' menampilkan urutan antrean (#1 sampai #7) dan usianya (',
              ['b', 'HARI 1/7'],
              ' hingga ',
              ['b', 'HARI 7/7'],
              ').'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Syarat usia Sabqi bertambah:'], ' usia setiap item di Sabqi naik 1 hari apabila hari itu Anda menyelesaikan Sabqi dengan lancar (mengetuk ', ['b', 'SABQI SELESAI'], ' atau menuntaskan blok Subuh tanpa memilih ulang besok) lalu menutup hari melalui ', ['b', 'Evaluasi Sebelum Tidur'], '. Item yang sudah menuntaskan hari ke-7 otomatis lulus masuk ke ', ['b', 'Manzil'], '.'],
              [['b', 'Kapan usia Sabqi tertahan?'], ' Jika Anda memilih ', ['b', 'ULANGI SABQI BESOK'], ' atau Sabqi hari itu belum ditandai selesai, seluruh item Sabqi tetap berada di usia yang sama dan tidak ada yang dipindahkan ke Manzil.'],
              [['b', 'Halaman sebagian (parsial):'], ' pada mode 1/4 halaman, 1/2 halaman, atau Target Ayat, halaman baru dihitung penuh di Manzil setelah seluruh baris atau ayat pada halaman tersebut lulus ke Manzil. Bagian yang lulus lebih dulu tetap dijaga sebagai halaman parsial di Manzil agar tidak hilang maupun tertukar sebagai halaman penuh.'],
              [['b', 'Otomatis lulus 1 Juz ke Manzil:'], ' bila Anda memilih cakupan target satu Juz (misalnya Juz 30), setelah semua halaman Juz tersebut selesai dihafal dan seluruh sisa Sabqi-nya habis lulus ke Manzil (0 Sabqi tersisa), Juz tersebut otomatis ditambahkan ke ', ['b', 'Juz Hafalan Lama'], '.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_manzil',
        title: 'Manzil (< 7 Juz vs. > 7 Juz)',
        subtitle: 'Perpindahan porsi otomatis, sesi Maghrib, dan putaran siklus',
        blocks: [
          {
            type: 'p',
            parts: [
              'Kategori total hafalan dipilih secara otomatis berdasarkan jumlah halaman di Manzil (halaman penuh yang sudah lulus ditambah halaman dari ',
              ['b', 'Juz Hafalan Lama'],
              '):'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Hafalan < 7 Juz (sampai 141 halaman):'], ' porsi bawaan adalah ', ['b', '10 halaman/hari'], ' pada pagi Subuh. Bila mengaktifkan ', ['b', 'MANZIL MAGHRIB'], ', Anda bisa tetap 10 halaman (dibagi Subuh dan Maghrib) atau menaikkan ke ', ['b', '20 halaman/hari'], ' (separuh pagi, separuh setelah Maghrib).'],
              [['b', 'Hafalan > 7 Juz (di atas 141 halaman):'], ' otomatis aktif begitu total hafalan melewati ', ['b', '141 halaman'], ' (atau posisi Sabaq melewati halaman 141 pada target seluruh mushaf). Porsi berubah menjadi ', ['b', '1 Juz/hari'], ' (bisa dipecah Subuh & Maghrib bila Manzil Maghrib aktif) atau ', ['b', '2 Juz/hari'], ' (1 Juz Subuh dan 1 Juz Maghrib, yang otomatis mengaktifkan Manzil Maghrib).'],
              [['b', 'Juz Hafalan Lama:'], ' centang Juz 1–30 yang sudah pernah Anda hafal sebelumnya agar langsung ikut diputar dalam jadwal muraja\'ah Manzil harian.'],
              [['b', 'Putaran & Siklus Manzil Hari Ke-:'], ' angka putaran ', ['b', 'HARI x/y'], ' menandakan giliran bacaan Manzil hari ini. Setiap hari yang Manzilnya lancar (Subuh maupun Maghrib bila aktif) memajukan giliran ke bagian berikutnya dan berputar kembali ke awal setelah satu putaran tuntas. Anda juga dapat menggeser atau mengisi hari siklus secara manual lewat tombol ', ['b', '−'], ' / ', ['b', '+'], ' di menu Hafalan Lama.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_tahan',
        title: 'Jika Belum Lancar & Tahan Hafalan Baru',
        subtitle: 'Perbedaan ulang otomatis hari ini dengan tahan manual jangka panjang',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'ULANGI MANZIL BESOK / ULANGI SABQI BESOK:'], ' ketika Manzil (Subuh atau Maghrib) maupun Sabqi dirasa belum mantap, ketuk tombol ulang besok. Hafalan baru (', ['b', 'Sabaq'], ') otomatis dihentikan ', ['b', 'khusus hari ini saja'], ', bagian yang gagal tidak dimajukan, dan pada pergantian tanggal malam hari penghentian ini ', ['b', 'terbuka kembali secara otomatis'], '. Selama ada gagal otomatis hari ini, tombol manual di Pengaturan dikunci sementara (gunakan ', ['b', 'BATALKAN AKSI TERAKHIR'], ' di Beranda bila salah ketuk).'],
              [['b', 'Tahan Hafalan Baru (Stop manual di Pengaturan):'], ' jika Anda ingin beristirahat menambah hafalan baru selama beberapa hari sambil tetap menjaga Manzil dan Sabqi, ketuk ', ['b', 'TAMBAH HAFALAN BARU'], ' hingga berubah menjadi ', ['b', 'TAHAN HAFALAN BARU'], '. Penghentian manual ini ', ['b', 'terus bertahan lintas hari'], ' sampai Anda membukanya kembali di Pengaturan.'],
              [['b', 'Tampilan pada aktivitas siang atau malam:'], ' aktivitas yang mengaktifkan opsi spesial ', ['b', 'Hafalan'], ' (seperti blok Dzuhur bawaan) normalnya menampilkan target Sabaq hari ini. Namun bila Sabaq dihentikan karena Manzil atau Sabqi belum lancar, blok tersebut otomatis menampilkan target pengulangan (', ['b', 'ULANGI MANZIL'], ', ', ['b', 'ULANGI SABQI'], ', atau ', ['b', '1. ULANGI MANZIL'], ' lalu ', ['b', '2. ULANGI SABQI'], '). Bila ditahan manual tanpa gagal, tampil keterangan ', ['b', 'Sabaq Dihentikan'], '.']
            ]
          }
        ]
      },
      {
        id: 'hafalan_evaluasi',
        title: 'Evaluasi Sebelum Tidur, Batalkan Aksi, Reset Hari Ini, & Ganti Hari',
        subtitle: 'Menutup hari dengan benar, membatalkan aksi, dan pergantian tanggal',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Evaluasi Sebelum Tidur:'], ' bila Manzil dan Sabqi hari ini lancar serta Sabaq berjalan, ketuk ', ['b', 'SABAQ SELESAI'], ' (Sabaq hari ini masuk Sabqi, Sabqi menua, dan giliran Manzil maju) atau ', ['b', 'ULANGI SABAQ BESOK'], ' (Sabaq diulang besok dengan pengingat di pagi hari, sementara Sabqi dan Manzil yang sudah lancar tetap maju). Jika hari ini Sabaq berhenti, sedang Audit Minggu, atau target sudah tamat, ketuk ', ['b', 'TANDAI SELESAI'], ' (atau ', ['b', 'SELESAIKAN AUDIT MINGGU'], ') untuk menutup hari.'],
              [['b', 'Batalkan Aksi Terakhir:'], ' tombol pembatalan di bagian bawah Beranda menyimpan hingga ', ['b', '30 aksi terakhir'], ' pada hari yang sama sehingga Anda bisa membatalkan langkah yang keliru secara berurutan.'],
              [['b', 'Reset Aktivitas Hari Ini (di menu Sistem):'], ' menghapus status blok selesai hari ini, timer yang berjalan, tanda gagal harian, serta mengembalikan kemajuan Sabaq/Sabqi/Manzil yang sempat dicatat hari ini (tahan manual dari Pengaturan tetap dipertahankan).'],
              [['b', 'Ganti hari di tengah malam:'], ' jika kemarin sesi Subuh sudah selesai dengan kondisi Sabaq dihentikan (karena gagal Manzil/Sabqi atau ditahan manual) lalu Anda lupa membuka Evaluasi, aplikasi otomatis merapikan progres kemarin saat tanggal berganti. Sebaliknya, bila kemarin Anda sudah mulai beraktivitas tanpa penghentian tetapi lupa mencatat Evaluasi (atau belum mencatat sesi Maghrib), pagi ini muncul spanduk ', ['b', 'KEMARIN BELUM DICATAT · TAHAN HARI · ISI EVALUASI!'], '.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'jadwal',
    tabLabel: 'Jadwal',
    title: 'Panduan Jadwal',
    chapters: [
      {
        id: 'jadwal_Linimasa',
        title: 'Cara Kerja Jadwal Harian & Visualisasi Linimasa',
        subtitle: 'Membaca visual linimasa, peninjauan hari, dan spanduk peringatan',
        blocks: [
          {
            type: 'p',
            parts: [
              'Menu Jadwal menyusun seluruh agenda harian dari ',
              ['b', 'bangun hingga tidur'],
              ' Anda dapat memilih hari ',
              ['b', 'Minggu–Sabtu'],
              ' di bagian atas untuk melihat susunan jadwal hari ini maupun hari lainnya.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Linimasa waktu harian:'], ' balok hijau penuh menandakan sesi Hafalan/Bacaan Subuh dan Manzil Maghrib; balok hijau lembut menandakan aktivitas yang menyertakan target hafalan; balok terang untuk aktivitas biasa; balok garis putus-putus untuk aktivitas nonaktif; dan balok gelap di ujung kanan untuk Evaluasi (pada Mode Hafalan). Garis tegak tipis menandakan posisi jam saat ini.'],
              [['b', 'Peringatan jadwal di Beranda:'], ' bila muncul spanduk seperti ', ['b', 'BENTROK'], ', ', ['b', 'DIPANGKAS'], ', atau ', ['b', 'MELEBIHI WAKTU TIDUR'], ', ketuk spanduk tersebut untuk langsung melompat ke tab Jadwal. Di daftar kartu jadwal, aktivitas yang bergeser atau berubah durasinya akan membandingkan kotak ', ['b', 'JADWAL RENCANA'], ' dengan kotak ', ['b', 'WAKTU BERGESER / DIPANGKAS'], ' atau ', ['b', 'STATUS'], '.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_waktu',
        title: '3 Tipe Waktu Aktivitas',
        subtitle: 'Jadwal jam tetap, mengikuti shalat, atau setelah aktivitas lain',
        blocks: [
          {
            type: 'p',
            parts: [
              'Saat menambah atau mengubah aktivitas lewat ',
              ['b', '+ Tambah Aktivitas'],
              ', Anda dapat menentukan kapan aktivitas tersebut dimulai melalui tiga cara:'
            ]
          },
          {
            type: 'ol',
            items: [
              [['b', 'Jadwal Jam:'], ' dimulai pada jam tertentu yang Anda tetapkan (misalnya ', ['b', '09:00'], ').'],
              [['b', 'Shalat +/− Menit:'], ' otomatis mengikuti salah satu dari lima waktu shalat fardu dengan pergeseran mulai dari ', ['b', '−120'], ' sampai ', ['b', '+240 menit'], ' (contoh: ', ['b', 'Dzuhur +15 menit'], ').'],
              [['b', 'Setelah Aktivitas:'], ' otomatis dijadwalkan tepat setelah aktivitas lain selesai ditambah jeda ', ['b', '0'], ' hingga ', ['b', '240 menit'], ' — dapat dipasang setelah Hafalan/Bacaan Subuh, Manzil Maghrib, maupun aktivitas buatan Anda sendiri secara berantai.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Pewarisan hari aktif: '],
              'Aktivitas yang disetel ',
              ['b', 'Setelah Aktivitas'],
              ' lain hanya dapat aktif pada hari ketika aktivitas induknya juga terjadwal. Jika hari aktif induk dikurangi atau induknya sedang nonaktif/dilewati karena sibuk pada hari itu, aktivitas turunannya otomatis disesuaikan atau ikut dilewati dengan keterangan yang jelas.'
            ]
          }
        ]
      },
      {
        id: 'jadwal_bentrok',
        title: 'Jika Bentrok (Tetap, Geser, Lewati) & Durasi Fleksibel vs. Tetap',
        subtitle: 'Mengatur prioritas tabrakan jam dan pemangkasan otomatis saat padat',
        blocks: [
          {
            type: 'p',
            parts: [
              'Setiap aktivitas memiliki dua pengaturan utama agar jadwal Anda tetap realistis saat hari sedang sibuk:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Kebijakan Jika Bentrok — Tetap:'], ' aktivitas tetap dipertahankan pada jam rencananya meski beririsan dengan jadwal lain (muncul peringatan bentrok, dan saat jamnya berlangsung aktivitas ini dapat mengambil alih layar Beranda dari blok fleksibel).'],
              [['b', 'Kebijakan Jika Bentrok — Geser:'], ' bila jam mulainya bertabrakan dengan agenda lain (atau sudah lewat waktunya saat belum dikerjakan), jam mulainya otomatis digeser ke celah kosong berikutnya dengan jeda peralihan 5 menit.'],
              [['b', 'Kebijakan Jika Bentrok — Lewati:'], ' bila pada jam mulainya jadwal sudah terisi aktivitas lain atau tidak cukup waktu hingga batas malam, aktivitas ini dilewati khusus hari itu.']
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Durasi Fleksibel (Bisa Dipangkas):'], ' saat jadwal hari itu sangat padat hingga melewati batas malam, sistem otomatis memperpendek durasi aktivitas fleksibel secara seimbang (minimal sampai seperempat durasi awal atau 10 menit) agar agenda tetap muat sebelum waktu tidur.'],
              [['b', 'Durasi Tetap (Tidak Dipangkas):'], ' durasi tidak pernah dipotong dalam kondisi apa pun. Jika tetap melewati batas malam, aktivitas akan ditandai ', ['b', 'Melebihi Waktu Tidur'], '.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_timer',
        title: 'Timer Mulai Manual vs. Otomatis Ikut Jam & Aktivitas Spesial',
        subtitle: 'Pengaturan cara jalan timer serta opsi khusus Hafalan dan Perjalanan',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Timer Mulai Manual (Ketuk Mulai):'], ' saat jam aktivitas tiba, timer menunggu Anda mengetuk tombol ', ['b', 'MULAI TIMER'], '. Durasi timer dapat dibuat lebih singkat daripada rentang jadwalnya (misalnya rentang 60 menit dengan timer fokus 30 menit). Selama timer berjalan, waktu berakhirnya menyesuaikan progres langsung agar aktivitas setelahnya tidak beradu.'],
              [['b', 'Timer Otomatis Ikut Jam:'], ' timer langsung menghitung mundur mengikuti jam dinding sepanjang rentang waktunya tanpa perlu mengetuk tombol mulai.'],
              [['b', 'Aktivitas Spesial — Hafalan:'], ' menampilkan kartu target hafalan atau bacaan hari ini di dalam blok aktivitas tersebut saat tampil di Beranda (contohnya aktivitas Dzuhur bawaan).'],
              [['b', 'Aktivitas Spesial — Perjalanan:'], ' dirancang khusus untuk jadwal bepergian; secara otomatis mengunci pengaturan ke waktu ', ['b', 'Tetap'], ', durasi ', ['b', 'Tetap (tidak dipangkas)'], ', otomatis ikut jam, dan tanpa target hafalan.']
            ]
          }
        ]
      },
      {
        id: 'jadwal_batas',
        title: 'Batas Akhir Hari & Profil Jadwal 1–3',
        subtitle: 'Jam selesai aktivitas harian dan tiga pilihan daftar aktivitas',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Batas Akhir Hari:'], ' pada ', ['b', 'Mode Hafalan'], ', seluruh aktivitas harian dibatasi hingga ', ['b', 'Waktu Evaluasi'], ' agar ', ['b', 'Waktu Sebelum Tidur'], ' khusus untuk ', ['b', 'Evaluasi'], ', lalu beristirahat pada blok ', ['b', 'Pemulihan & Tidur Terjaga'], ' sampai waktu bangun pagi. Pada ', ['b', 'Mode Bacaan'], ', batas akhir aktivitas adalah sampai ', ['b', 'Waktu Tidur'], '.'],
              [['b', 'Profil Jadwal Aktivitas (Profil 1–3):'], ' Anda dapat menyimpan hingga 3 susunan daftar aktivitas berbeda — misalnya Profil 1 untuk hari kerja, Profil 2 untuk akhir pekan, dan Profil 3 untuk agenda khusus. Mengganti profil hanya menukar daftar aktivitas saja; progres hafalan/bacaan dan pengaturan waktu shalat tetap sama.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'quran',
    tabLabel: 'Al-Qur\'an',
    title: 'Panduan Al-Qur\'an',
    chapters: [
      {
        id: 'quran_navigasi',
        title: 'Pindah Halaman (‹ / › & Geser), Sisi Kanan/Kiri Mushaf, & Pencarian Cepat',
        subtitle: 'Navigasi halaman offline, gestur geser, dan format pencarian cepat ayat',
        blocks: [
          {
            type: 'p',
            parts: [
              'Pembaca Al-Qur\'an bekerja sepenuhnya ',
              ['b', 'offline'],
              ' mengikuti tata letak mushaf Madinah standar (15 baris pada halaman umum dan 8 baris pada halaman 1–2) dengan penyesuaian ukuran tulisan otomatis agar tiap baris utuh tanpa terpotong ke samping.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Tombol & geser pindah halaman:'], ' ketuk ', ['b', '‹'], ' di sisi kiri bilah atas — atau geser layar dari kiri ke kanan — untuk maju ke halaman berikutnya (arah buka mushaf Arab), dan ketuk ', ['b', '›'], ' di sisi kanan — atau geser dari kanan ke kiri — untuk mundur ke halaman sebelumnya.'],
              [['b', 'Sisi Kanan / Kiri & Info Lokasi:'], ' baris atas menampilkan halaman, surah, dan ayat yang sedang dilihat; baris bawahnya menampilkan nomor Juz, sisi halaman pada mushaf cetak (', ['b', 'Kanan'], ' untuk halaman ganjil, ', ['b', 'Kiri'], ' untuk halaman genap), serta nama target yang sedang disorot.'],
              [['b', 'Pencarian Cepat:'], ' ketuk bagian tengah bilah atas untuk membuka jendela pencarian. Anda dapat memilih halaman (1–604), memilih surah (1–114), ataupun mengetikkan Halaman / ayat yang ingin dituju.'],
              [['b', 'Contoh penulisan:'], ' ketik ', ['b', '15'], ' (lompat ke ayat 15 pada surah saat ini), ', ['b', '19,1'], ' atau ', ['b', '2:255'], ' (lompat ke Surah dan Ayat tertentu).']
            ]
          }
        ]
      },
      {
        id: 'quran_sorotan',
        title: 'Arti Sorotan Hijau (Disorot vs. Tidak Disorot) & Loncat kepada target',
        subtitle: 'Membedakan target utama sesi dengan target hari ini lainnya',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Sorotan hijau:'], ' bagian ayat atau baris yang menjadi target aktif saat ini di Beranda (Manzil, Sabqi, Sabaq, Manzil Maghrib, atau Target Bacaan) diberi latar hijau lembut sesuai batas baris dan belahan ayat yang tepat. Jika Anda sedang berada di tengah aktivitas harian biasa (tanpa kartu target khusus di Beranda), pembaca otomatis menyorot target ', ['b', 'Sabaq'], ' hari ini bila tersedia.'],
              [['b', 'Daftar Loncat kepada target:'], ' di dalam jendela pencarian, ketuk dropdown ', ['b', 'Loncat kepada target'], ' untuk melihat semua bagian target hari ini:'],
              [['b', '(Disorot):'], ' bagian yang sedang menjadi target utama saat ini — saat dibuka, ayat atau barisnya akan menyala dengan sorotan hijau.'],
              [['b', '(Tidak disorot):'], ' target hari ini lainnya (misalnya saat waktunya Sabaq, Anda tetap bisa melompat cepat untuk mengecek halaman Manzil atau Sabqi hari ini tanpa mengubah sorotan hijau target utama).']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Pintasan dari Beranda: '],
              'Anda juga bisa mengetuk langsung kotak ',
              ['b', 'MULAI'],
              ' pada kartu target di Beranda untuk langsung membuka Pembaca Al-Qur\'an tepat di halaman dan ayat awal bagian tersebut.'
            ]
          }
        ]
      },
      {
        id: 'quran_resume',
        title: 'Mengingat Halaman Terakhir Target yang Dibaca',
        subtitle: 'Menyimpan halaman terakhir target tanpa tertimpa halaman lain',
        blocks: [
          {
            type: 'p',
            parts: [
              'Saat Anda membalik halaman di dalam rentang target yang sedang disorot (atau mengetuk penanda nomor ayat di dalamnya), aplikasi otomatis mengingat ',
              ['b', 'halaman dan ayat terakhir'],
              ' yang Anda baca pada target tersebut.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Aman saat melihat halaman lain:'], ' jika Anda mencari surah lain atau membuka halaman di luar sorotan target (termasuk item berlabel ', ['b', 'Tidak disorot'], '), posisi target terakhir Anda tidak akan tertimpa.'],
              [['b', 'Lanjut otomatis saat dibuka lagi:'], ' ketika kembali ke Beranda lalu membuka Al-Qur\'an lagi lewat bilah bawah, pembaca langsung membawa Anda ke halaman target terakhir tadi selama targetnya belum berubah.'],
              [['b', 'Kapan kembali ke awal bagian?'], ' Pembaca otomatis membuka dari awal bagian baru saat target berganti ke langkah atau hari berikutnya, atau ketika Anda memilih bagian berbeda lewat tombol ', ['b', '<'], ' / ', ['b', '>'], ' maupun mengetuk kotak ', ['b', 'MULAI'], ' di Beranda.']
            ]
          }
        ]
      },
      {
        id: 'quran_uji_hafalan',
        title: 'Mode Uji Hafalan (Sembunyikan & Buka Ayat)',
        subtitle: 'Menguji hafalan langsung di halaman mushaf dengan kontrol per kata dan per ayat',
        blocks: [
          {
            type: 'p',
            parts: [
              'Ketuk ikon buku di bilah atas pembaca untuk beralih antara mode baca normal (buku terbuka) dan ',
              ['b', 'Mode Uji Hafalan'],
              ' (buku tertutup). Sorotan hijau target aktif tetap terlihat, sedangkan bilah navigasi bawah diganti sementara dengan 5 tombol kendali uji hafalan.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Mode petunjuk awal (tombol paling kanan):'], ' pilih huruf ', ['b', 'A'], ' untuk tetap menampilkan ', ['b', '2 kata awal'], ' tiap ayat sebagai pancingan, atau ketuk ke ikon nomor ayat (', ['b', '۝'], ') untuk menyembunyikan seluruh kata sehingga hanya penanda nomor ayat yang tampak.'],
              [['b', 'Gaya sembunyi (tombol paling kiri):'], ' beralih antara gaya ', ['b', 'Kapsul'], ' (pil lembut yang menutupi kata tersembunyi) dan gaya ', ['b', 'Kosong'], ' (ruang kosong agar tata letak baris mushaf tetap utuh).'],
              [['b', 'Tombol langkah (+1, <, >):'], ' ketuk ', ['b', '+1'], ' untuk membuka satu kata berikutnya, ketuk ', ['b', '<'], ' untuk membuka satu ayat penuh berikutnya, atau ketuk ', ['b', '>'], ' untuk menutup kembali ayat yang baru saja dibuka.'],
              [['b', 'Ketuk langsung pada halaman:'], ' sentuh kata tersembunyi atau ruang kosong mana saja untuk membuka hafalan sampai kata tersebut (atau ketuk kata yang sudah terbuka untuk mundur kembali), maupun ketuk penanda nomor ayat untuk membuka penuh hingga ayat tersebut.'],
              [['b', 'Pindah halaman & keluar:'], ' membalik halaman akan memulai ujian halaman baru dari awal; mengganti gaya sembunyi atau mengintip mode buku terbuka di halaman yang sama menjaga progres terbuka Anda. Ketuk ikon buku lagi atau tekan Kembali untuk pulang ke mode baca normal.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'cadangan',
    tabLabel: 'Cadangan',
    title: 'Panduan Cadangan',
    chapters: [
      {
        id: 'cadangan_lokal',
        title: 'Penyimpanan Lokal di Perangkat & Peringatan Penyimpanan Penuh',
        subtitle: 'Data tersimpan privat di perangkat dan tanda ruang penuh',
        blocks: [
          {
            type: 'p',
            parts: [
              'Seluruh jadwal harian, daftar aktivitas pada Profil 1–3, progres hafalan maupun bacaan, dan catatan harian Anda disimpan secara ',
              ['b', 'lokal langsung di perangkat'],
              '. Aplikasi bekerja tanpa akun dan tidak mengirim data Anda ke peladen mana pun.'
            ]
          },
          {
            type: 'p',
            parts: [
              'Untuk mencegah kehilangan data akibat pembersihan memori ringan pada perangkat, aplikasi juga menjaga salinan cadangan otomatis di dalam perangkat.'
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Jika muncul peringatan: '],
              'Bila di Beranda tampil spanduk ',
              ['b', 'PENYIMPANAN PENUH · BACKUP JADWAL'],
              ' atau peringatan pembuka file terbatas, segera tekan ',
              ['b', 'Download Jadwal & Settings'],
              ' di menu Sistem untuk menyimpan file cadangan aman ke folder perangkat Anda.'
            ]
          }
        ]
      },
      {
        id: 'cadangan_file',
        title: 'Download & Upload Jadwal & Settings',
        subtitle: 'Isi file cadangan, pemeriksaan keamanan file, dan kondisi setelah pulih',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Apa saja yang tersimpan di file cadangan jadwal?'], ' Pengaturan tampilan, seluruh daftar aktivitas pada ', ['b', 'Profil 1–3'], ' beserta profil yang aktif, seluruh progres program Al-Qur\'an (Mode Bacaan/Hafalan, ukuran target harian, cakupan halaman/Juz/ayat, catatan Manzil & Sabqi, Juz Hafalan Lama, aturan Minggu, porsi Manzil & sesi Maghrib, tahan hafalan manual, urutan giliran Manzil & posisi bacaan), serta pengaturan jadwal shalat dan jeda Subuh.'],
              [['b', 'Mengapa file cadangan bisa ditolak saat Upload?'], ' Sebelum menerapkannya, aplikasi memeriksa kelengkapan struktur dan kecocokan aturan seluruh isi file cadangan. Jika file berasal dari sumber tidak dikenal, rusak/terpotong, atau memuat isi yang bertentangan (seperti batas halaman terbalik, hari aktif kosong, nomor aktivitas ganda, atau lebih dari 7 item Sabqi), proses upload ditolak otomatis dan jadwal Anda yang sekarang ', ['b', 'tetap aman tidak berubah'], '.'],
              [['b', 'Kondisi hari berjalan setelah Upload berhasil:'], ' daftar aktivitas dan progres jangka panjang langsung pulih sesuai isi file cadangan. Sementara itu, status centang selesai hari ini, timer aktif, tanda gagal sementara, dan riwayat Batalkan Aksi dimulai bersih untuk tanggal hari ini agar jadwal langsung siap dijalankan.']
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'ibadah',
    tabLabel: 'Ibadah',
    title: 'Panduan Ibadah',
    chapters: [
      {
        id: 'ibadah_aktivasi',
        title: 'Mengaktifkan Pelacakan Shalat & Sunnah',
        subtitle: 'Memilih amalan yang ingin dicatat tanpa mengubah jadwal harian',
        blocks: [
          {
            type: 'p',
            parts: [
              'Di tab ',
              ['b', 'Ibadah'],
              ' pada halaman Pengaturan, tersedia tujuh pilihan pelacakan yang seluruhnya nonaktif saat pertama kali dipasang agar Anda bebas memilih sesuai kebutuhan:'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Shalat 5 Waktu:'], ' mengaktifkan pencatatan kualitas shalat Subuh, Dzuhur, Ashar, Maghrib, dan Isya (', ['b', 'Berjamaah'], ', ', ['b', 'Awal Waktu'], ', atau ', ['b', 'Akhir Waktu'], ').'],
              [['b', 'Enam Amalan Sunnah:'], ' ', ['b', 'Tahajjud & Witir'], ', ', ['b', 'Dzikir Pagi'], ', ', ['b', 'Shalat Dhuha'], ', ', ['b', 'Shalat Rawatib'], ', ', ['b', 'Dzikir Petang'], ', dan ', ['b', 'Puasa Senin-Kamis'], '.']
            ]
          },
          {
            type: 'note',
            parts: [
              ['b', 'Tidak menggeser jadwal: '],
              'Mengaktifkan pilihan Ibadah tidak pernah memotong atau menggeser jadwal hafalan, bacaan, maupun aktivitas harian Anda. Jika suatu saat dinonaktifkan lagi, riwayat yang sudah tercatat tetap aman tersimpan.'
            ]
          }
        ]
      },
      {
        id: 'ibadah_catatan',
        title: 'Mencatat Shalat & Sunnah dari Beranda',
        subtitle: 'Tombol shalat di bagian atas Beranda, susul shalat lebih awal, & puasa',
        blocks: [
          {
            type: 'p',
            parts: [
              'Di bilah paling atas Beranda, ketuk tombol waktu shalat di sebelah kanan jam untuk membuka jendela ',
              ['b', 'Ibadah & Statistik'],
              '. Tombol ini selalu bisa diketuk bahkan ketika ketujuh pilihan pelacakan sedang nonaktif.'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Pilihan tab awal otomatis:'], ' bila ada pelacakan yang aktif, jendela langsung membuka tab ', ['b', 'Hari Ini'], '; bila semuanya nonaktif, jendela langsung membuka tab ', ['b', 'Statistik'], ' agar riwayat tersimpan tetap bisa dilihat kapan saja.'],
              [['b', 'Mencatat shalat aktif & susulan hari ini:'], ' shalat yang sedang berjalan disorot paling atas dengan tiga tombol (', ['b', 'Berjamaah'], ', ', ['b', 'Awal Waktu'], ', ', ['b', 'Akhir Waktu'], '). Ketuk tombol yang sudah aktif untuk membatalkan catatan kembali menjadi ', ['b', 'Tidak Terdata'], '. Daftar lima shalat di bawahnya memudahkan Anda menyusul shalat lebih awal hari ini, sedangkan shalat yang belum masuk waktunya tetap terkunci.'],
              [['b', 'Checklist Sunnah harian:'], ' amalan sunnah yang aktif tampil sesuai urutan waktunya. Khusus ', ['b', 'Puasa Senin-Kamis'], ' hanya bisa dicentang pada hari Senin dan Kamis, sedangkan di hari lain bertanda khusus Senin & Kamis.']
            ]
          }
        ]
      },
      {
        id: 'ibadah_statistik',
        title: 'Kalender 30 Hari & Grafik 12 Bulan',
        subtitle: 'Meninjau rincian harian, tren bulanan, perbandingan per waktu, & sunnah',
        blocks: [
          {
            type: 'p',
            parts: [
              'Pada tab ',
              ['b', 'Statistik'],
              ', Anda dapat berganti antara tampilan ',
              ['b', '30 Hari'],
              ' dan ',
              ['b', '12 Bulan'],
              ':'
            ]
          },
          {
            type: 'ul',
            items: [
              [['b', 'Kalender 30 Hari (Sen–Min):'], ' setiap kotak tanggal diwarnai menurut kualitas shalat hari itu (kotak putus-putus menandakan belum terdata). Ketuk tanggal mana saja untuk melihat status kelima shalat dan sunnah yang tercatat pada tanggal tersebut.'],
              [['b', 'Grafik 12 Bulan:'], ' setiap batang bulan menumpuk dari bawah ke atas: ', ['b', 'Berjamaah'], ', ', ['b', 'Awal Waktu'], ', ', ['b', 'Akhir Waktu'], ', dan ', ['b', 'Tidak Terdata'], ' di puncak sesuai total waktu shalat bulan itu. Ketuk batang bulan mana saja untuk melihat angka dan persentasenya secara rinci.'],
              [['b', 'Ringkasan per waktu & konsistensi sunnah:'], ' di bawah grafik utama, bilah mendatar memperlihatkan perbandingan tiap waktu shalat, diikuti kartu konsistensi amalan sunnah (dilengkapi tren 12 titik bulanan pada tampilan 12 Bulan).']
            ]
          }
        ]
      },
      {
        id: 'ibadah_adil',
        title: 'Arti "Tidak Terdata", Penilaian Adil, & Reset Harian',
        subtitle: 'Mengapa catatan kosong tidak menghukum persentase & penyimpanan riwayat',
        blocks: [
          {
            type: 'ul',
            items: [
              [['b', 'Tidak Terdata bukan berarti terlewat:'], ' waktu shalat yang belum sempat Anda catat ditandai netral dengan garis putus-putus (', ['b', 'Tidak Terdata'], '). Persentase kualitas dihitung dari shalat yang Anda catat, sementara jumlah yang belum terdata tetap tampil jujur secara terpisah.'],
              [['b', 'Batas perhitungan adil:'], ' hari-hari sebelum Anda mulai mencatat dan shalat hari ini yang belum masuk waktunya tidak dihitung sebagai kosong, sedangkan ', ['b', 'Puasa Senin-Kamis'], ' hanya menghitung hari Senin dan Kamis sebagai hari yang berlaku.'],
              [['b', 'Aman dari Reset Hari Ini:'], ' tombol ', ['b', 'Reset Aktivitas Hari Ini'], ' di menu Sistem tidak menghapus riwayat Ibadah Anda. Catatan tersimpan hingga ', ['b', '370 hari'], ' dan ikut tersimpan di file cadangan saat Anda mengunduh atau mengunggah jadwal.']
            ]
          }
        ]
      }
    ]
  }
];

const HELP_BOOK_IBADAH_EN = {
  id: 'ibadah',
  tabLabel: 'Worship',
  title: 'Worship Guide',
  chapters: [
    {
      id: 'ibadah_aktivasi',
      title: 'Enabling Prayer & Sunnah Tracking',
      subtitle: 'Choosing daily worship practices to log without shifting your schedule',
      blocks: [
        {
          type: 'p',
          parts: [
            'In the ',
            ['b', 'Worship'],
            ' tab inside Settings, seven optional tracking presets are available and all start off so you only track what helps you:'
          ]
        },
        {
          type: 'ul',
          items: [
            [['b', '5 Daily Prayers:'], ' enables logging quality for Fajr, Dhuhr, Asr, Maghrib, and Isha (', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', or ', ['b', 'End Time'], ').'],
            [['b', 'Six Sunnah Practices:'], ' ', ['b', 'Tahajjud & Witr'], ', ', ['b', 'Morning Adhkar'], ', ', ['b', 'Dhuha Prayer'], ', ', ['b', 'Rawatib Sunnah'], ', ', ['b', 'Evening Adhkar'], ', and ', ['b', 'Mon & Thu Fasting'], '.']
          ]
        },
        {
          type: 'note',
          parts: [
            ['b', 'Never shifts your schedule: '],
            'Enabling Worship presets never trims or moves your daily activities, reading sessions, or memorization schedule. Disabling a preset later keeps all previously recorded history intact.'
          ]
        }
      ]
    },
    {
      id: 'ibadah_catatan',
      title: 'Logging Prayers & Sunnah from Home',
      subtitle: 'Using the top prayer chip, catching up earlier prayers, & fasting days',
      blocks: [
        {
          type: 'p',
          parts: [
            'In the top bar on Home, tap the prayer chip next to the clock to open ',
            ['b', 'Worship & Statistics'],
            '. It stays clickable even when all seven tracking presets are off.'
          ]
        },
        {
          type: 'ul',
          items: [
            [['b', 'Smart default tab:'], ' when any tracking preset is on, the window opens directly to ', ['b', 'Today'], '; when all seven are off, it opens to ', ['b', 'Statistics'], ' so your saved history stays accessible anytime.'],
            [['b', 'Active prayer & earlier catch-up:'], ' the current prayer window is highlighted at the top with three options (', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', ', ['b', 'End Time'], '). Tap an active option again to clear it back to ', ['b', 'Not Recorded'], '. Compact rows below let you catch up earlier prayers from today, while upcoming prayers remain disabled until their time arrives.'],
            [['b', 'Daily Sunnah checklist:'], ' enabled Sunnah practices appear in chronological order. ', ['b', 'Mon & Thu Fasting'], ' is interactive only on Mondays and Thursdays and labeled clearly on other days.']
          ]
        }
      ]
    },
    {
      id: 'ibadah_statistik',
      title: '30-Day Calendar & 12-Month Chart',
      subtitle: 'Inspecting daily details, monthly stacks, per-prayer bars, & Sunnah trends',
      blocks: [
        {
          type: 'p',
          parts: [
            'Inside the ',
            ['b', 'Statistics'],
            ' tab, switch between ',
            ['b', '30 Days'],
            ' and ',
            ['b', '12 Months'],
            ':'
          ]
        },
        {
          type: 'ul',
          items: [
            [['b', '30-Day Calendar (Mon–Sun):'], ' each date cell is shaded by recorded prayer quality, with dashed hollow squares for unrecorded days. Tap any date cell to inspect all five prayers and Sunnah practices recorded on that day.'],
            [['b', '12-Month Stacked Chart:'], ' each monthly bar stacks from bottom to top: ', ['b', 'Congregation'], ', ', ['b', 'On Time'], ', ', ['b', 'End Time'], ', and ', ['b', 'Not Recorded'], ' at the top up to the month capacity. Tap any month bar to view exact counts and percentages below.'],
            [['b', 'Per-prayer bars & Sunnah cards:'], ' horizontal bars compare all five prayer times individually, followed by Sunnah consistency cards (with a 12-month dot trend in ', ['b', '12 Months'], ' mode).']
          ]
        }
      ]
    },
    {
      id: 'ibadah_adil',
      title: 'Fair Scoring, "Not Recorded", & Retention',
      subtitle: 'Why unrecorded prayers are neutral, fair denominators, & backup retention',
      blocks: [
        {
          type: 'ul',
          items: [
            [['b', 'Not Recorded is neutral:'], ' unlogged prayer windows appear with calm dashed borders (', ['b', 'Not Recorded'], ') rather than punitive colors. Quality percentages are calculated fairly from logged prayers while unrecorded capacity is displayed transparently beside them.'],
            [['b', 'Fair counting rules:'], ' dates before your earliest record and future prayers today are excluded, and ', ['b', 'Mon & Thu Fasting'], ' counts only Mondays and Thursdays in its applicable denominator.'],
            [['b', 'Kept across daily resets:'], ' resetting today in System does not erase your Worship history. Logs are kept for up to ', ['b', '370 days'], ' and included automatically in your downloaded and uploaded backup files.']
          ]
        }
      ]
    }
  ]
};

const SETTINGS_TO_HELP_BOOK = {
  hifz: 'hafalan',
  schedule: 'jadwal',
  prayer: 'ibadah',
  system: 'cadangan'
};

let activeHelpBookId = 'hafalan';
let expandedChapterIndices = new Set([0]);
let helpManualCallbacks = {
  onBeforeOpen: null
};
let helpEventsBound = false;

export function setHelpManualUiCallbacks(cbs) {
  helpManualCallbacks = { ...helpManualCallbacks, ...(cbs || {}) };
}

export function getHelpBookForSettingsTab(settingsTab) {
  return SETTINGS_TO_HELP_BOOK[settingsTab] || 'hafalan';
}

function appendRichText(parent, parts) {
  const list = Array.isArray(parts) ? parts : [parts];
  list.forEach((part) => {
    if (Array.isArray(part) && part[0] === 'b') {
      const strong = document.createElement('strong');
      strong.textContent = String(part[1] || '');
      parent.appendChild(strong);
    } else if (part !== null && part !== undefined) {
      parent.appendChild(document.createTextNode(String(part)));
    }
  });
}

function renderHelpChapterBlock(block) {
  if (!block || typeof block !== 'object') return null;
  if (block.type === 'p') {
    const p = document.createElement('p');
    p.className = 'help-p';
    appendRichText(p, block.parts);
    return p;
  }
  if (block.type === 'ul' || block.type === 'ol') {
    const listEl = document.createElement(block.type);
    listEl.className = `help-list${block.type === 'ol' ? ' is-ordered' : ''}`;
    (block.items || []).forEach((itemParts) => {
      const li = document.createElement('li');
      appendRichText(li, itemParts);
      listEl.appendChild(li);
    });
    return listEl;
  }
  if (block.type === 'example') {
    const box = document.createElement('div');
    box.className = 'help-example';
    if (block.title) {
      const ttl = document.createElement('div');
      ttl.className = 'help-example-title';
      ttl.textContent = block.title;
      box.appendChild(ttl);
    }
    if (block.parts) {
      const p = document.createElement('p');
      p.className = 'help-example-text';
      appendRichText(p, block.parts);
      box.appendChild(p);
    }
    if (Array.isArray(block.items) && block.items.length) {
      const ul = document.createElement('ul');
      ul.className = 'help-example-list';
      block.items.forEach((itemParts) => {
        const li = document.createElement('li');
        appendRichText(li, itemParts);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    return box;
  }
  if (block.type === 'note') {
    const note = document.createElement('div');
    note.className = 'help-note';
    appendRichText(note, block.parts);
    return note;
  }
  return null;
}

export function getActiveHelpBooks(langOverride = null) {
  const lang = normalizeLang(langOverride || (store.getState() && store.getState().language));
  if (lang !== 'en') return HELP_BOOKS;
  const base = Array.isArray(HELP_BOOKS_EN) ? [...HELP_BOOKS_EN] : [];
  if (!base.some((b) => b && b.id === 'ibadah')) {
    base.push(HELP_BOOK_IBADAH_EN);
  }
  return base;
}

export function renderHelpManual() {
  const lang = normalizeLang(store.getState() && store.getState().language);
  const books = getActiveHelpBooks(lang);
  const book = books.find((b) => b.id === activeHelpBookId) || books[0];
  if (!book) return;

  const headingEl = typeof document !== 'undefined' ? document.getElementById('helpManualHeading') : null;
  if (headingEl) {
    headingEl.textContent = lang === 'en' ? 'App Guide' : 'Panduan Aplikasi';
  }

  if (dom.helpBookTabs) {
    dom.helpBookTabs.querySelectorAll('.help-book-tab').forEach((btn) => {
      const bookId = btn.dataset && btn.dataset.helpBook;
      const matched = books.find((b) => b.id === bookId);
      if (matched) btn.textContent = matched.tabLabel;
      const isSelected = bookId === book.id;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    });
  }

  if (!dom.helpChaptersList) return;
  while (dom.helpChaptersList.firstChild) {
    dom.helpChaptersList.removeChild(dom.helpChaptersList.firstChild);
  }

  book.chapters.forEach((ch, idx) => {
    const isOpen = expandedChapterIndices.has(idx);
    const card = document.createElement('div');
    card.className = `help-chapter-card${isOpen ? ' is-open' : ''}`;
    card.dataset.chapterIndex = String(idx);

    const bodyId = `helpChapBody_${book.id}_${idx}`;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = `help-chapter-trigger${isOpen ? ' is-open' : ''}`;
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    trigger.setAttribute('aria-controls', bodyId);

    const head = document.createElement('span');
    head.className = 'help-chapter-head';

    const titleEl = document.createElement('span');
    titleEl.className = 'help-chapter-title';
    titleEl.textContent = ch.title;
    head.appendChild(titleEl);

    const subEl = document.createElement('span');
    subEl.className = 'help-chapter-sub';
    subEl.textContent = ch.subtitle;
    head.appendChild(subEl);

    const chevWrap = document.createElement('span');
    chevWrap.innerHTML = '<svg class="cselect-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

    trigger.appendChild(head);
    if (chevWrap.firstChild) trigger.appendChild(chevWrap.firstChild);

    const body = document.createElement('div');
    body.id = bodyId;
    body.className = `help-chapter-body${isOpen ? '' : ' hidden'}`;
    (ch.blocks || []).forEach((blk) => {
      const node = renderHelpChapterBlock(blk);
      if (node) body.appendChild(node);
    });

    trigger.addEventListener('click', () => {
      toggleHelpChapter(idx);
    });

    card.appendChild(trigger);
    card.appendChild(body);
    dom.helpChaptersList.appendChild(card);
  });
}

export function toggleHelpChapter(chapterIdx) {
  const idx = Number(chapterIdx);
  if (!Number.isInteger(idx) || idx < 0) return;
  if (expandedChapterIndices.has(idx)) expandedChapterIndices.delete(idx);
  else expandedChapterIndices.add(idx);

  const isOpen = expandedChapterIndices.has(idx);
  if (!dom.helpChaptersList) return;
  const card = dom.helpChaptersList.querySelector(`.help-chapter-card[data-chapter-index="${idx}"]`);
  if (!card) return;
  card.classList.toggle('is-open', isOpen);
  const trigger = card.querySelector('.help-chapter-trigger');
  const body = card.querySelector('.help-chapter-body');
  if (trigger) {
    trigger.classList.toggle('is-open', isOpen);
    trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }
  if (body) body.classList.toggle('hidden', !isOpen);
}

export function selectHelpBook(bookId) {
  const books = getActiveHelpBooks();
  const matched = books.find((b) => b.id === bookId);
  activeHelpBookId = matched ? matched.id : books[0].id;
  expandedChapterIndices = new Set([0]);
  renderHelpManual();
  if (dom.helpManualScroll) dom.helpManualScroll.scrollTop = 0;
}

export function openHelpManual(settingsTab = 'hifz') {
  if (typeof closeCustomSelectPopover === 'function') closeCustomSelectPopover();
  if (typeof helpManualCallbacks.onBeforeOpen === 'function') helpManualCallbacks.onBeforeOpen();

  selectHelpBook(getHelpBookForSettingsTab(settingsTab));
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.classList.remove('hidden');
    dom.helpManualOverlay.setAttribute('aria-hidden', 'false');
  }
  if (dom.openHelpManualBtn) dom.openHelpManualBtn.setAttribute('aria-expanded', 'true');
  if (dom.helpManualScroll) dom.helpManualScroll.scrollTop = 0;
}

export function closeHelpManual() {
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.classList.add('hidden');
    dom.helpManualOverlay.setAttribute('aria-hidden', 'true');
  }
  if (dom.openHelpManualBtn) dom.openHelpManualBtn.setAttribute('aria-expanded', 'false');
}

export function bindHelpManualEvents() {
  if (helpEventsBound) return;
  helpEventsBound = true;

  if (dom.openHelpManualBtn && dom.openHelpManualBtn.textContent.trim() !== '?') {
    dom.openHelpManualBtn.textContent = '?';
  }
  if (dom.closeHelpManualBtn) {
    if (!dom.closeHelpManualBtn.textContent) dom.closeHelpManualBtn.textContent = '✕';
    dom.closeHelpManualBtn.addEventListener('click', closeHelpManual);
  }
  if (dom.helpManualOverlay) {
    dom.helpManualOverlay.addEventListener('click', (e) => {
      if (e.target === dom.helpManualOverlay) closeHelpManual();
    });
  }
  if (dom.helpBookTabs) {
    dom.helpBookTabs.querySelectorAll('.help-book-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset && btn.dataset.helpBook) selectHelpBook(btn.dataset.helpBook);
      });
    });
  }
}
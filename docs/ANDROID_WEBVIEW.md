# Simulator untuk Android WebView

Jalankan backend yang sama dengan website (`npm start`). URL simulator adalah
`APP_URL` ditambah `/simulator/`, misalnya:

```text
https://lensa.example.com/simulator/
```

URL ini membuka Studio Lensa langsung tanpa login dan tanpa menu Manage.
Alamat `/` tetap memakai login serta pembatasan level akun yang sudah ada.
URL `/simulator` akan diarahkan ke `/simulator/` agar aset relatif tetap benar.

## Akses dan penyimpanan

Simulator ini merupakan akses publik: orang yang dapat menjangkau URL tersebut
dapat membaca master simulator dan SKU, termasuk pengaturan CT Leinz. Tidak
ada password atau token administrator yang perlu dimasukkan ke aplikasi Android.
API khususnya hanya menerima GET, tidak menyediakan perubahan master maupun
pengelolaan pengguna, dan tidak membuat sesi login MySQL.

Master dibaca dari data MySQL terbaru pada saat halaman dimuat. Draft, pilihan
tersimpan, serta riwayat konsultasi disimpan di localStorage WebView menggunakan
awalan `leinz-webview:`. Data itu tidak digabungkan dengan akun website atau
dengan penyimpanan preview/admin. Setiap instalasi/profil WebView memiliki
penyimpanannya sendiri; menghapus data WebView menghapus draft dan riwayat lokal.

Fitur simulator, termasuk pengaturan CT Leinz, tinting, TransActiv, dan pemilihan
SKU tetap menggunakan modul serta rumus website yang sama. Perubahan master
di Manage terlihat setelah halaman simulator dimuat ulang.

## Memasang pada WebView

Aktifkan izin `android.permission.INTERNET` pada manifest Android. Pada kode
yang menyiapkan WebView, aktifkan JavaScript dan DOM storage:

```kotlin
import android.webkit.WebViewClient

// webView merupakan instance WebView pada Activity/Fragment aplikasi Anda.
webView.settings.javaScriptEnabled = true
webView.settings.domStorageEnabled = true
webView.webViewClient = WebViewClient()
webView.loadUrl("https://lensa.example.com/simulator/")
```

Ganti domain contoh dengan alamat server yang benar dan dapat dijangkau ponsel.
`localhost` pada ponsel merujuk ke ponsel itu sendiri. Untuk server di jaringan
lokal, listener Node dapat memakai `HOST=0.0.0.0`, sedangkan `APP_URL` memakai
IP/domain server sebenarnya, misalnya `http://192.168.1.10:3000`. Buka port
aplikasi pada firewall sesuai jaringan yang digunakan, kemudian restart Node.
Untuk distribusi aplikasi, gunakan URL HTTPS yang tersedia dari jaringan ponsel.

Pengunduhan JSON/gambar dari website menggunakan unduhan browser berbasis Blob.
Jika aplikasi memerlukan penyimpanan berkas ke Android, implementasikan dukungan
unduhan di sisi aplikasi; fitur ini belum menambahkan kode unduhan native Android.

## Endpoint

| Metode dan path | Hasil |
| --- | --- |
| `GET /simulator/` | Halaman Studio Lensa untuk WebView |
| `GET /simulator/runtime-config.js` | Runtime simulator dengan API khusus |
| `GET /api/simulator/bootstrap` | `catalogs`, `catalogRevision`, dan dokumen `skus` dengan revisinya |

Bootstrap membaca katalog dan SKU dalam satu transaksi snapshot. Respons memakai
`Cache-Control: no-store`, tanpa data `state`, `saved`, daftar akun, atau cookie
login. Metode tulis pada API simulator ditolak. Endpoint `/api/users`,
`/api/catalogs`, dan `/api/documents/*` tetap menggunakan autentikasi serta hak
akses website yang sudah ada.

Pemeriksaan integrasi:

```text
node --test tools/test-simulator-service.mjs tools/test-admin-access.mjs tools/test-storage-client.mjs
```

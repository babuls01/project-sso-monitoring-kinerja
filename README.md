# Aplikasi Monitoring Kinerja Sistem Operasi Linux Berbasis Web

Aplikasi web lokal untuk memantau kinerja sistem operasi Linux secara *real-time* menggunakan **Python (FastAPI + psutil + WebSocket)** dan **HTML/CSS/JS (Chart.js)** yang dijalankan langsung melalui **Visual Studio Code (VS Code)**.

## Fitur Utama
- **CPU & RAM Real-Time**: Grafik berjalan setiap 2 detik, beban per core CPU, frekuensi CPU, Load Average, serta penggunaan RAM dan Swap.
- **Proses Aktif**: Menampilkan 30 proses teratas (PID, nama, user, status, CPU %, RAM %, memori MB) lengkap dengan fitur pencarian dan pengurutan.
- **Kapasitas Penyimpanan**: Menampilkan seluruh partisi penyimpanan Linux beserta kapasitas total, terpakai, dan sisa.
- **Notifikasi Batas Sumber Daya**: Pengaturan *threshold* CPU, RAM, dan Disk langsung dari dashboard, dengan banner peringatan, toast, riwayat alert, dan dukungan notifikasi browser.
- **Akses via Browser**: Antarmuka responsif yang dapat langsung dibuka melalui browser lokal.

## Struktur Proyek
```text
linux-os-monitor/
├── main.py              # Backend FastAPI + psutil + WebSocket
├── requirements.txt     # Daftar library Python
├── README.md            # Panduan menjalankan proyek di VS Code
└── static/
    ├── index.html       # Struktur halaman dashboard
    ├── style.css        # Tampilan & tata letak dashboard
    └── app.js           # Grafik real-time, tabel proses, dan notifikasi
```

## Persyaratan
- Sistem Operasi Linux (Ubuntu, Debian, Fedora, Arch, atau WSL Linux)
- **Python 3.9+** (`python3` dan `python3-venv`)
- **Visual Studio Code (VS Code)**
- Browser web (Chrome, Firefox, Edge, dll.)

## Cara Menjalankan di VS Code

1. **Ekstrak dan buka proyek di VS Code:**
   - Ekstrak file `linux-os-monitor.zip`.
   - Buka VS Code, lalu pilih **File > Open Folder...** dan buka folder `linux-os-monitor`.

2. **Buka Terminal bawaan VS Code:**
   - Tekan `` Ctrl + ` `` (atau menu **Terminal > New Terminal**).

3. **Buat *virtual environment* dan instal library:**
   ```bash
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```
   *(Jika muncul error `python3-venv` belum terpasang di Ubuntu/Debian, jalankan `sudo apt install python3-venv` terlebih dahulu.)*

4. **Jalankan server aplikasi:**
   ```bash
   uvicorn main:app --reload
   ```

5. **Buka dashboard di browser:**
   - Akses alamat berikut di browser:
     ```text
     http://localhost:8000
     ```
   - Untuk menghentikan aplikasi, tekan `Ctrl + C` di terminal VS Code.

## Cara Menguji Notifikasi Batas (Threshold)
1. Buka dashboard di `http://localhost:8000`.
2. Pada panel **Batas Notifikasi & Riwayat Alert**, turunkan sementara batas CPU atau RAM (misalnya CPU ke `15%` atau RAM ke `30%`), lalu klik **Simpan**.
3. Banner peringatan, toast, dan riwayat alert akan langsung muncul ketika penggunaan melewati batas tersebut.

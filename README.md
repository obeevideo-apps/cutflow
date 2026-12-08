# CutFlow Studio

AI Video Editor & Motion Director otomatis untuk menganalisis video mentah (ucapan, intonasi, jeda, dan konteks visual), menghasilkan rencana editing JSON dinamis, pratinjau 60fps dengan template motion graphic **Raymond Chin Explainer**, serta render video jadi langsung di browser.

## Fitur Utama
- **Analisis Video & Transkrip AI**: Segmentasi 2–4 detik, caption dinamis maksimal 4 kata, motion kamera (`zoom_in`, `zoom_out`, `shake`, `glitch`, `static`), kata kunci B-Roll Inggris, dan sinkronisasi SFX.
- **B-Roll Motion Graphic (Raymond Chin Explainer)**: 4 template animasi otomatis (*Sorotan Berita Stabilo*, *Grafik Tren Data*, *Statistik Angka Besar*, *Kartu Perbandingan A vs B*) yang bisa diedit per segmen.
- **Pratinjau 60fps + Proxy Ringan**: Pilihan kualitas pratinjau `Asli | 360p Ringan | 540p` tanpa menurunkan kualitas hasil **Render Video** akhir.
- **Stateless Resumable Upload (Siap Vercel)**: Unggahan video hingga 150 MB dikirim bertahap (potongan 2 MB) langsung ke sesi resumable Gemini File API tanpa terkena batas payload 4,5 MB serverless Vercel.

## Deploy ke GitHub & Vercel

1. **Push kode ke GitHub**
   ```bash
   git init
   git add .
   git commit -m "Initial CutFlow Studio for Vercel"
   git branch -M main
   git remote add origin https://github.com/<USERNAME>/<NAMA-REPO>.git
   git push -u origin main
   ```

2. **Import di Vercel**
   - Buka [vercel.com/new](https://vercel.com/new) dan pilih repository GitHub Anda.
   - Framework otomatis terdeteksi sebagai **Vite** (menggunakan `vercel.json`).
   - Buka **Environment Variables** dan tambahkan:
     - `GEMINI_API_KEY` = API key Gemini Anda (disarankan akun dengan billing Pay-as-you-go agar bebas batas 20 permintaan/hari Free Tier).
   - Klik **Deploy**.

## Pengembangan Lokal

```bash
npm install
cp .env.example .env
# Isi GEMINI_API_KEY di file .env
npm run dev
```

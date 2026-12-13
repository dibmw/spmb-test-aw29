import * as XLSX from 'xlsx';
import { SiswaJadwal, summarizeWaktuAll, toISODate } from '../types/spmb';

export const JADWAL_CSV_HEADERS = [
  'id',
  'nama_siswa',
  'kelas',
  'gender',
  'ruangan_siswa',
  'waktu_alq_arab',
  'waktu_catung_eng',
  'ruangan_walmur',
  'penguji_alq_arab',
  'penguji_catung_eng',
  'timekeeper_siswa',
  'interview_walmur',
  'timekeeper_walmur',
  'waktu_interview',
  'hari_tanggal',
  'status',
  'status_kehadiran_siswa',
  'status_kehadiran_walmur',
  'gelombang'
];

export const JADWAL_SAMPLE_ROWS = [
  {
    id: 'SPMB-29-102',
    nama_siswa: 'MUHAMMAD AL FATIH',
    kelas: 'SD 1',
    gender: 'L',
    ruangan_siswa: 'Lantai 1 - R. 101',
    waktu_alq_arab: '08:00 - 08:30',
    waktu_catung_eng: '08:30 - 09:00',
    ruangan_walmur: 'Lantai 2 - R. Audiovisual',
    penguji_alq_arab: 'USTADZ FIRDAMANSYAH, S.Pd.I',
    penguji_catung_eng: 'LENY FEBRIYANTI, S.T.',
    timekeeper_siswa: "NISI JUNIATUN NISA'",
    interview_walmur: 'ABDUL MUTHALIB, M.Pd.',
    timekeeper_walmur: 'MUHAMMAD RIDWAN, S.Pd.I.',
    waktu_interview: '09:00 - 09:30',
    hari_tanggal: '2026-11-15',
    status: 'Aktif',
    status_kehadiran_siswa: '',
    status_kehadiran_walmur: '',
    gelombang: 'GELOMBANG 1'
  },
  {
    id: 'SPMB-29-103',
    nama_siswa: 'AISYAH AQILAH PUTRI',
    kelas: '7 AE',
    gender: 'P',
    ruangan_siswa: 'https://us06web.zoom.us/j/87890900887',
    waktu_alq_arab: '09:30 - 10:00',
    waktu_catung_eng: '10:00 - 10:30',
    ruangan_walmur: 'https://us06web.zoom.us/j/87890900887',
    penguji_alq_arab: 'THAIF TAMIMAH',
    penguji_catung_eng: 'CILIA HAKIKY, S.Si.',
    timekeeper_siswa: "NISI JUNIATUN NISA'",
    interview_walmur: 'ABDUL MUTHALIB, M.Pd.',
    timekeeper_walmur: 'MUHAMMAD RIDWAN, S.Pd.I.',
    waktu_interview: '10:30 - 11:00',
    hari_tanggal: '2026-11-15',
    status: 'Aktif',
    status_kehadiran_siswa: '',
    status_kehadiran_walmur: '',
    gelombang: 'INDEN 2027/2028'
  }
];

// Generate CSV content string
export function generateJadwalCsvTemplate(): string {
  const ws = XLSX.utils.json_to_sheet(JADWAL_SAMPLE_ROWS, { header: JADWAL_CSV_HEADERS });
  return XLSX.utils.sheet_to_csv(ws);
}

// Trigger direct browser download of CSV template
export function downloadJadwalCsvTemplate(): void {
  const csvContent = generateJadwalCsvTemplate();
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `template_jadwal_spmb29_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Normalisasi header (case/space/underscore insensitive)
function normKey(k: string): string {
  return String(k || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export interface ParseJadwalResult {
  valid: SiswaJadwal[];
  invalidCount: number;
  totalParsed: number;
  errors: string[];
}

export interface NormalizedSpreadsheetUrl {
  fetchUrl: string;
  sourceType: 'google-sheets' | 'direct-url';
}

export function normalizeSpreadsheetUrl(inputUrl: string): NormalizedSpreadsheetUrl {
  const trimmed = String(inputUrl || '').trim();
  if (!trimmed) {
    throw new Error('Link spreadsheet tidak boleh kosong.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format link tidak valid. Pastikan diawali dengan https://');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Link harus menggunakan protokol https:// atau http://');
  }

  const isGoogleDocs = parsed.hostname === 'docs.google.com';
  if (isGoogleDocs && parsed.pathname.includes('/spreadsheets/')) {
    const hashGidMatch = parsed.hash.match(/gid=(\d+)/);
    const gid = parsed.searchParams.get('gid') || (hashGidMatch ? hashGidMatch[1] : null);

    // Published to web: /spreadsheets/d/e/<PUB_ID>/pubhtml atau /spreadsheets/d/<ID>/pubhtml
    const pubMatch = parsed.pathname.match(/^(\/spreadsheets\/d\/(?:e\/)?[^/]+)\/pub(?:html)?\/?$/);
    if (pubMatch) {
      const exportUrl = new URL(`https://docs.google.com${pubMatch[1]}/pub`);
      exportUrl.searchParams.set('output', 'csv');
      if (gid) {
        exportUrl.searchParams.set('gid', gid);
        exportUrl.searchParams.set('single', 'true');
      }
      return { fetchUrl: exportUrl.toString(), sourceType: 'google-sheets' };
    }

    // Standard Google Sheets URL: /spreadsheets/d/<ID>/...
    const docMatch = parsed.pathname.match(/^\/spreadsheets\/d\/(?!e\/)([^/]+)/);
    if (docMatch) {
      const sheetId = docMatch[1];
      if (parsed.pathname.includes('/gviz/tq')) {
        const gvizUrl = new URL(parsed.toString());
        gvizUrl.searchParams.set('tqx', 'out:csv');
        if (gid) gvizUrl.searchParams.set('gid', gid);
        return { fetchUrl: gvizUrl.toString(), sourceType: 'google-sheets' };
      }

      const exportUrl = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
      exportUrl.searchParams.set('format', 'csv');
      if (gid) {
        exportUrl.searchParams.set('gid', gid);
      }
      return { fetchUrl: exportUrl.toString(), sourceType: 'google-sheets' };
    }
  }

  return { fetchUrl: parsed.toString(), sourceType: 'direct-url' };
}

function isHtmlPayload(buffer: ArrayBuffer, contentType: string): boolean {
  if (contentType.toLowerCase().includes('text/html')) {
    return true;
  }
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(buffer.slice(0, 256))
    .trimStart()
    .toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

// Parse ArrayBuffer (CSV / Excel) into standardized SiswaJadwal[]
export function parseJadwalBuffer(buffer: ArrayBuffer): ParseJadwalResult {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('File tidak memiliki sheet data yang valid.');
  }

  const rawRows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('File excel / CSV kosong atau tidak memiliki data.');
  }

  const valid: SiswaJadwal[] = [];
  const errors: string[] = [];
  let invalidCount = 0;

  rawRows.forEach((row, index) => {
    // Normalisasi kunci baris
    const normalizedRow: Record<string, any> = {};
    Object.keys(row).forEach((k) => {
      normalizedRow[normKey(k)] = row[k];
    });

    const rawId = normalizedRow['id'] || normalizedRow['id_siswa'] || normalizedRow['no_pendaftaran'];
    const rawNama = normalizedRow['nama_siswa'] || normalizedRow['nama'] || normalizedRow['nama_lengkap'];

    if (!rawId || !String(rawId).trim()) {
      invalidCount++;
      errors.push(`Baris ${index + 2}: ID Siswa kosong.`);
      return;
    }

    if (!rawNama || !String(rawNama).trim()) {
      invalidCount++;
      errors.push(`Baris ${index + 2}: Nama Siswa kosong (ID: ${rawId}).`);
      return;
    }

    const gVal = String(normalizedRow['gender'] || normalizedRow['jenis_kelamin'] || '').trim().toLowerCase();
    const isFemale = gVal === 'p' || gVal === 'perempuan' || gVal === 'female' || gVal === 'wanita';

    const rawStatus = String(normalizedRow['status'] || 'Aktif').trim();
    const status: SiswaJadwal['status'] =
      rawStatus.toLowerCase() === 'selesai' ? 'Selesai' :
      rawStatus.toLowerCase() === 'reschedule' ? 'Reschedule' :
      rawStatus.toLowerCase() === 'batal daftar' || rawStatus.toLowerCase() === 'batal' ? 'Batal Daftar' : 'Aktif';

    const rawDateVal = normalizedRow['hari_tanggal'] !== undefined && normalizedRow['hari_tanggal'] !== ''
      ? normalizedRow['hari_tanggal']
      : normalizedRow['tanggal'];
    const cleanDate = toISODate(rawDateVal) || String(rawDateVal || '').trim();

    const waktuAlqArab = String(normalizedRow['waktu_alq_arab'] || '').trim();
    const waktuCatungEng = String(normalizedRow['waktu_catung_eng'] || '').trim();
    const waktuInterview = String(normalizedRow['waktu_interview'] || '').trim();
    const computedWaktuAll = summarizeWaktuAll(waktuAlqArab, waktuCatungEng, waktuInterview);
    const fallbackWaktuAll = String(normalizedRow['waktu_all'] || normalizedRow['waktu'] || '').trim();

    const siswa: SiswaJadwal = {
      id: String(rawId).trim(),
      nama_siswa: String(rawNama).trim().toUpperCase(),
      kelas: String(normalizedRow['kelas'] || 'SD 1').trim(),
      gender: isFemale ? 'P' : 'L',
      ruangan_siswa: String(normalizedRow['ruangan_siswa'] || normalizedRow['ruangan'] || 'R. 101').trim(),
      waktu_all: computedWaktuAll || fallbackWaktuAll,
      waktu_alq_arab: waktuAlqArab,
      waktu_catung_eng: waktuCatungEng,
      ruangan_walmur: String(normalizedRow['ruangan_walmur'] || 'R. Audiovisual').trim(),
      penguji_alq_arab: String(normalizedRow['penguji_alq_arab'] || '').trim(),
      penguji_catung_eng: String(normalizedRow['penguji_catung_eng'] || '').trim(),
      timekeeper_siswa: String(normalizedRow['timekeeper_siswa'] || '').trim(),
      interview_walmur: String(normalizedRow['interview_walmur'] || '').trim(),
      timekeeper_walmur: String(normalizedRow['timekeeper_walmur'] || '').trim(),
      waktu_interview: waktuInterview,
      hari_tanggal: cleanDate,
      status,
      status_kehadiran_siswa: normalizedRow['status_kehadiran_siswa'] === 'Hadir' ? 'Hadir' :
                              normalizedRow['status_kehadiran_siswa'] === 'Belum Hadir' ? 'Belum Hadir' : '',
      status_kehadiran_walmur: normalizedRow['status_kehadiran_walmur'] === 'Hadir' ? 'Hadir' :
                               normalizedRow['status_kehadiran_walmur'] === 'Belum Hadir' ? 'Belum Hadir' : '',
      gelombang: String(normalizedRow['gelombang'] || '').trim()
    };

    valid.push(siswa);
  });

  return {
    valid,
    invalidCount,
    totalParsed: rawRows.length,
    errors
  };
}

// Parse uploaded CSV / Excel file into standardized SiswaJadwal[]
export async function parseJadwalFile(file: File): Promise<ParseJadwalResult> {
  const buffer = await file.arrayBuffer();
  return parseJadwalBuffer(buffer);
}

// Fetch and parse spreadsheet from Google Sheets link or direct CSV/Excel URL
export async function parseJadwalFromUrl(inputUrl: string): Promise<ParseJadwalResult> {
  const { fetchUrl } = normalizeSpreadsheetUrl(inputUrl);

  let buffer: ArrayBuffer | null = null;
  let contentType = '';

  // 1. Coba lewat serverless proxy (/api/spreadsheet-fetch) agar bebas CORS & CSP di production
  try {
    const proxyRes = await fetch('/api/spreadsheet-fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: fetchUrl }),
    });

    const proxyContentType = (proxyRes.headers.get('content-type') || '').toLowerCase();

    if (proxyRes.ok && !proxyContentType.includes('text/html')) {
      buffer = await proxyRes.arrayBuffer();
      contentType = proxyContentType;
    } else if (proxyContentType.includes('application/json')) {
      const errJson = await proxyRes.json().catch(() => null);
      throw new Error(errJson?.error || `Gagal mengambil spreadsheet (HTTP ${proxyRes.status}).`);
    }
    // Jika 404/405 atau text/html (SPA fallback saat dev/static hosting), lanjut ke direct fetch
  } catch (err: any) {
    // Hanya rethrow jika error berasal dari respon JSON proxy yang valid
    if (err instanceof Error && !err.message.includes('Failed to fetch')) {
      throw err;
    }
  }

  // 2. Fallback direct fetch (untuk local dev atau static hosting)
  if (!buffer) {
    let directRes: Response;
    try {
      directRes = await fetch(fetchUrl, { method: 'GET' });
    } catch {
      throw new Error(
        'Gagal mengambil data dari link spreadsheet. Pastikan koneksi internet lancar dan spreadsheet dapat diakses publik.'
      );
    }

    if (!directRes.ok) {
      if (directRes.status === 401 || directRes.status === 403) {
        throw new Error(
          "Spreadsheet tidak dapat diakses. Pastikan akses berbagi Google Spreadsheet diatur ke 'Siapa saja yang memiliki link' (Anyone with the link)."
        );
      }
      throw new Error(`Gagal mengambil data dari link (HTTP ${directRes.status}).`);
    }

    contentType = (directRes.headers.get('content-type') || '').toLowerCase();
    buffer = await directRes.arrayBuffer();
  }

  if (isHtmlPayload(buffer, contentType)) {
    throw new Error(
      "Link mengembalikan halaman web/login, bukan data spreadsheet. Pastikan akses berbagi Google Spreadsheet diatur ke 'Siapa saja yang memiliki link' (Anyone with the link) atau sudah dipublikasikan ke web."
    );
  }

  return parseJadwalBuffer(buffer);
}

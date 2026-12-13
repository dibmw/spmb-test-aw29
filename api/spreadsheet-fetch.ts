const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_REDIRECTS = 5;

const ALLOWED_GOOGLE_HOSTS = new Set([
  "docs.google.com",
  "drive.google.com",
  "sheets.googleapis.com",
  "drive.usercontent.google.com",
]);

const ALLOWED_CONTENT_TYPES = [
  "text/csv",
  "text/plain",
  "application/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
];

function isAllowedGoogleSpreadsheetUrl(rawUrl: string): { valid: boolean; parsed?: URL; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "Format URL tidak valid." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "URL harus menggunakan protokol https://." };
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogleUserContent = /^[a-z0-9-]+\.googleusercontent\.com$/.test(host);
  if (!host || (!ALLOWED_GOOGLE_HOSTS.has(host) && !isGoogleUserContent)) {
    return {
      valid: false,
      reason: "Domain tidak diizinkan. Hanya tautan Google Sheets / Google Drive resmi yang diperbolehkan.",
    };
  }

  return { valid: true, parsed };
}

function sanitizeOutputContentType(rawContentType: string): string {
  const mime = rawContentType.split(";")[0].trim().toLowerCase();
  if (ALLOWED_CONTENT_TYPES.includes(mime)) {
    return rawContentType;
  }
  return "application/octet-stream";
}

export default async function spreadsheetFetch(req: any, res: any) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method Not Allowed. Gunakan POST." });
    return;
  }

  const { url } = req.body ?? {};
  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "URL wajib diisi." });
    return;
  }

  let currentUrl = url.trim();
  const initialCheck = isAllowedGoogleSpreadsheetUrl(currentUrl);
  if (!initialCheck.valid) {
    res.status(400).json({ error: initialCheck.reason || "URL tidak valid." });
    return;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "SPMB-Spreadsheet-Importer/1.0",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          clearTimeout(timeoutId);
          res.status(502).json({ error: "Redirect tanpa header Location." });
          return;
        }
        const resolved = new URL(location, currentUrl).toString();
        const redirectCheck = isAllowedGoogleSpreadsheetUrl(resolved);
        if (!redirectCheck.valid) {
          clearTimeout(timeoutId);
          res.status(403).json({ error: "Redirect ke domain tidak diizinkan diblokir." });
          return;
        }
        currentUrl = resolved;
        continue;
      }
      break;
    }
    clearTimeout(timeoutId);

    if (!response) {
      res.status(502).json({ error: "Gagal menghubungi server spreadsheet." });
      return;
    }

    if (response.status >= 300 && response.status < 400) {
      res.status(502).json({ error: "Terlalu banyak redirect saat mengambil spreadsheet." });
      return;
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        res.status(403).json({
          error:
            "Spreadsheet tidak dapat diakses. Pastikan akses berbagi Google Spreadsheet diatur ke 'Siapa saja yang memiliki link' (Anyone with the link).",
        });
        return;
      }
      res.status(response.status).json({
        error: `Gagal mengambil data dari link (HTTP ${response.status}).`,
      });
      return;
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("text/html")) {
      res.status(403).json({
        error:
          "Link mengembalikan halaman web/login, bukan file spreadsheet. Pastikan akses berbagi Google Spreadsheet diatur ke 'Siapa saja yang memiliki link' (Anyone with the link) atau gunakan link CSV yang dipublikasikan.",
      });
      return;
    }

    const contentLengthHeader = Number(response.headers.get("content-length") || 0);
    if (contentLengthHeader > MAX_SPREADSHEET_BYTES) {
      res.status(413).json({ error: "Ukuran file spreadsheet melebihi batas maksimal 10 MB." });
      return;
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_SPREADSHEET_BYTES) {
      res.status(413).json({ error: "Ukuran file spreadsheet melebihi batas maksimal 10 MB." });
      return;
    }

    const buffer = Buffer.from(arrayBuffer);
    res.setHeader("Content-Type", sanitizeOutputContentType(contentType || "text/csv; charset=utf-8"));
    res.status(200).send(buffer);
  } catch (error: any) {
    console.error("Error fetching spreadsheet URL:", error);
    res.status(500).json({
      error: "Gagal mengambil data dari link spreadsheet.",
      details: error?.message,
    });
  }
}

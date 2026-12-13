const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /\.local$/i,
  /\.internal$/i,
];

function isPublicHttpsUrl(rawUrl: string): { valid: boolean; parsed?: URL; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "Format URL tidak valid." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "URL harus menggunakan protokol https://." };
  }

  const host = parsed.hostname;
  if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    return { valid: false, reason: "Host URL tidak diizinkan." };
  }

  return { valid: true, parsed };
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

  const trimmedUrl = url.trim();
  const check = isPublicHttpsUrl(trimmedUrl);
  if (!check.valid) {
    res.status(400).json({ error: check.reason || "URL tidak valid." });
    return;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const response = await fetch(trimmedUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "SPMB-Spreadsheet-Importer/1.0",
      },
    });
    clearTimeout(timeoutId);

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
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (contentType.includes("text/html")) {
      res.status(403).json({
        error:
          "Link mengembalikan halaman web/login, bukan file spreadsheet. Pastikan akses berbagi Google Spreadsheet diatur ke 'Siapa saja yang memiliki link' (Anyone with the link) atau gunakan link CSV yang dipublikasikan.",
      });
      return;
    }

    res.setHeader("Content-Type", contentType || "text/csv; charset=utf-8");
    res.status(200).send(buffer);
  } catch (error: any) {
    console.error("Error fetching spreadsheet URL:", error);
    res.status(500).json({
      error: "Gagal mengambil data dari link spreadsheet.",
      details: error?.message,
    });
  }
}

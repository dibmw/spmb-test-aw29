/**
 * =========================================================================
 * TES SPMB AL-WILDAN ISLAMIC SCHOOL 29 DEPOK - GOOGLE APPS SCRIPT BACKEND
 * =========================================================================
 * Spreadsheet ID: Dihubungkan ke Spreadsheet penampung data SPMB
 */

var ADMIN_EMAIL = PropertiesService.getScriptProperties().getProperty("ADMIN_EMAIL") || "kurikulum.alwildan29@gmail.com";

function getExpectedSecret() {
  var prop = PropertiesService.getScriptProperties().getProperty("APP_SECRET_KEY");
  return prop && prop.trim() ? prop.trim() : "";
}

function verifyRequestAuth(e, postData) {
  var expected = getExpectedSecret();
  if (!expected) return false; // Fail-closed jika APP_SECRET_KEY belum diset
  var provided = (e && e.parameter && e.parameter.secret_key) || (postData && postData.secret_key) || "";
  return String(provided).trim() === expected;
}

// Sanitasi cell untuk mencegah Spreadsheet Formula Injection (=, +, -, @, tab, CR)
function sanitizeSheetCell(value) {
  if (typeof value !== "string") return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return "'" + value;
  }
  return value;
}

// Verifikasi peran petugas untuk aksi mutasi di doPost
function requirePetugasRole(ss, email, allowedRoles) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, message: "Identitas petugas (caller_email) wajib disertakan." };
  }
  var auth = verifyPetugas(ss, cleanEmail);
  if (auth.status !== "success" || !auth.data || !auth.data.availableRoles) {
    return { ok: false, message: auth.message || "Petugas tidak terdaftar." };
  }
  var roles = auth.data.availableRoles;
  for (var i = 0; i < allowedRoles.length; i++) {
    if (roles.indexOf(allowedRoles[i]) !== -1) {
      return { ok: true, auth: auth.data };
    }
  }
  return { ok: false, message: "Akses Ditolak: Peran Anda tidak memiliki izin untuk aksi ini." };
}

// Skema terkunci header web_jadwal (kolom A s/d T) dan key kanoniknya
var JADWAL_HEADERS = [
  "id", "nama siswa", "kelas", "gender",
  "ruangan_siswa", "waktu_all", "waktu_alq_arab",
  "waktu_catung_eng", "ruangan_walmur", "penguji_alq_arab", "penguji_catung_eng",
  "timekeeper_siswa", "interview_walmur", "timekeeper_walmur", "waktu_interview",
  "hari tanggal", "Status", "status_kehadiran_siswa", "status_kehadiran_walmur", "gelombang"
];
var JADWAL_KEYS = [
  "id", "nama_siswa", "kelas", "gender",
  "ruangan_siswa", "waktu_all", "waktu_alq_arab",
  "waktu_catung_eng", "ruangan_walmur", "penguji_alq_arab", "penguji_catung_eng",
  "timekeeper_siswa", "interview_walmur", "timekeeper_walmur", "waktu_interview",
  "hari_tanggal", "status", "status_kehadiran_siswa", "status_kehadiran_walmur", "gelombang"
];

// Kolom lama yang sudah tidak dipakai lagi dan akan dibersihkan otomatis.
var OBSOLETE_JADWAL_HEADERS = [
  "nomor walmur", "email walmur", "grade", "ord_alq_arab", "ord_catung_eng"
];

// Baca web_jadwal dengan skema terkunci: header dicocokkan case/space-insensitive,
// hasilnya selalu punya key kanonik sehingga nama siswa tidak pernah kosong.
function jadwalSheetToObjects(sheet) {
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var headers = data[0];

  // Cocokkan tiap expected header ke posisi kolom aktual
  var colIdx = [];
  var matched = true;
  for (var j = 0; j < JADWAL_HEADERS.length; j++) {
    var expected = normHeader(JADWAL_HEADERS[j]);
    var found = -1;
    for (var c = 0; c < headers.length; c++) {
      if (normHeader(headers[c]) === expected) {
        found = c;
        break;
      }
    }
    if (found === -1) {
      matched = false;
      break;
    }
    colIdx.push(found);
  }

  var result = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    if (matched) {
      for (var k = 0; k < JADWAL_KEYS.length; k++) {
        obj[JADWAL_KEYS[k]] = row[colIdx[k]];
      }
    } else {
      // Fallback: mapping dinamis sesuai header apa adanya
      for (var jj = 0; jj < headers.length; jj++) {
        obj[normHeader(headers[jj])] = row[jj];
      }
    }
    result.push(obj);
  }
  return result;
}

function normHeader(h) {
  return String(h || "").trim().replace(/\\s+/g, "_").toLowerCase();
}

// Normalisasi tanggal dari cell Spreadsheet (Date object / string) ke yyyy-mm-dd.
function dateKey(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, "Asia/Jakarta", "yyyy-MM-dd");
  }
  var text = String(value || "").trim();
  var isoDateTime = text.match(/^(\\d{4})-(\\d{2})-(\\d{2})T/);
  if (isoDateTime) {
    var parsedDateTime = new Date(text);
    if (!isNaN(parsedDateTime.getTime())) {
      return Utilities.formatDate(parsedDateTime, "Asia/Jakarta", "yyyy-MM-dd");
    }
    return isoDateTime[1] + "-" + isoDateTime[2] + "-" + isoDateTime[3];
  }
  var iso = text.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  var idDate = text.match(/(\\d{1,2})\\s+([A-Za-z]+)\\s+(\\d{4})/);
  if (idDate) {
    var monthNames = {
      januari: "01", februari: "02", maret: "03", april: "04",
      mei: "05", juni: "06", juli: "07", agustus: "08",
      september: "09", oktober: "10", november: "11", desember: "12"
    };
    var month = monthNames[idDate[2].toLowerCase()];
    if (month) return idDate[3] + "-" + month + "-" + ("0" + idDate[1]).slice(-2);
  }
  return text;
}

// Inisialisasi Sheet jika belum ada
function initSheets(ss) {
  var sheetNilai = ss.getSheetByName("web_nilai");
  if (!sheetNilai) {
    sheetNilai = ss.insertSheet("web_nilai");
    sheetNilai.appendRow([
      "timestamp",
      "id_siswa",
      "nama_siswa",
      "kategori_ujian",
      "nama_penguji",
      "email_penguji",
      "detail_skor_json",
      "skor_akhir_rata2",
      "catatan_umum"
    ]);
    sheetNilai.setFrozenRows(1);
    sheetNilai.getRange(1, 1, 1, 9).setFontWeight("bold").setBackground("#1E3A8A").setFontColor("#FFFFFF");
  }

  var sheetPresensi = ss.getSheetByName("web_presensi");
  if (!sheetPresensi) {
    sheetPresensi = ss.insertSheet("web_presensi");
    sheetPresensi.appendRow([
      "timestamp",
      "id_siswa",
      "nama_siswa",
      "tipe_presensi",
      "petugas_timekeeper",
      "status"
    ]);
    sheetPresensi.setFrozenRows(1);
    sheetPresensi.getRange(1, 1, 1, 6).setFontWeight("bold").setBackground("#1E3A8A").setFontColor("#FFFFFF");
  }

  var sheetSesi = ss.getSheetByName("web_sesi_ujian");
  if (!sheetSesi) {
    sheetSesi = ss.insertSheet("web_sesi_ujian");
    sheetSesi.appendRow([
      "id_sesi",
      "hari_tanggal",
      "mode_ujian",
      "catatan",
      "updated_at"
    ]);
    sheetSesi.setFrozenRows(1);
    sheetSesi.getRange(1, 1, 1, 5).setFontWeight("bold").setBackground("#1E3A8A").setFontColor("#FFFFFF");
  }

  var jadwalSheet = ss.getSheetByName("web_jadwal");
  if (jadwalSheet) {
    removeObsoleteJadwalColumns(jadwalSheet);
    ensureJadwalHeaderColumns(jadwalSheet);
  }
}

// Hapus kolom usang web_jadwal satu kali saat init. Penulisan data memakai nama
// header, sehingga penghapusan kolom tidak menggeser data lain.
function removeObsoleteJadwalColumns(sheet) {
  if (!sheet) return;
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return;
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var toDelete = [];
  for (var c = 0; c < headers.length; c++) {
    if (OBSOLETE_JADWAL_HEADERS.indexOf(normHeader(headers[c])) !== -1) {
      toDelete.push(c + 1);
    }
  }
  toDelete.sort(function (a, b) { return b - a; });
  for (var i = 0; i < toDelete.length; i++) {
    sheet.deleteColumn(toDelete[i]);
  }
}

// Pastikan kolom baru web_jadwal otomatis ditambahkan tanpa merusak data lama.
function ensureJadwalHeaderColumns(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var normalized = [];
  for (var h = 0; h < headers.length; h++) {
    normalized.push(normHeader(headers[h]));
  }

  var additions = [];
  for (var i = 0; i < JADWAL_HEADERS.length; i++) {
    if (normalized.indexOf(normHeader(JADWAL_HEADERS[i])) === -1) {
      additions.push(JADWAL_HEADERS[i]);
    }
  }

  if (additions.length > 0) {
    sheet.getRange(1, lastCol + 1, 1, additions.length).setValues([additions]);
    sheet.getRange(1, lastCol + 1, 1, additions.length)
      .setFontWeight("bold")
      .setBackground("#1E3A8A")
      .setFontColor("#FFFFFF");
  }
}

// Peta nama header web_jadwal (0-based) agar penulisan tidak bergantung posisi kolom.
function jadwalHeaderIndexMap(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = {};
  for (var c = 0; c < headers.length; c++) {
    map[normHeader(headers[c])] = c;
  }
  return { map: map, width: headers.length };
}

// Bangun satu baris sesuai urutan header aktual. existingRow dipakai saat update
// agar kolom tambahan di luar skema tetap dipertahankan.
function buildJadwalRow(sheet, siswa, existingRow) {
  var info = jadwalHeaderIndexMap(sheet);
  var row = existingRow ? existingRow.slice() : [];
  while (row.length < info.width) row.push("");
  for (var k = 0; k < JADWAL_KEYS.length; k++) {
    var key = JADWAL_KEYS[k];
    var col = info.map[normHeader(key)];
    if (col === undefined) continue;
    var value = siswa[key];
    if (existingRow && value === undefined) continue;
    row[col] = (value === undefined || value === null) ? "" : sanitizeSheetCell(value);
  }
  return row;
}

// Helper output CORS JSON
function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// GET Handler
function doGet(e) {
  try {
    if (!verifyRequestAuth(e, null)) {
      return jsonResponse({ status: "error", message: "Akses Ditolak: Kunci otentikasi (secret_key) tidak valid atau tidak disediakan." });
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    initSheets(ss);
    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : "getAllData";

    if (action === "getAllData" || action === "getSchedule") {
      var jadwalSheet = ss.getSheetByName("web_jadwal");
      var pengujiSheet = ss.getSheetByName("web_penguji");
      var nilaiSheet = ss.getSheetByName("web_nilai");
      var presensiSheet = ss.getSheetByName("web_presensi");
      var sesiSheet = ss.getSheetByName("web_sesi_ujian");

      // Privasi: nomor & email walmur TIDAK PERNAH dikirim ke klien.
      // email_penguji hanya dikirim bila request terverifikasi sebagai petugas.
      var reqEmail = ((e && e.parameter && e.parameter.email) || "").trim().toLowerCase();
      var verified = reqEmail ? (verifyPetugas(ss, reqEmail).status === "success") : false;

      var jadwals = jadwalSheetToObjects(jadwalSheet);
      var pengujis = sheetToObjects(pengujiSheet);
      var nilais = sheetToObjects(nilaiSheet);
      var presensis = sheetToObjects(presensiSheet);
      var sesis = sheetToObjects(sesiSheet).filter(function (item) {
        return String(item.id_sesi || "").trim() || String(item.mode_ujian || "").trim();
      });

      for (var jd = 0; jd < jadwals.length; jd++) {
        jadwals[jd].hari_tanggal = dateKey(jadwals[jd].hari_tanggal);
      }
      for (var sd = 0; sd < sesis.length; sd++) {
        sesis[sd].hari_tanggal = dateKey(sesis[sd].hari_tanggal);
      }

      for (var pi = 0; pi < jadwals.length; pi++) {
        delete jadwals[pi]["nomor_walmur"];
        delete jadwals[pi]["email_walmur"];
      }

      if (!verified) {
        for (var pj = 0; pj < pengujis.length; pj++) {
          delete pengujis[pj]["email_penguji"];
        }
        for (var pk = 0; pk < nilais.length; pk++) {
          delete nilais[pk]["email_penguji"];
        }
      }

      return jsonResponse({
        status: "success",
        data: {
          jadwal: jadwals,
          penguji: pengujis,
          nilai: nilais,
          presensi: presensis,
          sesi: sesis
        }
      });
    }

    if (action === "verifyLogin") {
      var email = (e.parameter.email || "").trim().toLowerCase();
      var authResult = verifyPetugas(ss, email);
      return jsonResponse(authResult);
    }

    return jsonResponse({ status: "error", message: "Invalid action" });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  }
}

// POST Handler (With Concurrency Control Lock)
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    // Tunggu maksimal 30 detik untuk acquire script lock
    lock.waitLock(30000);

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    initSheets(ss);

    var postData = {};
    if (e && e.postData && e.postData.contents) {
      postData = JSON.parse(e.postData.contents);
    }

    if (!verifyRequestAuth(e, postData)) {
      return jsonResponse({ status: "error", message: "Akses Ditolak: Kunci otentikasi (secret_key) tidak valid atau tidak disediakan." });
    }

    var action = postData.action;

    // 1. LOGIN VERIFY
    if (action === "login") {
      var email = (postData.email || "").trim().toLowerCase();
      var auth = verifyPetugas(ss, email);
      return jsonResponse(auth);
    }

    // 2. SUBMIT PRESENSI
    if (action === "submitAttendance") {
      var attRole = requirePetugasRole(ss, postData.caller_email || postData.email_petugas, ["TIMEKEEPER", "ADMIN"]);
      if (postData.caller_email || postData.email_petugas) {
        if (!attRole.ok) return jsonResponse({ status: "error", message: attRole.message });
      }
      var sheetPresensi = ss.getSheetByName("web_presensi");
      var timestamp = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd HH:mm:ss");
      var day = timestamp.split(" ")[0];

      // Dedupe: tolak duplikat id_siswa + tipe yang sudah tercatat hari ini (cegah dobel antar perangkat)
      var pValues = sheetPresensi.getDataRange().getValues();
      for (var p = 1; p < pValues.length; p++) {
        var rowTime = String(pValues[p][0] || "");
        if (rowTime.indexOf(day) === 0 &&
            String(pValues[p][1]) === String(postData.id_siswa) &&
            String(pValues[p][3]) === String(postData.tipe_presensi)) {
          return jsonResponse({
            status: "already",
            message: "Presensi " + postData.nama_siswa + " (" + postData.tipe_presensi + ") sudah tercatat hari ini."
          });
        }
      }

      sheetPresensi.appendRow([
        timestamp,
        sanitizeSheetCell(postData.id_siswa),
        sanitizeSheetCell(postData.nama_siswa),
        sanitizeSheetCell(postData.tipe_presensi), // "Siswa" | "Walmur"
        sanitizeSheetCell(postData.petugas_timekeeper),
        "Hadir"
      ]);

      return jsonResponse({
        status: "success",
        message: "Presensi " + postData.nama_siswa + " (" + postData.tipe_presensi + ") berhasil dicatat!",
        timestamp: timestamp
      });
    }

    // 3. SUBMIT NILAI / UPDATE NILAI
    if (action === "submitGrade") {
      var gradeRole = requirePetugasRole(ss, postData.caller_email || postData.email_penguji, ["PENGUJI", "ADMIN"]);
      if (!gradeRole.ok) return jsonResponse({ status: "error", message: gradeRole.message });
      var sheetNilai = ss.getSheetByName("web_nilai");
      var timestamp = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd HH:mm:ss");
      var values = sheetNilai.getDataRange().getValues();
      var existingRowIndex = -1;

      // Cek apakah siswa + kategori ujian ini sudah pernah dinilai (untuk update / edit)
      for (var r = 1; r < values.length; r++) {
        if (String(values[r][1]) === String(postData.id_siswa) && String(values[r][3]) === String(postData.kategori_ujian)) {
          existingRowIndex = r + 1; // 1-indexed for Sheet
          break;
        }
      }

      var detailJsonStr = typeof postData.detail_skor_json === "object" ? JSON.stringify(postData.detail_skor_json) : postData.detail_skor_json;

      if (existingRowIndex > 0) {
        // Update existing row
        sheetNilai.getRange(existingRowIndex, 1, 1, 9).setValues([[
          timestamp,
          sanitizeSheetCell(postData.id_siswa),
          sanitizeSheetCell(postData.nama_siswa),
          sanitizeSheetCell(postData.kategori_ujian),
          sanitizeSheetCell(postData.nama_penguji),
          sanitizeSheetCell(postData.email_penguji),
          detailJsonStr,
          postData.skor_akhir_rata2,
          sanitizeSheetCell(postData.catatan_umum)
        ]]);
      } else {
        // Append new row
        sheetNilai.appendRow([
          timestamp,
          sanitizeSheetCell(postData.id_siswa),
          sanitizeSheetCell(postData.nama_siswa),
          sanitizeSheetCell(postData.kategori_ujian),
          sanitizeSheetCell(postData.nama_penguji),
          sanitizeSheetCell(postData.email_penguji),
          detailJsonStr,
          postData.skor_akhir_rata2,
          sanitizeSheetCell(postData.catatan_umum)
        ]);
      }

      return jsonResponse({
        status: "success",
        message: "Nilai ujian " + postData.kategori_ujian + " untuk " + postData.nama_siswa + " berhasil disimpan!"
      });
    }

    // 4. ADMIN CRUD - ADD JADWAL
    if (action === "adminAddSchedule") {
      if (postData.caller_email) {
        var addRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!addRole.ok) return jsonResponse({ status: "error", message: addRole.message });
      }
      var jSheet = ss.getSheetByName("web_jadwal");
      var s = postData.siswa;
      jSheet.appendRow(buildJadwalRow(jSheet, s, null));
      return jsonResponse({ status: "success", message: "Jadwal siswa berhasil ditambahkan." });
    }

    // 5. ADMIN CRUD - UPDATE JADWAL
    if (action === "adminUpdateSchedule") {
      if (postData.caller_email) {
        var updRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!updRole.ok) return jsonResponse({ status: "error", message: updRole.message });
      }
      var jSheet = ss.getSheetByName("web_jadwal");
      var s = postData.siswa;
      var vals = jSheet.getDataRange().getValues();
      var found = false;
      for (var i = 1; i < vals.length; i++) {
        if (String(vals[i][0]) === String(s.id)) {
          var updatedRow = buildJadwalRow(jSheet, s, vals[i]);
          jSheet.getRange(i + 1, 1, 1, updatedRow.length).setValues([updatedRow]);
          found = true;
          break;
        }
      }
      return jsonResponse({ status: found ? "success" : "error", message: found ? "Jadwal berhasil diperbarui." : "ID tidak ditemukan" });
    }

    // 6. ADMIN CRUD - DELETE JADWAL
    if (action === "adminDeleteSchedule") {
      if (postData.caller_email) {
        var delRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!delRole.ok) return jsonResponse({ status: "error", message: delRole.message });
      }
      var jSheet = ss.getSheetByName("web_jadwal");
      var vals = jSheet.getDataRange().getValues();
      for (var i = 1; i < vals.length; i++) {
        if (String(vals[i][0]) === String(postData.id)) {
          jSheet.deleteRow(i + 1);
          return jsonResponse({ status: "success", message: "Jadwal siswa berhasil dihapus." });
        }
      }
      return jsonResponse({ status: "error", message: "ID siswa tidak ditemukan." });
    }

    // 7. ADMIN - SIMPAN MODE UJIAN PER TANGGAL
    if (action === "adminSaveSession") {
      if (postData.caller_email) {
        var savRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!savRole.ok) return jsonResponse({ status: "error", message: savRole.message });
      }
      var sesiSheet = ss.getSheetByName("web_sesi_ujian");
      var sesi = postData.sesi || {};
      var sesiVals = sesiSheet.getDataRange().getValues();
      var sesiUpdatedAt = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd HH:mm:ss");
      var sesiRowIndex = -1;
      var sesiDateMatchIndex = -1;
      var sesiId = String(sesi.id_sesi || "").trim();
      var sesiTanggal = String(sesi.hari_tanggal || "").trim();

      for (var si = 1; si < sesiVals.length; si++) {
        var rowId = String(sesiVals[si][0] || "").trim();
        var rowTanggal = dateKey(sesiVals[si][1]);
        if (sesiId && rowId === sesiId) {
          sesiRowIndex = si + 1;
          break;
        }
        if (sesiDateMatchIndex < 0 && sesiTanggal && rowTanggal === dateKey(sesiTanggal)) {
          sesiDateMatchIndex = si + 1;
        }
      }

      if (sesiRowIndex < 0) sesiRowIndex = sesiDateMatchIndex;

      if (!sesiId) {
        sesiId = "SESI-" + String(Date.now()).slice(-6);
      }

      var sesiMode = String(sesi.mode_ujian || "").trim().toLowerCase() === "online" ? "Online" : "Offline";
      var sesiRow = [
        sanitizeSheetCell(sesiId),
        sanitizeSheetCell(sesiTanggal),
        sesiMode,
        sanitizeSheetCell(String(sesi.catatan || "").trim()),
        sesiUpdatedAt
      ];

      if (sesiRowIndex > 0) {
        sesiSheet.getRange(sesiRowIndex, 1, 1, 5).setValues([sesiRow]);
      } else {
        sesiSheet.appendRow(sesiRow);
      }

      return jsonResponse({ status: "success", message: "Mode ujian per tanggal berhasil disimpan.", id_sesi: sesiId });
    }

    // 8. ADMIN - HAPUS MODE UJIAN PER TANGGAL
    if (action === "adminDeleteSession") {
      if (postData.caller_email) {
        var delSesiRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!delSesiRole.ok) return jsonResponse({ status: "error", message: delSesiRole.message });
      }
      var sesiSheet = ss.getSheetByName("web_sesi_ujian");
      var sesiVals = sesiSheet.getDataRange().getValues();
      for (var sd = 1; sd < sesiVals.length; sd++) {
        if (String(sesiVals[sd][0]) === String(postData.id_sesi)) {
          sesiSheet.deleteRow(sd + 1);
          return jsonResponse({ status: "success", message: "Sesi ujian berhasil dihapus." });
        }
      }
      return jsonResponse({ status: "error", message: "Sesi ujian tidak ditemukan." });
    }

    // 9. ADMIN - DELETE NILAI (by id_siswa + kategori_ujian, konsisten dgn submitGrade)
    if (action === "deleteGrade") {
      if (postData.caller_email) {
        var delGradeRole = requirePetugasRole(ss, postData.caller_email, ["ADMIN"]);
        if (!delGradeRole.ok) return jsonResponse({ status: "error", message: delGradeRole.message });
      }
      var nSheet = ss.getSheetByName("web_nilai");
      var nVals = nSheet.getDataRange().getValues();
      var deleted = 0;
      for (var d = nVals.length - 1; d >= 1; d--) {
        if (String(nVals[d][1]) === String(postData.id_siswa) && String(nVals[d][3]) === String(postData.kategori_ujian)) {
          nSheet.deleteRow(d + 1);
          deleted++;
        }
      }
      return jsonResponse({ status: deleted > 0 ? "success" : "error", message: deleted > 0 ? "Entri nilai berhasil dihapus." : "Entri nilai tidak ditemukan." });
    }

    return jsonResponse({ status: "error", message: "Aksi tidak dikenali: " + action });

  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

// Helper: Verifikasi Petugas
function verifyPetugas(ss, email) {
  if (!email) {
    return { status: "error", message: "Email wajib diisi" };
  }

  var isSuperAdmin = (email === ADMIN_EMAIL);
  var pengujiSheet = ss.getSheetByName("web_penguji");
  var pengujiData = pengujiSheet ? pengujiSheet.getDataRange().getValues() : [];
  
  var officialName = "";
  for (var i = 1; i < pengujiData.length; i++) {
    var rowEmail = String(pengujiData[i][1] || "").trim().toLowerCase();
    if (rowEmail === email) {
      officialName = String(pengujiData[i][0] || "").trim();
      break;
    }
  }

  if (isSuperAdmin && !officialName) {
    officialName = "Tim Kurikulum AL-WILDAN 29 (Admin)";
  }

  if (!officialName && !isSuperAdmin) {
    return {
      status: "error",
      message: "Email tidak terdaftar di daftar penguji/petugas AL-WILDAN 29 DEPOK."
    };
  }

  // Hitung peran aktif dari sheet web_jadwal
  var jSheet = ss.getSheetByName("web_jadwal");
  var jData = jSheet ? jSheet.getDataRange().getValues() : [];
  
  var isTimekeeper = false;
  var isPenguji = false;

  for (var j = 1; j < jData.length; j++) {
    var p_alq = String(jData[j][14] || "").trim();
    var p_cat = String(jData[j][15] || "").trim();
    var tk_s = String(jData[j][16] || "").trim();
    var int_w = String(jData[j][17] || "").trim();
    var tk_w = String(jData[j][18] || "").trim();

    if (p_alq === officialName || p_cat === officialName || int_w === officialName) {
      isPenguji = true;
    }
    if (tk_s === officialName || tk_w === officialName) {
      isTimekeeper = true;
    }
  }

  var roles = [];
  if (isSuperAdmin) {
    roles.push("ADMIN");
  }
  if (isTimekeeper || isSuperAdmin) {
    roles.push("TIMEKEEPER");
  }
  if (isPenguji || isSuperAdmin) {
    roles.push("PENGUJI");
  }

  if (roles.length === 0) {
    roles.push("PENGUJI"); // default fallback
  }

  return {
    status: "success",
    data: {
      email: email,
      nama: officialName,
      availableRoles: roles,
      activeRole: roles[0]
    }
  };
}

// Convert 2D array to array of objects
function sheetToObjects(sheet) {
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var headers = data[0];
  var result = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      var key = String(headers[j]).trim().replace(/\\s+/g, "_").toLowerCase();
      obj[key] = row[j];
    }
    result.push(obj);
  }
  return result;
}
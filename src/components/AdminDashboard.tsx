import React, { useState, useMemo, useEffect } from "react";
import {
  Shield,
  Users,
  CheckCircle2,
  BarChart3,
  Download,
  Plus,
  Edit,
  Eye,
  Trash2,
  Search,
  ExternalLink,
  Copy,
  Check,
  Code,
  Database,
  Clock,
  FileSpreadsheet,
  RefreshCw,
  Filter,
  X,
  Save,
  Printer,
  Send,
  MessageCircle,
  CalendarDays,
  Wifi,
  WifiOff,
  RotateCcw,
  Flame,
  Zap,
  Upload,
  FileDown,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Link2,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  SiswaJadwal,
  PresensiRecord,
  NilaiRecord,
  UserSession,
  KategoriUjian,
  SesiUjian,
  ModeUjian,
  formatKelas,
  getJenjangFromKelas,
  parseStartTimeMinutes,
  parseTimeRange,
  summarizeWaktuAll,
  getWaktuRangeForDate,
  toISODate,
  formatTanggalUjian,
  getModeUjianForDate,
  pickSesiUjianForDate,
  resolveKehadiran,
} from "../types/spmb";
import { apiService } from "../services/apiService";
import { isFirebaseConfigured } from "../services/firebase";
import {
  downloadJadwalCsvTemplate,
  parseJadwalFile,
  parseJadwalFromUrl,
  ParseJadwalResult,
} from "../utils/csvJadwal";
import {
  buildPresentIncompleteRows,
  buildGradedButAbsentRows,
  groupBroadcastByPenguji,
  groupBroadcastByTimekeeper,
  buildPesanPenguji,
  buildPesanTimekeeper,
  buildPesanWaliMurid,
  buildPesanPengujiTanggal,
  displayKategori,
  hasPresensi,
} from "../utils/broadcast";
import { buildRekapPenguji } from "../utils/rekapPenguji";
import { getMeetingUrl } from "../utils/meeting";
import { SPREADSHEET_URL, SCHOOL_LOGO_URL } from "../data/mockData";
import { RubrikModal } from "./RubrikModal";
import { ConfirmDialog } from "./ConfirmDialog";

interface AdminDashboardProps {
  session: UserSession;
  jadwalList: SiswaJadwal[];
  presensiList: PresensiRecord[];
  nilaiList: NilaiRecord[];
  sesiUjianList: SesiUjian[];
  onDataChanged: () => void;
  showToast: (
    title: string,
    message: string,
    type: "success" | "error" | "info",
  ) => void;
}

type TimeField = "waktu_alq_arab" | "waktu_catung_eng" | "waktu_interview";
type TimeInputPair = { start: string; end: string };
type StudentTimeInputs = Record<TimeField, TimeInputPair>;
type StudentFormDraft = Omit<SiswaJadwal, "gender"> & {
  gender: "L" | "P" | "";
};
type KehadiranFilter = "Semua" | "Hadir" | "Belum Hadir";

type SessionDateRow = {
  date: string;
  count: number;
  activeCount: number;
  selesaiCount: number;
  rescheduleCount: number;
  batalCount: number;
  mode: ModeUjian;
  id_sesi: string;
  waktuRange: string;
};

const TIME_FIELDS: TimeField[] = [
  "waktu_alq_arab",
  "waktu_catung_eng",
  "waktu_interview",
];

const BULK_COMPARE_FIELDS: Array<{ key: keyof SiswaJadwal; label: string }> = [
  { key: "nama_siswa", label: "Nama Siswa" },
  { key: "kelas", label: "Kelas" },
  { key: "gender", label: "Gender" },
  { key: "hari_tanggal", label: "Tanggal Ujian" },
  { key: "gelombang", label: "Gelombang" },
  { key: "waktu_all", label: "Waktu Total (All)" },
  { key: "waktu_alq_arab", label: "Waktu Al-Qur'an & Arab" },
  { key: "waktu_catung_eng", label: "Waktu Calistung & Eng" },
  { key: "waktu_interview", label: "Waktu Interview" },
  { key: "ruangan_siswa", label: "Ruangan Siswa" },
  { key: "ruangan_walmur", label: "Ruangan Walmur" },
  { key: "penguji_alq_arab", label: "Penguji Al-Qur'an & Arab" },
  { key: "penguji_catung_eng", label: "Penguji Calistung & Eng" },
  { key: "timekeeper_siswa", label: "Timekeeper Siswa" },
  { key: "interview_walmur", label: "Interviewer Walmur" },
  { key: "timekeeper_walmur", label: "Timekeeper Walmur" },
  { key: "status", label: "Status" },
  { key: "status_kehadiran_siswa", label: "Kehadiran Siswa" },
  { key: "status_kehadiran_walmur", label: "Kehadiran Walmur" },
];

function normalizeFieldValue(key: keyof SiswaJadwal, value: unknown): string {
  const str = String(value ?? "").trim();
  if (key === "hari_tanggal" && str) {
    return toISODate(str) || str;
  }
  return str;
}

function getSiswaFieldDiffs(
  existing: SiswaJadwal | undefined,
  incoming: SiswaJadwal,
): Array<{
  key: keyof SiswaJadwal;
  label: string;
  oldVal: string;
  newVal: string;
}> {
  if (!existing) return [];
  const diffs: Array<{
    key: keyof SiswaJadwal;
    label: string;
    oldVal: string;
    newVal: string;
  }> = [];

  for (const { key, label } of BULK_COMPARE_FIELDS) {
    const oldVal = normalizeFieldValue(key, existing[key]);
    const newVal = normalizeFieldValue(key, incoming[key]);
    if (oldVal !== newVal) {
      diffs.push({
        key,
        label,
        oldVal: oldVal || "-",
        newVal: newVal || "-",
      });
    }
  }
  return diffs;
}

const STUDENT_CLASS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "SD 1", label: "SD - Kelas 1" },
  { value: "SD 2", label: "SD - Kelas 2" },
  { value: "SD 3", label: "SD - Kelas 3" },
  { value: "SD 4", label: "SD - Kelas 4" },
  { value: "SD 5", label: "SD - Kelas 5" },
  { value: "SD 6", label: "SD - Kelas 6" },
  { value: "SMP 7", label: "SMP - Kelas 7" },
  { value: "SMP 8", label: "SMP - Kelas 8" },
  { value: "SMP 9", label: "SMP - Kelas 9" },
  { value: "SMA 10", label: "SMA - Kelas 10" },
  { value: "SMA 11", label: "SMA - Kelas 11" },
  { value: "SMA 12", label: "SMA - Kelas 12" },
];

const EMPTY_STUDENT_FORM: StudentFormDraft = {
  id: "",
  nama_siswa: "",
  kelas: "",
  gender: "",
  ruangan_siswa: "",
  waktu_all: "",
  waktu_alq_arab: "",
  waktu_catung_eng: "",
  ruangan_walmur: "",
  penguji_alq_arab: "",
  penguji_catung_eng: "",
  timekeeper_siswa: "",
  interview_walmur: "",
  timekeeper_walmur: "",
  waktu_interview: "",
  hari_tanggal: "",
  status: "Aktif",
  status_kehadiran_siswa: "",
  status_kehadiran_walmur: "",
  gelombang: "",
};

const SCORE_LABELS: Record<string, string> = {
  baca_indo: "Membaca Bahasa Indonesia",
  paham_indo: "Memahami Teks Bahasa Indonesia",
  baca_inggris: "Membaca Bahasa Inggris",
  paham_inggris: "Memahami Teks Bahasa Inggris",
  fluency: "Fluency",
  vocab_grammar: "Vocabulary & Grammar",
  critical_thinking: "Critical Thinking",
  expression_clarity: "Expression & Clarity",
  tilawah: "Tilawah",
  makhorijul_huruf: "Makhorijul Huruf",
  sifatul_huruf: "Sifatul Huruf",
  kelancaran: "Kelancaran",
  percaya_diri: "Percaya Diri",
  kejelasan: "Kejelasan",
  adab: "Adab",
  kelekatan_skor: "Kelekatan Anak & Orang Tua",
  asertif_skor: "Asertif Anak",
  kognitif_skor: "Perkembangan Kognitif",
  peran_skor: "Keterlibatan Peran Ayah & Bunda",
  sentuhan_skor: "Sentuhan Perkembangan",
  kebutuhan_khusus_skor: "Kebutuhan Khusus / Perilaku Spesial",
  pantauan_ibadah_skor: "Pantauan Ibadah & Hafalan",
  pertemanan_skor: "Pantauan Pertemanan",
  nilai_karakter_skor: "Nilai Karakter & Kolaborasi",
  kesulitan_skor: "Respons terhadap Kesulitan",
};

type GradeDetailRow = {
  key: string;
  label: string;
  score: string;
  note?: string;
};

const isNoteKey = (key: string): boolean =>
  key === "catatan" || key.startsWith("catatan_") || key.endsWith("_catatan");

const getScoreNote = (
  detail: Record<string, number | string | boolean>,
  scoreKey: string,
): string | undefined => {
  const candidates = [
    detail[`${scoreKey}_catatan`],
    detail[`catatan_${scoreKey}`],
    detail[scoreKey.replace(/_skor$/, "_catatan")],
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim();
  }
  return undefined;
};

const needsAsesmenPsikologi = (nilai?: NilaiRecord): boolean =>
  Boolean(nilai?.detail_skor_json?.perlu_asesmen_psikologi);

const buildGradeDetailRows = (
  detail?: Record<string, number | string | boolean> | null,
): GradeDetailRow[] => {
  if (!detail) return [];
  const rows: GradeDetailRow[] = [];
  Object.entries(detail).forEach(([key, value]) => {
    if (isNoteKey(key)) return;
    const isScore =
      typeof value === "number" ||
      (typeof value === "string" &&
        value.trim() !== "" &&
        !Number.isNaN(Number(value)));
    if (!isScore) return;
    rows.push({
      key,
      label: SCORE_LABELS[key] || key.replace(/_/g, " "),
      score: String(value),
      note: getScoreNote(detail, key),
    });
  });
  return rows;
};

const formatWaktuInput = (timestamp: string): string => {
  if (!timestamp) return "-";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return date
    .toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
    .replace(/\./g, ":");
};

const createEmptyTimeInputs = (): StudentTimeInputs => ({
  waktu_alq_arab: { start: "", end: "" },
  waktu_catung_eng: { start: "", end: "" },
  waktu_interview: { start: "", end: "" },
});

const minutesToTimeValue = (total: number): string => {
  const hour = Math.floor(total / 60) % 24;
  const minute = total % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

const timeRangeToInputs = (value: string): TimeInputPair => {
  const range = parseTimeRange(value);
  if (!range) return { start: "", end: "" };
  return {
    start: minutesToTimeValue(range.start),
    end: minutesToTimeValue(range.end),
  };
};

const composeTimeRange = (pair: TimeInputPair): string => {
  if (!pair.start || !pair.end) return "";
  return `${pair.start} - ${pair.end}`;
};

const timeValueToMinutes = (value: string): number => {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};

const formatTanggalSingkat = (iso: string): string => {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  session,
  jadwalList,
  presensiList,
  nilaiList,
  sesiUjianList,
  onDataChanged,
  showToast,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<
    | "kpi"
    | "jadwal"
    | "nilai"
    | "rekap-penguji"
    | "broadcast"
    | "export"
    | "gas"
    | "cetak"
  >("kpi");
  const [searchFilter, setSearchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    SiswaJadwal["status"] | "Semua"
  >("Aktif");
  const [dateFilter, setDateFilter] = useState("");
  const [kehadiranSiswaFilter, setKehadiranSiswaFilter] =
    useState<KehadiranFilter>("Semua");
  const [kehadiranWalmurFilter, setKehadiranWalmurFilter] =
    useState<KehadiranFilter>("Semua");
  const [asesmenPsikologiOnly, setAsesmenPsikologiOnly] = useState(false);
  const [nilaiSearch, setNilaiSearch] = useState("");
  const [nilaiAsesmenPsikologiOnly, setNilaiAsesmenPsikologiOnly] =
    useState(false);
  const [rekapDateFrom, setRekapDateFrom] = useState("");
  const [rekapDateTo, setRekapDateTo] = useState("");
  const [rekapSearch, setRekapSearch] = useState("");
  const [rekapPeranFilter, setRekapPeranFilter] = useState<
    "Semua" | "Penguji" | "Timekeeper"
  >("Semua");
  const [copiedStudentId, setCopiedStudentId] = useState<string | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: "danger" | "warning" | "info";
    onConfirm: () => void;
  } | null>(null);

  // Print target state untuk cetak jadwal per ruangan
  const [printTarget, setPrintTarget] = useState<null | {
    group: "siswa" | "walmur";
    room: string | null;
  }>(null);
  const [cetakDateFilter, setCetakDateFilter] = useState("");
  const [cetakSearch, setCetakSearch] = useState("");
  const [cetakViewFilter, setCetakViewFilter] = useState<
    "all" | "siswa" | "walmur"
  >("all");

  // Student CRUD Modal State
  const [isStudentModalOpen, setIsStudentModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [studentFormData, setStudentFormData] = useState<StudentFormDraft>({
    ...EMPTY_STUDENT_FORM,
  });
  const [studentTimeInputs, setStudentTimeInputs] = useState<StudentTimeInputs>(
    createEmptyTimeInputs,
  );
  const [duplicateStudentConfirm, setDuplicateStudentConfirm] = useState<{
    existing: SiswaJadwal;
    incoming: SiswaJadwal;
  } | null>(null);

  // Bulk Import CSV/Excel/Link State
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [bulkImportMode, setBulkImportMode] = useState<"file" | "url">("file");
  const [bulkImportFile, setBulkImportFile] = useState<File | null>(null);
  const [bulkImportUrl, setBulkImportUrl] = useState("");
  const [isFetchingBulkUrl, setIsFetchingBulkUrl] = useState(false);
  const [bulkParsedData, setBulkParsedData] = useState<SiswaJadwal[]>([]);
  const [bulkParseErrors, setBulkParseErrors] = useState<string[]>([]);
  const [showOnlyBulkDuplicates, setShowOnlyBulkDuplicates] = useState(false);
  const [isBulkDuplicateConfirmOpen, setIsBulkDuplicateConfirmOpen] =
    useState(false);
  const [expandedConflictKeys, setExpandedConflictKeys] = useState<
    Record<string, boolean>
  >({});
  const [isImporting, setIsImporting] = useState(false);

  const existingIdMap = useMemo(() => {
    const map = new Map<string, SiswaJadwal>();
    jadwalList.forEach((s) => {
      map.set(String(s.id).trim().toUpperCase(), s);
    });
    return map;
  }, [jadwalList]);

  const bulkDuplicateRows = useMemo(
    () =>
      bulkParsedData.filter((row) =>
        existingIdMap.has(String(row.id).trim().toUpperCase()),
      ),
    [bulkParsedData, existingIdMap],
  );

  const bulkNewRows = useMemo(
    () =>
      bulkParsedData.filter(
        (row) => !existingIdMap.has(String(row.id).trim().toUpperCase()),
      ),
    [bulkParsedData, existingIdMap],
  );

  const bulkOverlapCount = bulkDuplicateRows.length;

  // Sync Penguji from Spreadsheet State
  const [isSyncingPenguji, setIsSyncingPenguji] = useState(false);

  const [isSessionDateModalOpen, setIsSessionDateModalOpen] = useState(false);
  const [sessionDateForm, setSessionDateForm] = useState<{
    date: string;
    mode: ModeUjian;
  }>({
    date: "",
    mode: "Offline",
  });
  const [sessionDateSearch, setSessionDateSearch] = useState("");

  const rekapGelombangOptions = useMemo(() => {
    const from = toISODate(rekapDateFrom);
    const to = toISODate(rekapDateTo);
    const set = new Set<string>();
    let hasTanpa = false;

    jadwalList.forEach((s) => {
      const iso = toISODate(s.hari_tanggal);
      if (from && iso && iso < from) return;
      if (to && iso && iso > to) return;

      const g = (s.gelombang || "").trim();
      if (g) {
        set.add(g);
      } else {
        hasTanpa = true;
      }
    });

    const arr = Array.from(set).sort((a, b) =>
      a.localeCompare(b, "id", { numeric: true }),
    );
    if (hasTanpa) arr.push("Tanpa Gelombang");
    return arr;
  }, [jadwalList, rekapDateFrom, rekapDateTo]);

  const [rekapGelombangFilter, setRekapGelombangFilter] = useState<string[]>(
    [],
  );

  useEffect(() => {
    // Otomatis sinkronkan daftar penguji dari Google Spreadsheet sheet web_penguji di background
    apiService.syncPengujiFromSpreadsheet().catch((err) => {
      console.warn("Background auto-sync penguji sheet info:", err);
    });
  }, []);

  useEffect(() => {
    if (rekapGelombangFilter.length === 0) return;
    const valid = rekapGelombangFilter.filter((g) =>
      rekapGelombangOptions.includes(g),
    );
    if (valid.length !== rekapGelombangFilter.length) {
      setRekapGelombangFilter(valid);
    }
  }, [rekapGelombangOptions, rekapGelombangFilter]);

  const pengujiList = apiService.getPengujiList();

  const sessionDateRows = useMemo(() => {
    const map = new Map<string, SessionDateRow>();
    jadwalList.forEach((siswa) => {
      const iso = toISODate(siswa.hari_tanggal);
      if (!iso) return;
      let row = map.get(iso);
      if (!row) {
        const sesi = pickSesiUjianForDate(sesiUjianList, iso);
        row = {
          date: iso,
          count: 0,
          activeCount: 0,
          selesaiCount: 0,
          rescheduleCount: 0,
          batalCount: 0,
          mode: sesi?.mode_ujian === "Online" ? "Online" : "Offline",
          id_sesi: sesi?.id_sesi || "",
          waktuRange: "",
        };
        map.set(iso, row);
      }
      row.count += 1;
      if (siswa.status === "Selesai") {
        row.selesaiCount += 1;
      } else if (siswa.status === "Reschedule") {
        row.rescheduleCount += 1;
      } else if (siswa.status === "Batal Daftar") {
        row.batalCount += 1;
      } else {
        row.activeCount += 1;
      }
    });
    const sessionDates = new Set<string>();
    sesiUjianList.forEach((sesi) => {
      const iso = toISODate(sesi.hari_tanggal);
      if (iso) sessionDates.add(iso);
    });
    sessionDates.forEach((iso) => {
      const sesi = pickSesiUjianForDate(sesiUjianList, iso);
      if (!sesi) return;
      const existing = map.get(iso);
      if (existing) {
        existing.mode = sesi.mode_ujian;
        existing.id_sesi = sesi.id_sesi;
      } else {
        map.set(iso, {
          date: iso,
          count: 0,
          activeCount: 0,
          selesaiCount: 0,
          rescheduleCount: 0,
          batalCount: 0,
          mode: sesi.mode_ujian,
          id_sesi: sesi.id_sesi,
          waktuRange: "",
        });
      }
    });
    return Array.from(map.values())
      .map((row) => ({
        ...row,
        waktuRange: getWaktuRangeForDate(jadwalList, row.date),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [jadwalList, sesiUjianList]);

  const filteredSessionDateRows = useMemo(() => {
    const q = sessionDateSearch.trim().toLowerCase();
    if (!q) return sessionDateRows;
    return sessionDateRows.filter((row) => {
      const formatted = formatTanggalUjian(row.date).toLowerCase();
      return row.date.includes(q) || formatted.includes(q);
    });
  }, [sessionDateRows, sessionDateSearch]);

  const waliBroadcastByDate = useMemo(() => {
    const map = new Map<string, { onlineUrl: string; message: string }>();
    sessionDateRows.forEach((row) => {
      const students = jadwalList.filter(
        (siswa) =>
          siswa.status === "Aktif" &&
          toISODate(siswa.hari_tanggal) === row.date,
      );
      let onlineUrl = "";
      if (row.mode === "Online") {
        for (const siswa of students) {
          const url =
            getMeetingUrl(siswa.ruangan_siswa) ||
            getMeetingUrl(siswa.ruangan_walmur);
          if (url) {
            onlineUrl = url;
            break;
          }
        }
      }

      map.set(row.date, {
        onlineUrl,
        message: buildPesanWaliMurid(row.date, row.mode, onlineUrl),
      });
    });
    return map;
  }, [sessionDateRows, jadwalList]);

  const pengujiBroadcastByDate = useMemo(() => {
    const map = new Map<
      string,
      { count: number; message: string; missingRoles: string[] }
    >();
    sessionDateRows.forEach((row) => {
      const students = jadwalList.filter(
        (siswa) =>
          siswa.status === "Aktif" &&
          toISODate(siswa.hari_tanggal) === row.date,
      );
      const pengujiMap = new Map<
        string,
        { nama: string; peran: Set<string> }
      >();
      const roleFields: Array<{
        field: "penguji_alq_arab" | "penguji_catung_eng" | "interview_walmur";
        label: string;
      }> = [
        { field: "penguji_alq_arab", label: "Al-Qur'an/Bahasa Arab" },
        { field: "penguji_catung_eng", label: "Calistung/English" },
        { field: "interview_walmur", label: "Wawancara Orang Tua" },
      ];

      students.forEach((siswa) => {
        roleFields.forEach(({ field, label }) => {
          const nama = (siswa[field] || "").trim();
          if (!nama || nama === "-") return;
          const key = nama.toLowerCase();
          const existing = pengujiMap.get(key);
          if (existing) {
            existing.peran.add(label);
          } else {
            pengujiMap.set(key, { nama, peran: new Set([label]) });
          }
        });
      });

      const pengujiItems = Array.from(pengujiMap.values())
        .map((item) => ({ nama: item.nama, peran: Array.from(item.peran) }))
        .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
      const missingRoles = roleFields
        .filter(
          ({ field }) =>
            !students.some((siswa) => {
              const nama = (siswa[field] || "").trim();
              return Boolean(nama) && nama !== "-";
            }),
        )
        .map(({ label }) => label);
      const onlineUrl = waliBroadcastByDate.get(row.date)?.onlineUrl || "";

      map.set(row.date, {
        count: pengujiItems.length,
        message: buildPesanPengujiTanggal(
          row.date,
          row.mode,
          onlineUrl,
          pengujiItems,
          students.length,
          row.waktuRange,
        ),
        missingRoles,
      });
    });
    return map;
  }, [sessionDateRows, jadwalList, waliBroadcastByDate]);

  const jadwalDateOptions = useMemo(() => {
    const counts = new Map<string, number>();
    jadwalList.forEach((siswa) => {
      const iso = toISODate(siswa.hari_tanggal);
      if (!iso) return;
      counts.set(iso, (counts.get(iso) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [jadwalList]);

  useEffect(() => {
    if (
      dateFilter &&
      !jadwalDateOptions.some((option) => option.date === dateFilter)
    ) {
      setDateFilter("");
    }
  }, [dateFilter, jadwalDateOptions]);

  const asesmenPsikologiRecords = useMemo(
    () =>
      nilaiList.filter(
        (n) =>
          n.kategori_ujian === "Interview Walmur" && needsAsesmenPsikologi(n),
      ),
    [nilaiList],
  );

  const asesmenPsikologiIds = useMemo(() => {
    const ids = new Set<string>();
    asesmenPsikologiRecords.forEach((n) => {
      ids.add(n.id_siswa.toUpperCase());
    });
    return ids;
  }, [asesmenPsikologiRecords]);

  const filteredNilaiList = useMemo(() => {
    const q = nilaiSearch.trim().toLowerCase();
    return nilaiList.filter((n) => {
      if (
        nilaiAsesmenPsikologiOnly &&
        !(n.kategori_ujian === "Interview Walmur" && needsAsesmenPsikologi(n))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        n.nama_siswa.toLowerCase().includes(q) ||
        n.id_siswa.toLowerCase().includes(q)
      );
    });
  }, [nilaiList, nilaiSearch, nilaiAsesmenPsikologiOnly]);

  const filteredJadwalList = useMemo(() => {
    const query = searchFilter.trim().toLowerCase();
    return jadwalList
      .filter((siswa) => {
        if (statusFilter !== "Semua" && siswa.status !== statusFilter)
          return false;
        if (dateFilter && toISODate(siswa.hari_tanggal) !== dateFilter)
          return false;
        if (
          kehadiranSiswaFilter !== "Semua" &&
          resolveKehadiran(siswa, presensiList, "Siswa") !==
            kehadiranSiswaFilter
        )
          return false;
        if (
          kehadiranWalmurFilter !== "Semua" &&
          resolveKehadiran(siswa, presensiList, "Walmur") !==
            kehadiranWalmurFilter
        )
          return false;
        if (
          asesmenPsikologiOnly &&
          !asesmenPsikologiIds.has(siswa.id.toUpperCase())
        )
          return false;
        if (!query) return true;
        return (
          siswa.nama_siswa.toLowerCase().includes(query) ||
          siswa.id.toLowerCase().includes(query) ||
          siswa.kelas.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        const dateA = toISODate(a.hari_tanggal);
        const dateB = toISODate(b.hari_tanggal);
        if (dateA && dateB && dateA !== dateB)
          return dateA.localeCompare(dateB);
        if (dateA && !dateB) return -1;
        if (!dateA && dateB) return 1;

        const timeA = parseStartTimeMinutes(a.waktu_all);
        const timeB = parseStartTimeMinutes(b.waktu_all);
        if (timeA !== timeB) return timeA - timeB;

        const interviewA = parseStartTimeMinutes(a.waktu_interview);
        const interviewB = parseStartTimeMinutes(b.waktu_interview);
        if (interviewA !== interviewB) return interviewA - interviewB;

        return (a.id || "").localeCompare(b.id || "");
      });
  }, [
    jadwalList,
    statusFilter,
    dateFilter,
    kehadiranSiswaFilter,
    kehadiranWalmurFilter,
    asesmenPsikologiOnly,
    asesmenPsikologiIds,
    searchFilter,
    presensiList,
  ]);

  const hasJadwalFilter =
    Boolean(dateFilter) ||
    kehadiranSiswaFilter !== "Semua" ||
    kehadiranWalmurFilter !== "Semua" ||
    asesmenPsikologiOnly;

  const resetJadwalFilters = () => {
    setDateFilter("");
    setKehadiranSiswaFilter("Semua");
    setKehadiranWalmurFilter("Semua");
    setAsesmenPsikologiOnly(false);
  };

  const handleSetSessionMode = (date: string, mode: ModeUjian) => {
    const sesi = pickSesiUjianForDate(sesiUjianList, date);
    const res = apiService.saveSesiUjian({
      id_sesi: sesi?.id_sesi || "",
      hari_tanggal: date,
      mode_ujian: mode,
      catatan: sesi?.catatan || "",
      updated_at: "",
    });
    if (res.success) {
      showToast(
        "Mode Ujian Disimpan",
        `Tanggal ${formatTanggalUjian(date)} diatur ke mode ${mode}.`,
        "success",
      );
      onDataChanged();
    } else {
      showToast("Gagal", res.message, "error");
    }
  };

  const openSessionDateModal = () => {
    setSessionDateForm({ date: "", mode: "Offline" });
    setIsSessionDateModalOpen(true);
  };

  const handleSessionDateChange = (value: string) => {
    const iso = toISODate(value);
    const existing = iso ? pickSesiUjianForDate(sesiUjianList, iso) : undefined;
    setSessionDateForm({
      date: value,
      mode: existing?.mode_ujian === "Online" ? "Online" : "Offline",
    });
  };

  const handleSaveSessionDate = (e: React.FormEvent) => {
    e.preventDefault();
    const iso = toISODate(sessionDateForm.date);
    if (!iso) {
      showToast(
        "Tanggal Belum Diisi",
        "Pilih tanggal ujian terlebih dahulu.",
        "error",
      );
      return;
    }

    const existing = pickSesiUjianForDate(sesiUjianList, iso);
    const res = apiService.saveSesiUjian({
      id_sesi: existing?.id_sesi || "",
      hari_tanggal: iso,
      mode_ujian: sessionDateForm.mode,
      catatan: existing?.catatan || "",
      updated_at: "",
    });

    if (res.success) {
      showToast(
        existing ? "Mode Tanggal Diperbarui" : "Tanggal Ditambahkan",
        `Tanggal ${formatTanggalUjian(iso)} diatur ke mode ${sessionDateForm.mode}.`,
        "success",
      );
      setIsSessionDateModalOpen(false);
      onDataChanged();
    } else {
      showToast("Gagal", res.message, "error");
    }
  };

  const handleDeleteSessionDate = (row: SessionDateRow) => {
    if (!row.id_sesi) return;
    setConfirmDialog({
      title: "Hapus Tanggal Ujian?",
      message: `Tanggal ${formatTanggalUjian(row.date)} belum memiliki siswa. Hapus tanggal ini dari daftar?`,
      confirmLabel: "Hapus",
      variant: "danger",
      onConfirm: () => {
        const res = apiService.deleteSesiUjian(row.id_sesi);
        if (res.success) {
          showToast("Tanggal Dihapus", res.message, "info");
          onDataChanged();
        } else {
          showToast("Gagal", res.message, "error");
        }
      },
    });
  };

  // Admin Grade Edit Modal
  const [editingGradeStudent, setEditingGradeStudent] =
    useState<SiswaJadwal | null>(null);
  const [editingGradeKategori, setEditingGradeKategori] =
    useState<KategoriUjian>("Calistung");
  const [isGradeModalOpen, setIsGradeModalOpen] = useState(false);
  const [viewingGradeRecord, setViewingGradeRecord] =
    useState<NilaiRecord | null>(null);

  // KPI Calculations
  const activeJadwalList = useMemo(
    () => jadwalList.filter((s) => s.status === "Aktif"),
    [jadwalList],
  );
  const activeJadwalByDate = useMemo(() => {
    if (!dateFilter) return activeJadwalList;
    return activeJadwalList.filter(
      (s) => toISODate(s.hari_tanggal) === dateFilter,
    );
  }, [activeJadwalList, dateFilter]);
  const activeIds = useMemo(
    () => new Set(activeJadwalList.map((s) => s.id)),
    [activeJadwalList],
  );

  const kpiData = useMemo(() => {
    const totalSiswa = activeJadwalList.length;

    // Student Attendance (hormati override admin)
    const hadirSiswaIds = new Set(
      activeJadwalList
        .filter((s) => resolveKehadiran(s, presensiList, "Siswa") === "Hadir")
        .map((s) => s.id),
    );
    const hadirSiswaCount = hadirSiswaIds.size;
    const hadirSiswaPercent = totalSiswa
      ? Math.round((hadirSiswaCount / totalSiswa) * 100)
      : 0;

    // Walmur Attendance (hormati override admin)
    const hadirWalmurIds = new Set(
      activeJadwalList
        .filter((s) => resolveKehadiran(s, presensiList, "Walmur") === "Hadir")
        .map((s) => s.id),
    );
    const hadirWalmurCount = hadirWalmurIds.size;
    const hadirWalmurPercent = totalSiswa
      ? Math.round((hadirWalmurCount / totalSiswa) * 100)
      : 0;

    // Grades completion
    const quranDoneIds = new Set(
      nilaiList
        .filter(
          (n) =>
            activeIds.has(n.id_siswa) &&
            (n.kategori_ujian === "Al-Quran SD" ||
              n.kategori_ujian === "Al-Quran SMP/SMA"),
        )
        .map((n) => n.id_siswa),
    );
    const catungEngDoneIds = new Set(
      nilaiList
        .filter(
          (n) =>
            activeIds.has(n.id_siswa) &&
            (n.kategori_ujian === "Calistung" ||
              n.kategori_ujian === "English"),
        )
        .map((n) => n.id_siswa),
    );
    const interviewDoneIds = new Set(
      nilaiList
        .filter(
          (n) =>
            activeIds.has(n.id_siswa) &&
            n.kategori_ujian === "Interview Walmur",
        )
        .map((n) => n.id_siswa),
    );

    return {
      totalSiswa,
      hadirSiswaCount,
      hadirSiswaPercent,
      hadirWalmurCount,
      hadirWalmurPercent,
      quranDoneCount: quranDoneIds.size,
      quranDonePercent: totalSiswa
        ? Math.round((quranDoneIds.size / totalSiswa) * 100)
        : 0,
      catungEngDoneCount: catungEngDoneIds.size,
      catungEngDonePercent: totalSiswa
        ? Math.round((catungEngDoneIds.size / totalSiswa) * 100)
        : 0,
      interviewDoneCount: interviewDoneIds.size,
      interviewDonePercent: totalSiswa
        ? Math.round((interviewDoneIds.size / totalSiswa) * 100)
        : 0,
    };
  }, [activeJadwalList, presensiList, nilaiList, activeIds]);

  const rekapPenguji = useMemo(
    () =>
      buildRekapPenguji(jadwalList, nilaiList, presensiList, {
        from: rekapDateFrom,
        to: rekapDateTo,
        search: rekapSearch,
        peran: rekapPeranFilter,
        gelombang: rekapGelombangFilter,
      }),
    [
      jadwalList,
      nilaiList,
      presensiList,
      rekapDateFrom,
      rekapDateTo,
      rekapSearch,
      rekapPeranFilter,
      rekapGelombangFilter,
    ],
  );

  const rekapMinDate = rekapPenguji.availableDates[0] || "";
  const rekapMaxDate =
    rekapPenguji.availableDates[rekapPenguji.availableDates.length - 1] || "";

  const handleRekapDateFromChange = (value: string) => {
    setRekapDateFrom(value);
    if (value && rekapDateTo && value > rekapDateTo) {
      setRekapDateTo(value);
    }
  };

  const handleRekapDateToChange = (value: string) => {
    setRekapDateTo(value);
    if (value && rekapDateFrom && value < rekapDateFrom) {
      setRekapDateFrom(value);
    }
  };

  const resetRekapFilters = () => {
    setRekapDateFrom("");
    setRekapDateTo("");
    setRekapSearch("");
    setRekapPeranFilter("Semua");
    setRekapGelombangFilter([]);
  };

  const hasRekapFilter =
    Boolean(rekapDateFrom) ||
    Boolean(rekapDateTo) ||
    Boolean(rekapSearch.trim()) ||
    rekapPeranFilter !== "Semua" ||
    rekapGelombangFilter.length > 0;

  // Handle Save Student (Add or Edit)
  const handleSaveStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const gender = studentFormData.gender;

    if (
      !studentFormData.id.trim() ||
      !studentFormData.nama_siswa.trim() ||
      !studentFormData.kelas.trim() ||
      !gender ||
      !toISODate(studentFormData.hari_tanggal)
    ) {
      showToast(
        "Form Tidak Lengkap",
        "ID / NIS, nama, kelas, jenis kelamin, dan tanggal ujian wajib diisi!",
        "error",
      );
      return;
    }

    const incompleteTime = TIME_FIELDS.find((field) => {
      const pair = studentTimeInputs[field];
      return Boolean(pair.start) !== Boolean(pair.end);
    });
    if (incompleteTime) {
      showToast(
        "Waktu Belum Lengkap",
        "Isi jam mulai dan jam selesai untuk setiap waktu ujian.",
        "error",
      );
      return;
    }

    const invalidTime = TIME_FIELDS.find((field) => {
      const pair = studentTimeInputs[field];
      return (
        pair.start &&
        pair.end &&
        timeValueToMinutes(pair.end) <= timeValueToMinutes(pair.start)
      );
    });
    if (invalidTime) {
      showToast(
        "Waktu Tidak Valid",
        "Jam selesai harus lebih besar dari jam mulai.",
        "error",
      );
      return;
    }

    const cleanId = studentFormData.id.trim();
    const payload: SiswaJadwal = {
      ...studentFormData,
      id: cleanId,
      gender,
      waktu_all: summarizeWaktuAll(
        studentFormData.waktu_alq_arab,
        studentFormData.waktu_catung_eng,
        studentFormData.waktu_interview,
      ),
    };

    if (!isEditMode) {
      const existingStudent = existingIdMap.get(cleanId.toUpperCase());
      if (existingStudent) {
        setDuplicateStudentConfirm({
          existing: existingStudent,
          incoming: payload,
        });
        return;
      }
    }

    const res = apiService.saveJadwal(payload, isEditMode);
    if (res.success) {
      showToast("Berhasil", res.message, "success");
      setIsStudentModalOpen(false);
      onDataChanged();
    } else {
      showToast("Gagal", res.message, "error");
    }
  };

  const handleConfirmOverwriteStudent = () => {
    if (!duplicateStudentConfirm) return;
    const res = apiService.saveJadwal(duplicateStudentConfirm.incoming, true);
    setDuplicateStudentConfirm(null);
    if (res.success) {
      showToast(
        "Data Diperbarui",
        `Data siswa dengan ID / NIS "${duplicateStudentConfirm.incoming.id}" berhasil ditimpa.`,
        "success",
      );
      setIsStudentModalOpen(false);
      onDataChanged();
    } else {
      showToast("Gagal", res.message, "error");
    }
  };

  const handleDeleteStudent = (id: string, name: string) => {
    setConfirmDialog({
      title: "Hapus Calon Siswa?",
      message: `Data "${name}" (${id}) akan dihapus dari jadwal. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: "Hapus",
      variant: "danger",
      onConfirm: () => {
        const res = apiService.deleteJadwal(id);
        if (res.success) {
          showToast("Dihapus", res.message, "info");
          onDataChanged();
        } else {
          showToast("Gagal", res.message, "error");
        }
      },
    });
  };

  const handleChangeStudentStatus = (
    siswa: SiswaJadwal,
    nextStatus: SiswaJadwal["status"],
  ) => {
    if (nextStatus === siswa.status) return;
    const titles: Record<SiswaJadwal["status"], string> = {
      Aktif: "Aktifkan Kembali?",
      Reschedule: "Tandai Reschedule?",
      Selesai: "Tandai Selesai?",
      "Batal Daftar": "Tandai Batal Daftar?",
    };
    setConfirmDialog({
      title: titles[nextStatus],
      message: `Status jadwal "${siswa.nama_siswa}" (${siswa.id}) akan diubah menjadi ${nextStatus}.`,
      confirmLabel: "Ya, Lanjutkan",
      variant: nextStatus === "Aktif" ? "info" : nextStatus === "Batal Daftar" ? "danger" : "warning",
      onConfirm: () => {
        const res = apiService.saveJadwal(
          { ...siswa, status: nextStatus },
          true,
        );
        if (res.success) {
          showToast(
            nextStatus === "Selesai"
              ? "Ditandai Selesai"
              : nextStatus === "Reschedule"
                ? "Diubah ke Reschedule"
                : nextStatus === "Batal Daftar"
                  ? "Diubah ke Batal Daftar"
                  : "Diaktifkan",
            res.message,
            "success",
          );
          onDataChanged();
        } else {
          showToast("Gagal", res.message, "error");
        }
      },
    });
  };

  const handleTimeInputChange = (
    field: TimeField,
    edge: "start" | "end",
    value: string,
  ) => {
    const nextInputs: StudentTimeInputs = {
      ...studentTimeInputs,
      [field]: { ...studentTimeInputs[field], [edge]: value },
    };
    setStudentTimeInputs(nextInputs);

    const waktuAlqArab = composeTimeRange(nextInputs.waktu_alq_arab);
    const waktuCatungEng = composeTimeRange(nextInputs.waktu_catung_eng);
    const waktuInterview = composeTimeRange(nextInputs.waktu_interview);

    setStudentFormData((prev) => ({
      ...prev,
      waktu_alq_arab: waktuAlqArab,
      waktu_catung_eng: waktuCatungEng,
      waktu_interview: waktuInterview,
      waktu_all: summarizeWaktuAll(
        waktuAlqArab,
        waktuCatungEng,
        waktuInterview,
      ),
    }));
  };

  const handleChangeKehadiran = (
    siswa: SiswaJadwal,
    tipe: "Siswa" | "Walmur",
    value: "" | "Hadir" | "Belum Hadir",
  ) => {
    const payload: SiswaJadwal =
      tipe === "Siswa"
        ? { ...siswa, status_kehadiran_siswa: value }
        : { ...siswa, status_kehadiran_walmur: value };
    const res = apiService.saveJadwal(payload, true);
    if (res.success) {
      showToast(
        "Kehadiran Diperbarui",
        `Status kehadiran ${tipe === "Siswa" ? "siswa" : "wali murid"} ${siswa.nama_siswa} disimpan.`,
        "success",
      );
      onDataChanged();
    } else {
      showToast("Gagal", res.message, "error");
    }
  };

  const openAddStudentModal = () => {
    setStudentFormData({ ...EMPTY_STUDENT_FORM });
    setStudentTimeInputs(createEmptyTimeInputs());
    setIsEditMode(false);
    setIsStudentModalOpen(true);
  };

  const openEditStudentModal = (siswa: SiswaJadwal) => {
    const nextTimeInputs: StudentTimeInputs = {
      waktu_alq_arab: timeRangeToInputs(siswa.waktu_alq_arab),
      waktu_catung_eng: timeRangeToInputs(siswa.waktu_catung_eng),
      waktu_interview: timeRangeToInputs(siswa.waktu_interview),
    };
    const waktuAlqArab = composeTimeRange(nextTimeInputs.waktu_alq_arab);
    const waktuCatungEng = composeTimeRange(nextTimeInputs.waktu_catung_eng);
    const waktuInterview = composeTimeRange(nextTimeInputs.waktu_interview);

    setStudentTimeInputs(nextTimeInputs);
    setStudentFormData({
      ...siswa,
      hari_tanggal: toISODate(siswa.hari_tanggal) || siswa.hari_tanggal,
      waktu_alq_arab: waktuAlqArab,
      waktu_catung_eng: waktuCatungEng,
      waktu_interview: waktuInterview,
      waktu_all: summarizeWaktuAll(
        waktuAlqArab,
        waktuCatungEng,
        waktuInterview,
      ),
    });
    setIsEditMode(true);
    setIsStudentModalOpen(true);
  };

  // Bulk Import Handlers
  const handleDownloadTemplate = () => {
    downloadJadwalCsvTemplate();
    showToast(
      "Template Diunduh",
      "File template_jadwal_spmb.csv berhasil diunduh.",
      "success",
    );
  };

  const openBulkImportModal = () => {
    setBulkImportMode("file");
    setBulkImportFile(null);
    setBulkImportUrl("");
    setIsFetchingBulkUrl(false);
    setBulkParsedData([]);
    setBulkParseErrors([]);
    setShowOnlyBulkDuplicates(false);
    setIsBulkDuplicateConfirmOpen(false);
    setExpandedConflictKeys({});
    setIsBulkImportOpen(true);
  };

  const applyBulkParseResult = (
    res: ParseJadwalResult,
    sourceLabel: "file" | "spreadsheet",
  ) => {
    setBulkParsedData(res.valid);
    setBulkParseErrors(res.errors);
    setShowOnlyBulkDuplicates(false);
    setIsBulkDuplicateConfirmOpen(false);

    if (res.valid.length === 0) {
      showToast(
        sourceLabel === "file" ? "File Tidak Valid" : "Spreadsheet Tidak Valid",
        `Tidak ditemukan baris data yang valid dalam ${sourceLabel}.`,
        "error",
      );
    } else {
      showToast(
        sourceLabel === "file" ? "File Terbaca" : "Spreadsheet Terbaca",
        `${res.valid.length} data calon siswa berhasil diurai.`,
        "info",
      );
    }
  };

  const handleSelectBulkFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const res = await parseJadwalFile(file);
      setBulkImportFile(file);
      applyBulkParseResult(res, "file");
    } catch (err: any) {
      showToast(
        "Gagal Membaca File",
        err.message || "Format file tidak didukung.",
        "error",
      );
      setBulkImportFile(null);
      setBulkParsedData([]);
      setBulkParseErrors([]);
    }
  };

  const handleFetchBulkUrl = async () => {
    if (!bulkImportUrl.trim()) {
      showToast(
        "Link Kosong",
        "Masukkan link Google Spreadsheet atau URL CSV terlebih dahulu.",
        "error",
      );
      return;
    }

    setIsFetchingBulkUrl(true);
    try {
      const res = await parseJadwalFromUrl(bulkImportUrl);
      setBulkImportFile(null);
      applyBulkParseResult(res, "spreadsheet");
    } catch (err: any) {
      showToast(
        "Gagal Memuat Spreadsheet",
        err.message || "Pastikan link valid dan dapat diakses publik.",
        "error",
      );
      setBulkParsedData([]);
      setBulkParseErrors([]);
    } finally {
      setIsFetchingBulkUrl(false);
    }
  };

  const executeBulkImport = async (
    rowsToImport: SiswaJadwal[],
    mode: "overwrite" | "skip" = "overwrite",
  ) => {
    if (rowsToImport.length === 0) return;
    setIsImporting(true);
    try {
      const res = await apiService.bulkUpsertJadwal(rowsToImport);
      if (res.success) {
        const toastMsg =
          mode === "skip"
            ? `Berhasil mengimpor ${res.added} data siswa baru (${bulkDuplicateRows.length} data duplikat dilewati).`
            : res.message;
        showToast("Import Berhasil", toastMsg, "success");
        setIsBulkDuplicateConfirmOpen(false);
        setIsBulkImportOpen(false);
        setBulkImportFile(null);
        setBulkImportUrl("");
        setBulkParsedData([]);
        setBulkParseErrors([]);
        setShowOnlyBulkDuplicates(false);
        onDataChanged();
      } else {
        showToast("Import Gagal", res.message, "error");
      }
    } catch (err: any) {
      showToast(
        "Error Import",
        err.message || "Terjadi kesalahan saat menyimpan ke database.",
        "error",
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmBulkImport = async () => {
    if (bulkParsedData.length === 0) return;
    if (bulkDuplicateRows.length > 0) {
      setExpandedConflictKeys({});
      setIsBulkDuplicateConfirmOpen(true);
      return;
    }
    await executeBulkImport(bulkParsedData, "overwrite");
  };

  // Sync Penguji dari Spreadsheet web_penguji
  const handleSyncPengujiFromSheet = async () => {
    setIsSyncingPenguji(true);
    try {
      const res = await apiService.syncPengujiFromSpreadsheet();
      if (res.success) {
        showToast("Penguji Tersinkron", res.message, "success");
        onDataChanged();
      } else {
        showToast("Sinkronisasi Gagal", res.message, "error");
      }
    } catch (err: any) {
      showToast("Error", err.message || "Gagal sinkron data penguji.", "error");
    } finally {
      setIsSyncingPenguji(false);
    }
  };

  // Handle View Grade from Admin
  const openViewGrade = (nilai: NilaiRecord) => {
    setViewingGradeRecord(nilai);
  };

  const getStudentKelas = (idSiswa: string): string => {
    const siswa = jadwalList.find(
      (s) => s.id.toUpperCase() === idSiswa.toUpperCase(),
    );
    return siswa ? formatKelas(siswa.kelas) : "-";
  };

  const handleCopyExamResult = async (nilai: NilaiRecord) => {
    const kelas = getStudentKelas(nilai.id_siswa);
    const rows = buildGradeDetailRows(nilai.detail_skor_json);
    const catatanUmum =
      nilai.catatan_umum || nilai.detail_skor_json?.catatan || "-";

    const lines: string[] = [
      "📋 *HASIL UJIAN SPMB AL-WILDAN 29*",
      "----------------------------------------",
      `👤 Nama Siswa : ${nilai.nama_siswa} (${nilai.id_siswa})`,
      `🏫 Kelas      : ${kelas}`,
      `📝 Kategori   : ${nilai.kategori_ujian}`,
      `⭐ Skor Akhir : ${nilai.skor_akhir_rata2.toFixed(2)}`,
      `👨‍🏫 Penguji    : ${nilai.nama_penguji}`,
      `📅 Waktu Input: ${formatWaktuInput(nilai.timestamp)}`,
    ];

    if (rows.length > 0) {
      lines.push("", "*Rincian Skor & Catatan:*");
      rows.forEach((row) => {
        lines.push(`- ${row.label}: ${row.score}`);
        if (row.note) lines.push(`  └ Catatan: ${row.note}`);
      });
    }

    if (needsAsesmenPsikologi(nilai)) {
      lines.push(
        "",
        "⚠️ *PERHATIAN:* Diperlukan asesmen psikologi lanjutan untuk mendapatkan SK penerimaan.",
      );
    }

    lines.push("", "*Catatan Umum:*", String(catatanUmum));

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      showToast(
        "Tersalin",
        "Hasil ujian berhasil disalin ke clipboard.",
        "success",
      );
    } catch {
      showToast("Gagal Menyalin", "Browser menolak akses clipboard.", "error");
    }
  };

  // Handle Edit Grade from Admin
  const openEditGrade = (nilai: NilaiRecord) => {
    const siswa = jadwalList.find(
      (s) => s.id.toUpperCase() === nilai.id_siswa.toUpperCase(),
    );
    if (siswa) {
      setEditingGradeStudent(siswa);
      setEditingGradeKategori(nilai.kategori_ujian);
      setIsGradeModalOpen(true);
    } else {
      showToast("Error", "Data siswa tidak ditemukan di jadwal.", "error");
    }
  };

  const handleDeleteGrade = (id: string) => {
    setConfirmDialog({
      title: "Hapus Entri Nilai?",
      message:
        "Entri penilaian ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.",
      confirmLabel: "Hapus",
      variant: "danger",
      onConfirm: () => {
        apiService.deleteNilai(id);
        showToast("Berhasil", "Entri nilai dihapus.", "info");
        onDataChanged();
      },
    });
  };

  const handleDeletePresensi = (id: string) => {
    setConfirmDialog({
      title: "Hapus Entri Presensi?",
      message:
        "Entri presensi ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.",
      confirmLabel: "Hapus",
      variant: "danger",
      onConfirm: () => {
        apiService.deletePresensi(id);
        showToast("Berhasil", "Entri presensi dihapus.", "info");
        onDataChanged();
      },
    });
  };

  // Sanitasi nilai sel sebelum diekspor ke Excel untuk mencegah Formula/CSV Injection
  const sanitizeExcelCell = (val: unknown): unknown => {
    if (typeof val !== "string") return val;
    return /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  };

  const sanitizeExcelRow = <T extends Record<string, any>>(row: T): T => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = sanitizeExcelCell(v);
    }
    return out as T;
  };

  // Export to Excel Workbook
  const handleExportWorkbook = () => {
    try {
      const wb = XLSX.utils.book_new();

      // Sheet 1: Jadwal Siswa
      const wsJadwal = XLSX.utils.json_to_sheet(jadwalList.map(sanitizeExcelRow));
      XLSX.utils.book_append_sheet(wb, wsJadwal, "web_jadwal");

      // Sheet 2: Presensi
      const wsPresensi = XLSX.utils.json_to_sheet(presensiList.map(sanitizeExcelRow));
      XLSX.utils.book_append_sheet(wb, wsPresensi, "web_presensi");

      // Sheet 3: Rekap Nilai
      const flatNilai = nilaiList.map((n) => sanitizeExcelRow({
        timestamp: n.timestamp,
        id_siswa: n.id_siswa,
        nama_siswa: n.nama_siswa,
        kategori_ujian: n.kategori_ujian,
        nama_penguji: n.nama_penguji,
        email_penguji: n.email_penguji,
        skor_akhir_rata2: n.skor_akhir_rata2,
        perlu_asesmen_psikologi: needsAsesmenPsikologi(n) ? "Ya" : "Tidak",
        catatan_umum: n.catatan_umum,
        detail_skor: JSON.stringify(n.detail_skor_json),
      }));
      const wsNilai = XLSX.utils.json_to_sheet(flatNilai);
      XLSX.utils.book_append_sheet(wb, wsNilai, "web_nilai");

      // Sheet 4: Siswa Tidak Hadir (jadwal Aktif tapi belum ada presensi Siswa)
      const tidakHadir = jadwalList
        .filter((s) => s.status === "Aktif")
        .filter((s) => !hasPresensi(presensiList, s.id, "Siswa"))
        .map((s) => sanitizeExcelRow({ id: s.id, nama: s.nama_siswa, kelas: s.kelas }))
        .sort((a, b) => a.nama.localeCompare(b.nama));
      const wsTidakHadir = XLSX.utils.json_to_sheet(tidakHadir, {
        header: ["id", "nama", "kelas"],
      });
      XLSX.utils.book_append_sheet(wb, wsTidakHadir, "web_tidak_hadir");

      // Download
      XLSX.writeFile(wb, `REKAP_SPMB_ALWILDAN29_${Date.now()}.xlsx`);
      showToast(
        "Ekspor Berhasil",
        `File Excel (.xlsx) lengkap berhasil diunduh (${tidakHadir.length} siswa tidak hadir).`,
        "success",
      );
    } catch (err: any) {
      showToast(
        "Ekspor Gagal",
        err.message || "Gagal membuat file excel.",
        "error",
      );
    }
  };

  const handleExportRekapPenguji = () => {
    if (rekapPenguji.rows.length === 0) {
      showToast(
        "Belum Ada Data",
        "Tidak ada data nilai atau presensi pada rentang tanggal yang dipilih.",
        "info",
      );
      return;
    }

    try {
      const dates = rekapPenguji.dates;
      const headerDate = [
        "Peran",
        "Nama",
        ...dates.flatMap((date) => [formatTanggalSingkat(date), ""]),
        "Total",
      ];
      const headerSub = [
        "",
        "",
        ...dates.flatMap(() => ["Keterangan", "Jumlah"]),
        "",
      ];
      const body = rekapPenguji.rows.map((row) => [
        row.peran,
        row.nama,
        ...dates.flatMap((date) => [
          (row.keteranganByDate[date] || [])
            .map((keterangan) => displayKategori(keterangan as KategoriUjian))
            .join(", ") || "-",
          row.counts[date] || 0,
        ]),
        row.total,
      ]);
      const footer = [
        "",
        "Total",
        ...dates.flatMap((date) => ["", rekapPenguji.totalByDate[date] || 0]),
        rekapPenguji.grandTotal,
      ];

      const ws = XLSX.utils.aoa_to_sheet([
        headerDate.map(sanitizeExcelCell),
        headerSub.map(sanitizeExcelCell),
        ...body.map((row) => row.map(sanitizeExcelCell)),
        footer.map(sanitizeExcelCell),
      ]);
      ws["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
        ...dates.map((_, index) => ({
          s: { r: 0, c: 2 + index * 2 },
          e: { r: 0, c: 3 + index * 2 },
        })),
        {
          s: { r: 0, c: 2 + dates.length * 2 },
          e: { r: 1, c: 2 + dates.length * 2 },
        },
      ];
      ws["!cols"] = [
        { wch: 12 },
        { wch: 34 },
        ...dates.flatMap(() => [{ wch: 30 }, { wch: 10 }]),
        { wch: 12 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "rekap_penguji");
      XLSX.writeFile(
        wb,
        `REKAP_PENGUJI_TIMEKEEPER_ALWILDAN29_${Date.now()}.xlsx`,
      );
      showToast(
        "Ekspor Berhasil",
        `Rekap ${rekapPenguji.rows.length} penguji/timekeeper berhasil diunduh.`,
        "success",
      );
    } catch (err: any) {
      showToast(
        "Ekspor Gagal",
        err.message || "Gagal membuat file excel.",
        "error",
      );
    }
  };

  // 1-Click Migration from Spreadsheet to Firebase Firestore
  const [isMigratingFirebase, setIsMigratingFirebase] = useState(false);
  const handleMigrateToFirebase = async () => {
    if (!isFirebaseConfigured) {
      showToast(
        "Firebase Belum Dikonfigurasi",
        "Silakan masukkan kredensial Firebase di file .env terlebih dahulu.",
        "error",
      );
      return;
    }
    setIsMigratingFirebase(true);
    try {
      const res = await apiService.migrateSpreadsheetToFirestore();
      if (res.success) {
        showToast("Migrasi Berhasil", res.message, "success");
        onDataChanged();
      } else {
        showToast("Migrasi Gagal", res.message, "error");
      }
    } catch (err: any) {
      showToast(
        "Error Migrasi",
        err.message || "Terjadi kesalahan saat migrasi ke Firebase.",
        "error",
      );
    } finally {
      setIsMigratingFirebase(false);
    }
  };

  // Unduh Cadangan JSON Lengkap dari Data Firestore
  const handleDownloadDatabaseBackup = () => {
    try {
      const backupPayload = {
        title: "Backup Database SPMB AL-WILDAN 29 DEPOK",
        createdAt: new Date().toISOString(),
        stats: {
          totalSiswa: jadwalList.length,
          totalPenguji: pengujiList.length,
          totalPresensi: presensiList.length,
          totalNilai: nilaiList.length,
          totalSesiUjian: sesiUjianList.length,
        },
        collections: {
          spmb_jadwal: jadwalList,
          spmb_penguji: pengujiList,
          spmb_presensi: presensiList,
          spmb_nilai: nilaiList,
          spmb_sesi_ujian: sesiUjianList,
        },
      };

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10);
      const timeStr = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
      a.href = url;
      a.download = `backup-spmb-aw29-${dateStr}-${timeStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast(
        "Cadangan Database Berhasil",
        "File backup JSON telah diunduh.",
        "success",
      );
    } catch (err: any) {
      showToast(
        "Gagal Mengunduh Cadangan",
        err.message || "Terjadi kesalahan.",
        "error",
      );
    }
  };

  // ====== MONITORING & BROADCAST WA (cek silang presensi <-> nilai) ======
  const [broadcastSearch, setBroadcastSearch] = useState("");
  const [broadcastJenjang, setBroadcastJenjang] = useState<
    "Semua" | "SD" | "SMP" | "SMA"
  >("Semua");
  const [broadcastKelas, setBroadcastKelas] = useState<string>("Semua");

  const broadcastBaseA = useMemo(
    () => buildPresentIncompleteRows(jadwalList, presensiList, nilaiList),
    [jadwalList, presensiList, nilaiList],
  );
  const broadcastBaseB = useMemo(
    () => buildGradedButAbsentRows(jadwalList, presensiList, nilaiList),
    [jadwalList, presensiList, nilaiList],
  );

  const broadcastKelasOptions = useMemo(() => {
    const set = new Set<string>();
    jadwalList.forEach((s) => {
      if (s.kelas) set.add(s.kelas);
    });
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  }, [jadwalList]);

  const broadcastRowsA = useMemo(() => {
    const q = broadcastSearch.trim().toLowerCase();
    return broadcastBaseA.filter((r) => {
      const s = r.siswa;
      const okQ =
        !q ||
        s.nama_siswa.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q);
      const okJ =
        broadcastJenjang === "Semua" ||
        getJenjangFromKelas(s.kelas) === broadcastJenjang;
      const okK = broadcastKelas === "Semua" || s.kelas === broadcastKelas;
      return okQ && okJ && okK;
    });
  }, [broadcastBaseA, broadcastSearch, broadcastJenjang, broadcastKelas]);

  const broadcastRowsB = useMemo(() => {
    const q = broadcastSearch.trim().toLowerCase();
    return broadcastBaseB.filter((r) => {
      const s = r.siswa;
      const okQ =
        !q ||
        s.nama_siswa.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q);
      const okJ =
        broadcastJenjang === "Semua" ||
        getJenjangFromKelas(s.kelas) === broadcastJenjang;
      const okK = broadcastKelas === "Semua" || s.kelas === broadcastKelas;
      return okQ && okJ && okK;
    });
  }, [broadcastBaseB, broadcastSearch, broadcastJenjang, broadcastKelas]);

  const broadcastPengujiGroups = useMemo(
    () => groupBroadcastByPenguji(broadcastRowsA),
    [broadcastRowsA],
  );
  const broadcastTimekeeperGroups = useMemo(
    () => groupBroadcastByTimekeeper(broadcastRowsB),
    [broadcastRowsB],
  );

  const handleCopyText = (text: string, label: string) => {
    if (!text.trim()) return;
    navigator.clipboard
      .writeText(text)
      .then(() =>
        showToast(
          "Disalin!",
          `${label} berhasil disalin. Tempel (paste) ke WhatsApp.`,
          "success",
        ),
      )
      .catch(() =>
        showToast(
          "Gagal Menyalin",
          "Clipboard tidak tersedia di browser ini. Salin manual dari kolom preview.",
          "error",
        ),
      );
  };

  const handleCopyStudentName = async (siswa: SiswaJadwal) => {
    const nama = siswa.nama_siswa.trim();
    if (!nama) return;
    try {
      await navigator.clipboard.writeText(nama);
      setCopiedStudentId(siswa.id);
      showToast(
        "Nama Disalin!",
        `"${nama}" berhasil disalin ke clipboard.`,
        "success",
      );
      window.setTimeout(() => {
        setCopiedStudentId((prev) => (prev === siswa.id ? null : prev));
      }, 1500);
    } catch {
      showToast(
        "Gagal Menyalin",
        "Browser menolak akses clipboard.",
        "error",
      );
    }
  };

  const handleCopyAllPenguji = () => {
    const all = broadcastPengujiGroups
      .map((g) => buildPesanPenguji(g.penguji, g.items))
      .join("\n\n———————————\n\n");
    handleCopyText(
      all,
      `Semua pesan penguji (${broadcastPengujiGroups.length} orang)`,
    );
  };

  const handleCopyAllTimekeeper = () => {
    const all = broadcastTimekeeperGroups
      .map((g) => buildPesanTimekeeper(g.timekeeper, g.items))
      .join("\n\n———————————\n\n");
    handleCopyText(
      all,
      `Semua pesan timekeeper (${broadcastTimekeeperGroups.length} orang)`,
    );
  };

  // ====== CETAK RUANGAN ======
  const buildRoomGroups = (
    getRoom: (s: SiswaJadwal) => string,
    getTime: (s: SiswaJadwal) => string,
  ): { room: string; date: string; siswa: SiswaJadwal[] }[] => {
    const map = new Map<string, SiswaJadwal[]>();
    activeJadwalList.forEach((s) => {
      if (cetakDateFilter) {
        const iso = toISODate(s.hari_tanggal);
        if (iso !== cetakDateFilter) return;
      }
      const key = getRoom(s) || "Tanpa Ruangan";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    });

    let groups = Array.from(map.entries())
      .map(([room, siswa]) => ({
        room,
        date: siswa[0]?.hari_tanggal || "",
        siswa: [...siswa].sort((a, b) => {
          const ta = parseStartTimeMinutes(getTime(a));
          const tb = parseStartTimeMinutes(getTime(b));
          if (ta !== tb) return ta - tb;
          return a.nama_siswa.localeCompare(b.nama_siswa);
        }),
      }))
      .sort((a, b) =>
        a.room.localeCompare(b.room, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );

    if (cetakSearch.trim()) {
      const q = cetakSearch.trim().toLowerCase();
      groups = groups.filter((g) => {
        const matchRoom = g.room.toLowerCase().includes(q);
        const matchOfficer = g.siswa.some(
          (s) =>
            (s.penguji_alq_arab || "").toLowerCase().includes(q) ||
            (s.penguji_catung_eng || "").toLowerCase().includes(q) ||
            (s.timekeeper_siswa || "").toLowerCase().includes(q) ||
            (s.interview_walmur || "").toLowerCase().includes(q) ||
            (s.timekeeper_walmur || "").toLowerCase().includes(q) ||
            s.nama_siswa.toLowerCase().includes(q) ||
            s.id.toLowerCase().includes(q),
        );
        return matchRoom || matchOfficer;
      });
    }

    return groups;
  };

  const siswaRoomGroups = useMemo(
    () =>
      buildRoomGroups(
        (s) => s.ruangan_siswa,
        (s) => s.waktu_all,
      ),
    [activeJadwalList, cetakDateFilter, cetakSearch],
  );
  const walmurRoomGroups = useMemo(
    () =>
      buildRoomGroups(
        (s) => s.ruangan_walmur,
        (s) => s.waktu_interview,
      ),
    [activeJadwalList, cetakDateFilter, cetakSearch],
  );

  const triggerPrint = (group: "siswa" | "walmur", room: string | null) => {
    setPrintTarget({ group, room });
    setTimeout(() => {
      window.print();
    }, 150);
  };

  useEffect(() => {
    const clearTarget = () => setPrintTarget(null);
    window.addEventListener("afterprint", clearTarget);
    return () => window.removeEventListener("afterprint", clearTarget);
  }, []);

  const printRoomRows = (siswa: SiswaJadwal[], group: "siswa" | "walmur") =>
    siswa.map((s, idx) => (
      <tr key={s.id} className="even:bg-slate-50">
        <td className="p-2 font-mono">{idx + 1}</td>
        <td className="p-2 font-mono">{s.id}</td>
        <td className="p-2 font-bold">{s.nama_siswa}</td>
        <td className="p-2">
          {getJenjangFromKelas(s.kelas)} • {formatKelas(s.kelas)}
        </td>
        <td className="p-2">{s.gender === "L" ? "Laki-laki" : "Perempuan"}</td>
        <td className="p-2 font-mono">
          {group === "siswa" ? s.waktu_all : s.waktu_interview}
        </td>
      </tr>
    ));

  const renderPrintBlocks = (group: "siswa" | "walmur") => {
    const groups = group === "siswa" ? siswaRoomGroups : walmurRoomGroups;
    const roomFilter =
      printTarget && printTarget.group === group ? printTarget.room : null;
    const title =
      group === "siswa" ? "Ruang Ujian Siswa" : "Ruang Wawancara Orang Tua";
    return groups
      .filter((g) => !roomFilter || g.room === roomFilter)
      .map((g) => {
        const first = g.siswa[0];
        return (
          <div key={group + g.room} className="print-block">
            <div className="text-center mb-2">
              <img
                src={SCHOOL_LOGO_URL}
                alt="AL-WILDAN 29"
                className="w-14 h-14 mx-auto object-contain mb-1"
              />
              <div>
                <div className="text-sm font-black">
                  TES SPMB AL-WILDAN ISLAMIC SCHOOL 29 DEPOK
                </div>
                <div className="text-xs font-bold mt-0.5">
                  Daftar {title} per Ruangan
                </div>
                <div className="text-xs font-bold mt-0.5">
                  {g.room} —{" "}
                  {formatTanggalUjian(g.date) || "Tanggal tidak tercantum"}
                </div>
              </div>
            </div>
            <table className="print-table mt-2">
              <thead
                className={
                  group === "siswa" ? "print-thead-siswa" : "print-thead-walmur"
                }
              >
                <tr>
                  <th>No</th>
                  <th>ID Siswa</th>
                  <th>Nama Siswa</th>
                  <th>Unit & Kelas</th>
                  <th>Gender</th>
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>{printRoomRows(g.siswa, group)}</tbody>
            </table>
            <div className="mt-3 text-[11px] space-y-1">
              {group === "siswa" ? (
                <>
                  <div>
                    Penguji Al-Qur'an/Arab:{" "}
                    <strong>{first?.penguji_alq_arab || "-"}</strong>
                  </div>
                  <div>
                    Penguji Calistung/English:{" "}
                    <strong>{first?.penguji_catung_eng || "-"}</strong>
                  </div>
                  <div>
                    Timekeeper Siswa:{" "}
                    <strong>{first?.timekeeper_siswa || "-"}</strong>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    Pewawancara Orang Tua:{" "}
                    <strong>{first?.interview_walmur || "-"}</strong>
                  </div>
                  <div>
                    Timekeeper Orang Tua:{" "}
                    <strong>{first?.timekeeper_walmur || "-"}</strong>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Admin Title Banner */}
      <div className="bg-[#1E3A8A] text-white rounded-2xl p-6 shadow-lg relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#D97706] text-white text-[10px] font-bold uppercase rounded-md">
            Super Administrator Portal
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Controlling Center SPMB AL-WILDAN 29
          </h1>
          <p className="text-xs text-blue-100">
            Akses Penuh: <strong className="text-amber-300">Admin</strong> •
            Manajemen CRUD & Live Monitoring
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleSyncPengujiFromSheet}
            disabled={isSyncingPenguji}
            className="px-3.5 py-2 bg-[#D97706] hover:bg-amber-600 active:scale-[0.98] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-75"
            title="Sinkronkan daftar petugas penguji dari Google Spreadsheet (sheet web_penguji)"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncingPenguji ? "animate-spin" : ""}`}
            />
            <span>
              {isSyncingPenguji ? "Menyinkronkan..." : "Sinkronkan Penguji"}
            </span>
          </button>

          <a
            href="https://docs.google.com/spreadsheets/d/1HWv5c9qK1VckVO533mFHrhGGNFFLtl8a0KKiIyTfxrk/edit#gid=819476442"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 bg-blue-900/80 hover:bg-blue-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-blue-700/60 transition-colors"
            title="Buka Sheet web_penguji di Google Spreadsheet"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Buka Sheet web_penguji</span>
            <ExternalLink className="w-3.5 h-3.5 text-blue-300" />
          </a>
        </div>
      </div>

      {/* Admin Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          onClick={() => setActiveSubTab("kpi")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "kpi"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <BarChart3 className="w-4 h-4 text-amber-300" />
          <span>Live Monitoring (KPI)</span>
        </button>

        <button
          onClick={() => setActiveSubTab("jadwal")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "jadwal"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Users className="w-4 h-4 text-[#D97706]" />
          <span>Kelola Jadwal ({jadwalList.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab("nilai")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "nilai"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4 text-blue-300" />
          <span>Rekapitulasi Nilai ({nilaiList.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab("rekap-penguji")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "rekap-penguji"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <BarChart3 className="w-4 h-4 text-emerald-300" />
          <span>Rekap Penguji & Timekeeper ({rekapPenguji.rows.length})</span>
        </button>

        <button
          onClick={() => setActiveSubTab("broadcast")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "broadcast"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Send className="w-4 h-4 text-emerald-300" />
          <span>Monitoring & Broadcast WA</span>
        </button>

        <button
          onClick={() => setActiveSubTab("export")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "export"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Download className="w-4 h-4 text-[#D97706]" />
          <span>Ekspor Excel / CSV</span>
        </button>

        <button
          onClick={() => setActiveSubTab("cetak")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "cetak"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Printer className="w-4 h-4 text-[#D97706]" />
          <span>Cetak Ruangan</span>
        </button>

        <button
          onClick={() => setActiveSubTab("gas")}
          className={`px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
            activeSubTab === "gas"
              ? "bg-[#1E3A8A] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Database className="w-4 h-4 text-[#D97706]" />
          <span>Database & Sync</span>
        </button>
      </div>

      {/* TAB 1: KPI & MONITORING */}
      {activeSubTab === "kpi" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Total Siswa */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">
                  Total Calon Siswa
                </span>
                <Users className="w-5 h-5 text-[#1E3A8A]" />
              </div>
              <div className="text-3xl font-extrabold text-[#1E3A8A] font-mono">
                {kpiData.totalSiswa}
              </div>
              <p className="text-[11px] text-slate-500">
                Terdaftar di sheet jadwal SPMB
              </p>
            </div>

            {/* Presensi Siswa */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">
                  Kehadiran Siswa
                </span>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-emerald-700 font-mono">
                  {kpiData.hadirSiswaPercent}%
                </span>
                <span className="text-xs text-slate-500 font-mono">
                  ({kpiData.hadirSiswaCount}/{kpiData.totalSiswa} Hadir)
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-emerald-600 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${kpiData.hadirSiswaPercent}%` }}
                ></div>
              </div>
            </div>

            {/* Presensi Walmur */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-bold uppercase tracking-wider">
                  Kehadiran Wali Murid
                </span>
                <Users className="w-5 h-5 text-[#D97706]" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-[#D97706] font-mono">
                  {kpiData.hadirWalmurPercent}%
                </span>
                <span className="text-xs text-slate-500 font-mono">
                  ({kpiData.hadirWalmurCount}/{kpiData.totalSiswa} Hadir)
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-[#D97706] h-2 rounded-full transition-all duration-500"
                  style={{ width: `${kpiData.hadirWalmurPercent}%` }}
                ></div>
              </div>
            </div>
          </div>

          {/* Pos Pengujian Progress */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Statistik Penyelesaian Penilaian per Pos Ujian
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Pos Qur'an & Arab */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-800">
                    Pos Al-Qur'an & B. Arab
                  </span>
                  <span className="font-mono font-bold text-[#1E3A8A]">
                    {kpiData.quranDoneCount} / {kpiData.totalSiswa}
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-[#1E3A8A] h-2.5 rounded-full"
                    style={{ width: `${kpiData.quranDonePercent}%` }}
                  ></div>
                </div>
                <div className="text-[11px] text-slate-500 text-right font-medium">
                  {kpiData.quranDonePercent}% Selesai
                </div>
              </div>

              {/* Pos Calistung / English */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-800">
                    Pos Calistung / English
                  </span>
                  <span className="font-mono font-bold text-[#D97706]">
                    {kpiData.catungEngDoneCount} / {kpiData.totalSiswa}
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-[#D97706] h-2.5 rounded-full"
                    style={{ width: `${kpiData.catungEngDonePercent}%` }}
                  ></div>
                </div>
                <div className="text-[11px] text-slate-500 text-right font-medium">
                  {kpiData.catungEngDonePercent}% Selesai
                </div>
              </div>

              {/* Wawancara Orang Tua */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-800">
                    Wawancara Orang Tua
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    {kpiData.interviewDoneCount} / {kpiData.totalSiswa}
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-emerald-600 h-2.5 rounded-full"
                    style={{ width: `${kpiData.interviewDonePercent}%` }}
                  ></div>
                </div>
                <div className="text-[11px] text-slate-500 text-right font-medium">
                  {kpiData.interviewDonePercent}% Selesai
                </div>
              </div>
            </div>
          </div>

          {/* Warning Asesmen Psikologi Lanjutan (SK Penerimaan) */}
          <div
            className={`rounded-2xl p-6 border shadow-sm space-y-4 ${
              asesmenPsikologiRecords.length > 0
                ? "bg-rose-50/70 border-rose-300"
                : "bg-white border-slate-200"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    asesmenPsikologiRecords.length > 0
                      ? "bg-rose-100 text-rose-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    className={`text-sm font-bold uppercase tracking-wider ${
                      asesmenPsikologiRecords.length > 0
                        ? "text-rose-900"
                        : "text-slate-900"
                    }`}
                  >
                    Perhatian Asesmen Psikologi Lanjutan (SK Penerimaan)
                  </h3>
                  <p className="text-xs text-slate-600">
                    {asesmenPsikologiRecords.length > 0
                      ? `${asesmenPsikologiRecords.length} calon siswa ditandai perlu asesmen psikologi lanjutan sebelum SK penerimaan diterbitkan.`
                      : "Belum ada calon siswa yang ditandai perlu asesmen psikologi lanjutan."}
                  </p>
                </div>
              </div>

              {asesmenPsikologiRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setNilaiAsesmenPsikologiOnly(true);
                    setActiveSubTab("nilai");
                  }}
                  className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
                >
                  Lihat Semua di Rekapitulasi Nilai ({asesmenPsikologiRecords.length})
                </button>
              )}
            </div>

            {asesmenPsikologiRecords.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {asesmenPsikologiRecords.map((n) => (
                  <div
                    key={n.id || `${n.id_siswa}-${n.kategori_ujian}`}
                    className="bg-white border border-rose-200 rounded-xl p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-[#1E3A8A] bg-blue-50 px-1.5 py-0.5 rounded">
                          {n.id_siswa}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-500">
                          {getStudentKelas(n.id_siswa)}
                        </span>
                      </div>
                      <p className="font-bold text-xs text-slate-900 truncate mt-1">
                        {n.nama_siswa}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        Pewawancara: {n.nama_penguji}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openViewGrade(n)}
                      className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                      title="Lihat detail penilaian wawancara"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detail</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: JADWAL CRUD */}
      {activeSubTab === "jadwal" && (
        <div className="space-y-4">
          {/* Mode Ujian per Tanggal */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#1E3A8A]" />
                <div>
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Mode Ujian per Tanggal
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Satu tanggal/sesi berlaku untuk semua peserta di tanggal
                    tersebut.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={sessionDateSearch}
                    onChange={(e) => setSessionDateSearch(e.target.value)}
                    placeholder="Cari tanggal..."
                    className="pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={openSessionDateModal}
                  className="px-3 py-2 bg-[#1E3A8A] hover:bg-blue-900 text-white text-[11px] font-bold rounded-xl shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Tanggal
                </button>
              </div>
            </div>
            <div className="p-4">
              {sessionDateRows.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Belum ada tanggal ujian pada jadwal.
                </p>
              ) : filteredSessionDateRows.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Tidak ada tanggal yang cocok dengan pencarian "
                  {sessionDateSearch}".
                </p>
              ) : (
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#1E3A8A] text-white uppercase text-[10px] tracking-wider sticky top-0 z-20">
                      <tr>
                        <th className="p-3">Tanggal Ujian</th>
                        <th className="p-3">Mode Ujian</th>
                        <th className="p-3 text-center">Jumlah Siswa</th>
                        <th className="p-3">Status / Peringatan</th>
                        <th className="p-3 text-right">Aksi & Broadcast</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {filteredSessionDateRows.map((row) => {
                        const broadcast = waliBroadcastByDate.get(row.date);
                        const pengujiBroadcast = pengujiBroadcastByDate.get(
                          row.date,
                        );
                        const hasNoStudents = row.count === 0;
                        const hasNoActiveStudents = row.activeCount === 0;
                        const missingOnlineLink =
                          row.mode === "Online" && !broadcast?.onlineUrl;
                        const hasNoPenguji =
                          !pengujiBroadcast || pengujiBroadcast.count === 0;
                        const missingPengujiRoles =
                          pengujiBroadcast?.missingRoles || [];
                        const broadcastLabel = `Broadcast wali murid ${formatTanggalUjian(row.date)}`;
                        const pengujiBroadcastLabel = `Broadcast penguji ${formatTanggalUjian(row.date)}`;

                        return (
                          <tr key={row.date} className="hover:bg-slate-50">
                            <td className="p-3 font-bold text-slate-900 whitespace-nowrap">
                              {formatTanggalUjian(row.date)}
                              {row.waktuRange && (
                                <span className="block text-[10px] font-medium text-slate-500 font-mono">
                                  {row.waktuRange}
                                </span>
                              )}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <select
                                  value={row.mode}
                                  onChange={(e) =>
                                    handleSetSessionMode(
                                      row.date,
                                      e.target.value as ModeUjian,
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border cursor-pointer focus:outline-none ${
                                    row.mode === "Online"
                                      ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                                      : "bg-slate-200 text-slate-700 border-slate-300"
                                  }`}
                                  title="Ubah mode ujian sesi ini"
                                >
                                  <option value="Offline">Offline</option>
                                  <option value="Online">Online</option>
                                </select>
                                {row.mode === "Online" ? (
                                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-center font-mono font-bold text-slate-700">
                              <span className="block">
                                {row.activeCount} siswa aktif
                              </span>
                              {row.batalCount > 0 && (
                                <span className="block text-[10px] font-bold text-rose-500">
                                  {row.batalCount} batal
                                </span>
                              )}
                              {row.count > row.activeCount && (
                                <span className="block text-[10px] font-normal text-slate-400">
                                  dari {row.count} total
                                </span>
                              )}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-col gap-0.5 text-[10px]">
                                {hasNoStudents ? (
                                  <span className="font-semibold text-slate-500">
                                    Belum ada siswa
                                  </span>
                                ) : hasNoActiveStudents ? (
                                  <span className="font-semibold text-rose-600">
                                    ⚠ Tidak ada siswa aktif ({row.selesaiCount}{" "}
                                    selesai, {row.rescheduleCount} reschedule)
                                  </span>
                                ) : (
                                  <>
                                    {missingOnlineLink && (
                                      <span className="font-semibold text-amber-700">
                                        ⚠ Link Zoom belum tersedia
                                      </span>
                                    )}
                                    {missingPengujiRoles.length === 3 ? (
                                      <span className="font-semibold text-slate-500">
                                        ⚠ Belum ada penguji
                                      </span>
                                    ) : (
                                      missingPengujiRoles.map((role) => (
                                        <span
                                          key={role}
                                          className="font-semibold text-slate-500"
                                        >
                                          ⚠ Penguji {role} belum diisi
                                        </span>
                                      ))
                                    )}
                                    {!missingOnlineLink &&
                                      missingPengujiRoles.length === 0 && (
                                        <span className="text-emerald-600 font-semibold">
                                          Siap broadcast
                                        </span>
                                      )}
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      broadcast?.message || "",
                                      broadcastLabel,
                                    )
                                  }
                                  disabled={
                                    hasNoActiveStudents ||
                                    !broadcast?.message ||
                                    missingOnlineLink
                                  }
                                  className="px-2 py-1 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer"
                                  title={
                                    hasNoActiveStudents
                                      ? "Tidak ada siswa aktif pada tanggal ini"
                                      : missingOnlineLink
                                        ? "Link Zoom belum tersedia"
                                        : "Salin pesan WA Wali Murid"
                                  }
                                >
                                  <Copy className="w-3 h-3" /> Salin Walmur
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      pengujiBroadcast?.message || "",
                                      pengujiBroadcastLabel,
                                    )
                                  }
                                  disabled={
                                    hasNoActiveStudents ||
                                    !pengujiBroadcast?.message ||
                                    missingOnlineLink ||
                                    hasNoPenguji
                                  }
                                  className="px-2 py-1 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer"
                                  title={
                                    hasNoActiveStudents
                                      ? "Tidak ada siswa aktif pada tanggal ini"
                                      : hasNoPenguji
                                        ? "Belum ada penguji pada tanggal ini"
                                        : missingOnlineLink
                                          ? "Link Zoom belum tersedia"
                                          : "Salin pesan WA Penguji"
                                  }
                                >
                                  <Copy className="w-3 h-3" /> Salin Penguji
                                </button>
                                {row.count === 0 && row.id_sesi && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSessionDate(row)}
                                    className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors ml-1"
                                    title="Hapus tanggal"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Ringkasan Belum Presensi */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Belum Presensi Siswa
                </span>
                <Users className="w-4 h-4 text-rose-500" />
              </div>
              <span className="text-2xl font-extrabold text-rose-700 font-mono">
                {
                  activeJadwalByDate.filter(
                    (s) =>
                      resolveKehadiran(s, presensiList, "Siswa") !== "Hadir",
                  ).length
                }
              </span>
              <p className="text-[10px] text-slate-400">
                dari {activeJadwalByDate.length} siswa aktif
                {dateFilter ? " pada tanggal terpilih" : ""}
              </p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Belum Presensi Wali Murid
                </span>
                <Users className="w-4 h-4 text-amber-500" />
              </div>
              <span className="text-2xl font-extrabold text-amber-700 font-mono">
                {
                  activeJadwalByDate.filter(
                    (s) =>
                      resolveKehadiran(s, presensiList, "Walmur") !== "Hadir",
                  ).length
                }
              </span>
              <p className="text-[10px] text-slate-400">
                dari {activeJadwalByDate.length} siswa aktif
                {dateFilter ? " pada tanggal terpilih" : ""}
              </p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Total Siswa Aktif
                </span>
                <Users className="w-4 h-4 text-[#1E3A8A]" />
              </div>
              <span className="text-2xl font-extrabold text-[#1E3A8A] font-mono">
                {activeJadwalByDate.length}
              </span>
              <p className="text-[10px] text-slate-400">
                siswa terdaftar aktif
                {dateFilter ? " pada tanggal terpilih" : ""}
              </p>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            {/* Row 1: Search & Action Buttons */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-lg">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Cari nama siswa, nomor pendaftaran, ruangan..."
                  className="w-full pl-9 pr-8 py-2 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-[#1E3A8A] rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 transition-all placeholder:text-slate-400"
                />
                {searchFilter && (
                  <button
                    type="button"
                    onClick={() => setSearchFilter("")}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 transition-colors"
                    title="Hapus pencarian"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-start md:justify-end">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-sm"
                  title="Unduh format template CSV resmi untuk bulk import jadwal"
                >
                  <FileDown className="w-4 h-4 text-emerald-600" />
                  <span>Template CSV</span>
                </button>

                <button
                  type="button"
                  onClick={openBulkImportModal}
                  className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs rounded-xl shadow-sm flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                  title="Import banyak data jadwal sekaligus dari file CSV atau Excel"
                >
                  <Upload className="w-4 h-4 text-[#D97706]" />
                  <span>Bulk Import</span>
                </button>

                <button
                  type="button"
                  onClick={openAddStudentModal}
                  className="px-4 py-2 bg-[#1E3A8A] hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 text-[#D97706]" />
                  <span>Tambah Siswa</span>
                </button>
              </div>
            </div>

            {/* Row 2: Filter Controls & Counter */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">
                  <Filter className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  <span>Filter:</span>
                </div>

                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-0.5">
                  <CalendarDays className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value)}
                    className="bg-transparent py-1.5 pr-2 text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
                    title="Filter tanggal ujian"
                  >
                    <option value="">Tanggal: Semua</option>
                    {jadwalDateOptions.map((option) => (
                      <option key={option.date} value={option.date}>
                        {formatTanggalUjian(option.date)} ({option.count})
                      </option>
                    ))}
                  </select>
                </div>

                <select
                  value={kehadiranSiswaFilter}
                  onChange={(e) =>
                    setKehadiranSiswaFilter(e.target.value as KehadiranFilter)
                  }
                  className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 cursor-pointer"
                  title="Filter kehadiran siswa"
                >
                  <option value="Semua">Siswa: Semua Kehadiran</option>
                  <option value="Hadir">Siswa: Hadir</option>
                  <option value="Belum Hadir">Siswa: Belum Hadir</option>
                </select>

                <select
                  value={kehadiranWalmurFilter}
                  onChange={(e) =>
                    setKehadiranWalmurFilter(e.target.value as KehadiranFilter)
                  }
                  className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 cursor-pointer"
                  title="Filter kehadiran wali murid"
                >
                  <option value="Semua">Wali: Semua Kehadiran</option>
                  <option value="Hadir">Wali: Hadir</option>
                  <option value="Belum Hadir">Wali: Belum Hadir</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(
                      e.target.value as SiswaJadwal["status"] | "Semua",
                    )
                  }
                  className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 cursor-pointer"
                  title="Filter status siswa"
                >
                  <option value="Aktif">Status: Aktif</option>
                  <option value="Reschedule">Status: Reschedule</option>
                  <option value="Selesai">Status: Selesai</option>
                  <option value="Batal Daftar">Status: Batal Daftar</option>
                  <option value="Semua">Status: Semua</option>
                </select>

                <button
                  type="button"
                  onClick={() => setAsesmenPsikologiOnly((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                    asesmenPsikologiOnly
                      ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                      : asesmenPsikologiIds.size > 0
                        ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                  title="Tampilkan hanya siswa yang memerlukan asesmen psikologi lanjutan untuk SK penerimaan"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Asesmen Psikologi ({asesmenPsikologiIds.size})</span>
                </button>

                {hasJadwalFilter && (
                  <button
                    type="button"
                    onClick={resetJadwalFilters}
                    className="px-2.5 py-1.5 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Reset filter tanggal dan kehadiran"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Filter</span>
                  </button>
                )}
              </div>

              <div className="text-xs text-slate-500 font-medium whitespace-nowrap">
                Menampilkan{" "}
                <strong className="text-slate-800 font-mono font-bold">
                  {filteredJadwalList.length}
                </strong>{" "}
                dari {activeJadwalByDate.length} siswa
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1948px] text-left text-xs">
                <thead className="bg-[#1E3A8A] text-white font-bold uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="p-3 w-[48px] min-w-[48px] text-center whitespace-nowrap bg-[#1E3A8A] lg:sticky lg:left-0 lg:z-30">
                      No
                    </th>
                    <th className="p-3 w-[104px] min-w-[104px] whitespace-nowrap bg-[#1E3A8A] lg:sticky lg:left-[48px] lg:z-30">
                      ID Siswa
                    </th>
                    <th className="p-3 w-[180px] min-w-[180px] bg-[#1E3A8A] lg:sticky lg:left-[152px] lg:z-30">
                      Nama Siswa
                    </th>
                    <th className="p-3 w-[88px] min-w-[88px] bg-[#1E3A8A] lg:sticky lg:left-[332px] lg:z-30">
                      Gender
                    </th>
                    <th className="p-3 w-[112px] min-w-[112px] bg-[#1E3A8A] border-r border-blue-700/60 lg:sticky lg:left-[420px] lg:z-30 lg:shadow-[6px_0_10px_-8px_rgba(15,23,42,0.45)]">
                      Unit & Kelas
                    </th>
                    <th className="p-3 min-w-[130px]">Gelombang</th>
                    <th className="p-3">Tanggal Ujian</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3">Ruang Siswa</th>
                    <th className="p-3">Penguji Qur'an/Arab</th>
                    <th className="p-3">Penguji Catung/Eng</th>
                    <th className="p-3">Wawancara Orang Tua</th>
                    <th className="p-3">Waktu Ujian (All)</th>
                    <th className="p-3">Kehadiran Siswa</th>
                    <th className="p-3">Kehadiran Wali Murid</th>
                    <th className="p-3">Penilaian Al-Qur'an</th>
                    <th className="p-3">Penilaian Bahasa Arab</th>
                    <th className="p-3">Penilaian Catung/English</th>
                    <th className="p-3">Penilaian Interview Walmur</th>
                    <th className="p-3">Status Jadwal</th>
                    <th className="p-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredJadwalList.map((s, index) => {
                    const mode = getModeUjianForDate(
                      sesiUjianList,
                      s.hari_tanggal,
                    );
                    const jenjang = getJenjangFromKelas(s.kelas);
                    const kehadiranSiswa = resolveKehadiran(
                      s,
                      presensiList,
                      "Siswa",
                    );
                    const kehadiranWalmur = resolveKehadiran(
                      s,
                      presensiList,
                      "Walmur",
                    );
                    const alqCat: KategoriUjian =
                      jenjang === "SD" ? "Al-Quran SD" : "Al-Quran SMP/SMA";
                    const arabCat: KategoriUjian = "Bahasa Arab";
                    const calCat: KategoriUjian =
                      jenjang === "SD" ? "Calistung" : "English";
                    const ivCat: KategoriUjian = "Interview Walmur";
                    const alqNilai = nilaiList.find(
                      (n) =>
                        n.id_siswa.toLowerCase() === s.id.toLowerCase() &&
                        n.kategori_ujian === alqCat,
                    );
                    const arabNilai =
                      jenjang === "SMP" || jenjang === "SMA"
                        ? nilaiList.find(
                            (n) =>
                              n.id_siswa.toLowerCase() === s.id.toLowerCase() &&
                              n.kategori_ujian === arabCat,
                          )
                        : undefined;
                    const calNilai = nilaiList.find(
                      (n) =>
                        n.id_siswa.toLowerCase() === s.id.toLowerCase() &&
                        n.kategori_ujian === calCat,
                    );
                    const ivNilai = nilaiList.find(
                      (n) =>
                        n.id_siswa.toLowerCase() === s.id.toLowerCase() &&
                        n.kategori_ujian === ivCat,
                    );
                    const renderNilaiCell = (rec?: NilaiRecord) =>
                      rec ? (
                        <div className="space-y-0.5">
                          <span className="block font-mono font-bold text-emerald-700">
                            {rec.skor_akhir_rata2.toFixed(2)}
                          </span>
                          <span className="block text-[10px] text-slate-500 max-w-[120px] truncate">
                            {rec.nama_penguji}
                          </span>
                          {needsAsesmenPsikologi(rec) && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[9px] font-black uppercase tracking-tight"
                              title="Diperlukan asesmen psikologi lanjutan untuk mendapatkan SK penerimaan"
                            >
                              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                              Asesmen Psikologi
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400 italic">
                          Belum Dinilai
                        </span>
                      );
                    const hadirSiswaPresensi =
                      resolveKehadiran(s, presensiList, "Siswa") === "Hadir";
                    const hadirWalmurPresensi =
                      resolveKehadiran(s, presensiList, "Walmur") === "Hadir";
                    return (
                      <tr
                        key={s.id}
                        className="group hover:bg-slate-50 transition-colors"
                      >
                        <td className="p-3 text-center font-mono font-bold text-slate-500 bg-white group-hover:bg-slate-50 w-[48px] min-w-[48px] lg:sticky lg:left-0 lg:z-20">
                          {index + 1}
                        </td>
                        <td className="p-3 font-mono font-bold text-[#1E3A8A] whitespace-nowrap bg-white group-hover:bg-slate-50 w-[104px] min-w-[104px] lg:sticky lg:left-[48px] lg:z-20">
                          {s.id}
                        </td>
                        <td className="p-3 font-bold text-slate-900 bg-white group-hover:bg-slate-50 w-[180px] min-w-[180px] lg:sticky lg:left-[152px] lg:z-20">
                          <button
                            type="button"
                            onClick={() => handleCopyStudentName(s)}
                            title="Klik untuk menyalin nama siswa"
                            className="group/name inline-flex items-center gap-1.5 text-left font-bold text-slate-900 hover:text-[#1E3A8A] transition-colors cursor-pointer"
                          >
                            <span>{s.nama_siswa}</span>
                            {copiedStudentId === s.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover/name:opacity-100 transition-opacity shrink-0" />
                            )}
                          </button>
                        </td>
                        <td className="p-3 text-slate-700 bg-white group-hover:bg-slate-50 w-[88px] min-w-[88px] lg:sticky lg:left-[332px] lg:z-20">
                          {s.gender === "L" ? "Laki-laki" : "Perempuan"}
                        </td>
                        <td className="p-3 bg-white group-hover:bg-slate-50 w-[112px] min-w-[112px] border-r border-slate-200 lg:sticky lg:left-[420px] lg:z-20 lg:shadow-[6px_0_10px_-8px_rgba(15,23,42,0.45)]">
                          <span className="px-2 py-0.5 bg-[#D97706] text-white text-[10px] font-black rounded uppercase inline-block">
                            {jenjang}
                          </span>
                          <span className="block mt-1 font-bold text-[#1E3A8A]">
                            {formatKelas(s.kelas)}
                          </span>
                        </td>
                        <td className="p-3 font-semibold text-slate-700 whitespace-nowrap">
                          {s.gelombang || "-"}
                        </td>
                        <td className="p-3 text-slate-700 font-medium whitespace-nowrap">
                          {formatTanggalUjian(s.hari_tanggal)}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                              mode === "Online"
                                ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                                : "bg-slate-100 text-slate-600 border-slate-300"
                            }`}
                          >
                            {mode === "Online" ? (
                              <Wifi className="w-3 h-3" />
                            ) : (
                              <WifiOff className="w-3 h-3" />
                            )}
                            {mode}
                          </span>
                        </td>
                        <td className="p-3 font-medium text-slate-700">
                          {s.ruangan_siswa}
                        </td>
                        <td className="p-3 text-slate-600 truncate max-w-[150px]">
                          <span className="block font-medium text-slate-700">
                            {s.penguji_alq_arab}
                          </span>
                          <span className="block text-[10px] text-slate-500 font-mono">
                            {s.waktu_alq_arab}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600 truncate max-w-[150px]">
                          <span className="block font-medium text-slate-700">
                            {s.penguji_catung_eng}
                          </span>
                          <span className="block text-[10px] text-slate-500 font-mono">
                            {s.waktu_catung_eng}
                          </span>
                        </td>
                        <td className="p-3 text-slate-700 truncate max-w-[170px]">
                          <strong>{s.interview_walmur}</strong>
                          <span className="block text-[10px] text-slate-500 font-mono">
                            {s.waktu_interview}
                          </span>
                          <span className="block text-[10px] text-slate-400 font-normal">
                            {s.ruangan_walmur}
                          </span>
                        </td>
                        <td className="p-3 font-mono font-bold text-[#1E3A8A] whitespace-nowrap">
                          {s.waktu_all || "-"}
                        </td>
                        <td className="p-3 space-y-1.5">
                          <div>
                            {hadirSiswaPresensi ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                <CheckCircle2 className="w-3 h-3" /> Sudah
                                Presensi
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-700 font-bold text-[10px]">
                                <Clock className="w-3 h-3" /> Belum Presensi
                              </span>
                            )}
                          </div>
                          <select
                            value={s.status_kehadiran_siswa || ""}
                            onChange={(e) =>
                              handleChangeKehadiran(
                                s,
                                "Siswa",
                                e.target.value as "" | "Hadir" | "Belum Hadir",
                              )
                            }
                            className={`w-full px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer focus:outline-none ${
                              kehadiranSiswa === "Hadir"
                                ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                                : "bg-amber-100 text-amber-700 border-amber-300"
                            }`}
                            title="Override kehadiran manual. Kosong = ikut data presensi/timekeeper"
                          >
                            <option value="">Ikuti ({kehadiranSiswa})</option>
                            <option value="Hadir">Paksa Hadir</option>
                            <option value="Belum Hadir">Paksa Belum</option>
                          </select>
                        </td>
                        <td className="p-3 space-y-1.5">
                          <div>
                            {hadirWalmurPresensi ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                <CheckCircle2 className="w-3 h-3" /> Sudah
                                Presensi
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-700 font-bold text-[10px]">
                                <Clock className="w-3 h-3" /> Belum Presensi
                              </span>
                            )}
                          </div>
                          <select
                            value={s.status_kehadiran_walmur || ""}
                            onChange={(e) =>
                              handleChangeKehadiran(
                                s,
                                "Walmur",
                                e.target.value as "" | "Hadir" | "Belum Hadir",
                              )
                            }
                            className={`w-full px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer focus:outline-none ${
                              kehadiranWalmur === "Hadir"
                                ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                                : "bg-amber-100 text-amber-700 border-amber-300"
                            }`}
                            title="Override kehadiran manual. Kosong = ikut data presensi/timekeeper"
                          >
                            <option value="">Ikuti ({kehadiranWalmur})</option>
                            <option value="Hadir">Paksa Hadir</option>
                            <option value="Belum Hadir">Paksa Belum</option>
                          </select>
                        </td>
                        <td className="p-3">{renderNilaiCell(alqNilai)}</td>
                        <td className="p-3">
                          {jenjang === "SMP" || jenjang === "SMA" ? (
                            renderNilaiCell(arabNilai)
                          ) : (
                            <span className="text-[10px] text-slate-400">
                              -
                            </span>
                          )}
                        </td>
                        <td className="p-3">{renderNilaiCell(calNilai)}</td>
                        <td className="p-3">{renderNilaiCell(ivNilai)}</td>
                        <td className="p-3">
                          <select
                            value={s.status || "Aktif"}
                            onChange={(e) =>
                              handleChangeStudentStatus(
                                s,
                                e.target.value as SiswaJadwal["status"],
                              )
                            }
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 ${
                              s.status === "Selesai"
                                ? "bg-slate-200 text-slate-600 border-slate-300"
                                : s.status === "Reschedule"
                                  ? "bg-amber-100 text-amber-700 border-amber-300"
                                  : s.status === "Batal Daftar"
                                    ? "bg-rose-100 text-rose-700 border-rose-300"
                                    : "bg-emerald-100 text-emerald-700 border-emerald-300"
                            }`}
                            title="Ubah status siswa"
                          >
                            <option value="Aktif">Aktif</option>
                            <option value="Reschedule">Reschedule</option>
                            <option value="Selesai">Selesai</option>
                            <option value="Batal Daftar">Batal Daftar</option>
                          </select>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <button
                            onClick={() => openEditStudentModal(s)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors mr-1"
                            title="Edit Data Jadwal"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              handleDeleteStudent(s.id, s.nama_siswa)
                            }
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Hapus Siswa"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredJadwalList.length === 0 && (
                    <tr>
                      <td
                        colSpan={21}
                        className="p-8 text-center text-slate-500 text-xs font-semibold"
                      >
                        Tidak ada siswa yang sesuai dengan filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: NILAI TABLE (WITH EDIT GRADE) */}
      {activeSubTab === "nilai" && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                Rekapitulasi Sheet web_nilai (Hasil Penilaian Ujian)
              </h3>
              <span className="text-[11px] text-slate-500 font-mono">
                Menampilkan {filteredNilaiList.length} dari {nilaiList.length} nilai
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={nilaiSearch}
                  onChange={(e) => setNilaiSearch(e.target.value)}
                  placeholder="Cari nama atau ID siswa..."
                  className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 w-56"
                />
              </div>
              <button
                type="button"
                onClick={() => setNilaiAsesmenPsikologiOnly((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer ${
                  nilaiAsesmenPsikologiOnly
                    ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                    : asesmenPsikologiIds.size > 0
                      ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
                title="Tampilkan hanya nilai wawancara yang memerlukan asesmen psikologi lanjutan"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Asesmen Psikologi ({asesmenPsikologiIds.size})</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#1E3A8A] text-white uppercase text-[10px]">
                <tr>
                  <th className="p-3">Waktu Input</th>
                  <th className="p-3">ID Siswa</th>
                  <th className="p-3">Nama Siswa</th>
                  <th className="p-3">Kategori Ujian</th>
                  <th className="p-3">Skor Rata2</th>
                  <th className="p-3">Penguji</th>
                  <th className="p-3">Catatan</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredNilaiList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="p-6 text-center text-xs text-slate-400 italic"
                    >
                      Tidak ada data nilai yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredNilaiList.map((n) => (
                  <tr
                    key={n.id || `${n.id_siswa}-${n.kategori_ujian}`}
                    className="hover:bg-slate-50"
                  >
                    <td className="p-3 font-mono text-slate-500">
                      {formatWaktuInput(n.timestamp)}
                    </td>
                    <td className="p-3 font-mono font-bold text-[#1E3A8A]">
                      {n.id_siswa}
                    </td>
                    <td className="p-3 font-bold text-slate-800">
                      {n.nama_siswa}
                    </td>
                    <td className="p-3 font-semibold text-slate-700">
                      <span>{n.kategori_ujian}</span>
                      {needsAsesmenPsikologi(n) && (
                        <span
                          className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[9px] font-black uppercase"
                          title="Diperlukan asesmen psikologi lanjutan untuk mendapatkan SK penerimaan"
                        >
                          <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                          Asesmen Psikologi
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-900 font-bold font-mono rounded">
                        {n.skor_akhir_rata2.toFixed(2)}
                      </span>
                    </td>
                    <td className="p-3 text-slate-600 truncate max-w-[120px]">
                      {n.nama_penguji}
                    </td>
                    <td className="p-3 text-slate-500 italic truncate max-w-[160px]">
                      {n.catatan_umum || "-"}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => openViewGrade(n)}
                        className="p-1.5 text-[#1E3A8A] hover:bg-blue-50 rounded-lg mr-1"
                        title="Melihat Nilai"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {n.id && (
                        <button
                          onClick={() => handleDeleteGrade(n.id!)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                          title="Hapus Nilai"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: REKAP PENGUJI (siswa unik per tanggal ujian) */}
      {activeSubTab === "rekap-penguji" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Penguji Menilai
                </span>
                <Users className="w-5 h-5 text-[#1E3A8A]" />
              </div>
              <div className="text-2xl font-extrabold text-[#1E3A8A] font-mono">
                {rekapPenguji.totalPenguji}
              </div>
              <p className="text-[11px] text-slate-500">
                Penguji dengan nilai pada rentang terpilih
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Timekeeper Mencatat
                </span>
                <Users className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-emerald-700 font-mono">
                {rekapPenguji.totalTimekeeper}
              </div>
              <p className="text-[11px] text-slate-500">
                Timekeeper dengan presensi pada rentang terpilih
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Total Penilaian
                </span>
                <BarChart3 className="w-5 h-5 text-[#1E3A8A]" />
              </div>
              <div className="text-2xl font-extrabold text-[#1E3A8A] font-mono">
                {rekapPenguji.totalPenilaian}
              </div>
              <p className="text-[11px] text-slate-500">
                Penjumlahan siswa-teruji per penguji per tanggal
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Total Presensi
                </span>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-emerald-700 font-mono">
                {rekapPenguji.totalPresensi}
              </div>
              <p className="text-[11px] text-slate-500">
                Penjumlahan siswa-tercatat per timekeeper per tanggal
              </p>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-bold uppercase tracking-wider">
                  Tanggal Ujian
                </span>
                <CalendarDays className="w-5 h-5 text-[#D97706]" />
              </div>
              <div className="text-2xl font-extrabold text-[#D97706] font-mono">
                {rekapPenguji.dates.length}
              </div>
              <p className="text-[11px] text-slate-500">
                Tanggal dengan nilai atau presensi pada rentang terpilih
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={rekapSearch}
                onChange={(e) => setRekapSearch(e.target.value)}
                placeholder="Cari penguji, timekeeper, atau keterangan..."
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Multi-select Gelombang Dropdown */}
              <div className="relative inline-block text-left">
                <details className="group relative">
                  <summary className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none cursor-pointer flex items-center gap-1.5 list-none">
                    <span>
                      Gelombang:{" "}
                      {rekapGelombangFilter.length === 0
                        ? "Semua"
                        : `${rekapGelombangFilter.length} dipilih`}
                    </span>
                    <span className="text-slate-400 text-[10px]">▼</span>
                  </summary>
                  <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-50 space-y-2 text-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="font-bold text-slate-800">
                        Filter Gelombang
                      </span>
                      {rekapGelombangFilter.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRekapGelombangFilter([])}
                          className="text-[10px] text-blue-600 hover:underline font-semibold"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1.5">
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded-lg">
                        <input
                          type="checkbox"
                          checked={rekapGelombangFilter.length === 0}
                          onChange={() => setRekapGelombangFilter([])}
                          className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                        />
                        <span className="font-bold text-slate-800">
                          Semua Gelombang
                        </span>
                      </label>
                      {rekapGelombangOptions.map((opt) => {
                        const checked = rekapGelombangFilter.includes(opt);
                        return (
                          <label
                            key={opt}
                            className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded-lg"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setRekapGelombangFilter([
                                    ...rekapGelombangFilter,
                                    opt,
                                  ]);
                                } else {
                                  setRekapGelombangFilter(
                                    rekapGelombangFilter.filter(
                                      (item) => item !== opt,
                                    ),
                                  );
                                }
                              }}
                              className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                            />
                            <span className="text-slate-700 font-medium">
                              {opt}
                            </span>
                          </label>
                        );
                      })}
                      {rekapGelombangOptions.length === 0 && (
                        <p className="text-[11px] text-slate-400 text-center py-2">
                          Tidak ada gelombang
                        </p>
                      )}
                    </div>
                  </div>
                </details>
              </div>

              <select
                value={rekapPeranFilter}
                onChange={(e) =>
                  setRekapPeranFilter(
                    e.target.value as "Semua" | "Penguji" | "Timekeeper",
                  )
                }
                className="px-2.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none cursor-pointer"
                title="Filter peran"
              >
                <option value="Semua">Semua Peran</option>
                <option value="Penguji">Penguji</option>
                <option value="Timekeeper">Timekeeper</option>
              </select>

              <div className="flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-slate-500" />
                <input
                  type="date"
                  value={rekapDateFrom}
                  min={rekapMinDate || undefined}
                  max={rekapDateTo || rekapMaxDate || undefined}
                  onChange={(e) => handleRekapDateFromChange(e.target.value)}
                  className="px-2.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none cursor-pointer"
                  title="Tanggal mulai"
                />
                <span className="text-[11px] font-semibold text-slate-500">
                  s.d.
                </span>
                <input
                  type="date"
                  value={rekapDateTo}
                  min={rekapDateFrom || rekapMinDate || undefined}
                  max={rekapMaxDate || undefined}
                  onChange={(e) => handleRekapDateToChange(e.target.value)}
                  className="px-2.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 focus:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none cursor-pointer"
                  title="Tanggal akhir"
                />
              </div>

              {hasRekapFilter && (
                <button
                  type="button"
                  onClick={resetRekapFilters}
                  className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                  title="Reset filter rekap"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleExportRekapPenguji}
                disabled={rekapPenguji.rows.length === 0}
                className="px-3.5 py-2 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#D97706]" />
                <span>Unduh Rekap</span>
              </button>
            </div>
          </div>

          {rekapPenguji.rows.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center border border-slate-200 shadow-sm max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#1E3A8A] flex items-center justify-center mx-auto mb-3">
                <BarChart3 className="w-8 h-8" />
              </div>
              <h3 className="text-base font-bold text-slate-800">
                Belum Ada Nilai
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Tidak ada data nilai atau presensi pada rentang tanggal, peran,
                dan pencarian saat ini.
              </p>
              {hasRekapFilter && (
                <button
                  type="button"
                  onClick={resetRekapFilters}
                  className="mt-4 px-4 py-2 bg-[#1E3A8A] hover:bg-blue-900 text-white rounded-xl text-xs font-bold transition-colors"
                >
                  Reset Filter
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                    Rekap Penguji & Timekeeper per Tanggal Ujian
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Penguji: siswa dinilai + kategori. Timekeeper: siswa dengan
                    presensi (Siswa atau Walmur).
                  </p>
                </div>
                <span className="text-[11px] text-slate-500 font-medium">
                  {rekapDateFrom || rekapDateTo
                    ? `Rentang: ${rekapDateFrom ? formatTanggalSingkat(rekapDateFrom) : "Awal"} s.d. ${rekapDateTo ? formatTanggalSingkat(rekapDateTo) : "Akhir"}`
                    : "Semua tanggal"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#1E3A8A] text-white uppercase text-[10px] tracking-wider">
                    <tr>
                      <th
                        rowSpan={2}
                        className="p-3 w-[88px] min-w-[88px] sticky left-0 z-20 bg-[#1E3A8A]"
                      >
                        Peran
                      </th>
                      <th
                        rowSpan={2}
                        className="p-3 min-w-[200px] sticky left-[88px] z-20 bg-[#1E3A8A] border-r border-blue-700/50"
                      >
                        Nama
                      </th>
                      {rekapPenguji.dates.map((date) => (
                        <th
                          key={date}
                          colSpan={2}
                          className="p-3 text-center min-w-[210px] whitespace-nowrap border-l border-blue-700/50"
                        >
                          {formatTanggalSingkat(date)}
                        </th>
                      ))}
                      <th
                        rowSpan={2}
                        className="p-3 text-center min-w-[80px] bg-blue-900/60 whitespace-nowrap"
                      >
                        Total
                      </th>
                    </tr>
                    <tr>
                      {rekapPenguji.dates.map((date) => (
                        <React.Fragment key={date}>
                          <th className="p-2 min-w-[140px] text-left border-l border-blue-700/50">
                            Keterangan
                          </th>
                          <th className="p-2 min-w-[70px] text-center">
                            Jumlah
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {rekapPenguji.rows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="p-3 sticky left-0 z-10 bg-white">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[9px] font-bold uppercase ${
                              row.peran === "Penguji"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {row.peran}
                          </span>
                        </td>
                        <td className="p-3 sticky left-[88px] z-10 bg-white border-r border-slate-100">
                          <div className="font-bold text-slate-800">
                            {row.nama}
                          </div>
                        </td>
                        {rekapPenguji.dates.map((date) => {
                          const count = row.counts[date] || 0;
                          const keteranganText = (
                            row.keteranganByDate[date] || []
                          )
                            .map((keterangan) =>
                              displayKategori(keterangan as KategoriUjian),
                            )
                            .join(", ");
                          return (
                            <React.Fragment key={date}>
                              <td className="p-3 text-[10px] text-slate-600 leading-snug border-l border-slate-100">
                                {keteranganText || (
                                  <span className="text-slate-300">-</span>
                                )}
                              </td>
                              <td className="p-3 text-center">
                                {count > 0 ? (
                                  <span
                                    className={`inline-flex min-w-7 justify-center px-2 py-0.5 rounded-md font-bold font-mono ${
                                      row.peran === "Penguji"
                                        ? "bg-blue-50 text-[#1E3A8A]"
                                        : "bg-emerald-50 text-emerald-700"
                                    }`}
                                  >
                                    {count}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">-</span>
                                )}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="p-3 text-center bg-slate-50">
                          <span
                            className={`inline-flex min-w-8 justify-center px-2 py-0.5 rounded-md text-white font-bold font-mono ${
                              row.peran === "Penguji"
                                ? "bg-[#1E3A8A]"
                                : "bg-emerald-600"
                            }`}
                          >
                            {row.total}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-blue-50 border-t-2 border-blue-200">
                      <td className="p-3 sticky left-0 z-10 bg-blue-50" />
                      <td className="p-3 sticky left-[88px] z-10 bg-blue-50 font-bold text-[#1E3A8A]">
                        Total
                      </td>
                      {rekapPenguji.dates.map((date) => (
                        <React.Fragment key={date}>
                          <td className="p-3 border-l border-blue-200" />
                          <td className="p-3 text-center font-bold text-[#1E3A8A] font-mono">
                            {rekapPenguji.totalByDate[date] || 0}
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="p-3 text-center bg-blue-100 text-[#1E3A8A] font-extrabold font-mono">
                        {rekapPenguji.grandTotal}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <p className="px-4 py-3 text-[11px] leading-relaxed text-slate-500 border-t border-slate-200">
                Penguji: angka adalah siswa unik yang dinilai per tanggal,
                keterangan berisi kategori ujian. Timekeeper: angka adalah siswa
                unik yang presensinya dicatat per tanggal (Siswa atau Walmur
                dihitung sekali). Total adalah penjumlahan angka per tanggal.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 4B: MONITORING & BROADCAST WA (cek silang presensi <-> nilai) */}
      {activeSubTab === "broadcast" && (
        <div className="space-y-6">
          {/* Filter bar */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 flex flex-col md:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={broadcastSearch}
                onChange={(e) => setBroadcastSearch(e.target.value)}
                placeholder="Cari nama / ID siswa..."
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#1E3A8A] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 w-full md:w-auto">
              <select
                value={broadcastJenjang}
                onChange={(e) =>
                  setBroadcastJenjang(
                    e.target.value as "Semua" | "SD" | "SMP" | "SMA",
                  )
                }
                className="flex-1 md:flex-none px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] cursor-pointer"
                title="Filter jenjang"
              >
                <option value="Semua">Jenjang: Semua</option>
                <option value="SD">Jenjang: SD</option>
                <option value="SMP">Jenjang: SMP</option>
                <option value="SMA">Jenjang: SMA</option>
              </select>
              <select
                value={broadcastKelas}
                onChange={(e) => setBroadcastKelas(e.target.value)}
                className="flex-1 md:flex-none px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] cursor-pointer"
                title="Filter kelas"
              >
                <option value="Semua">Kelas: Semua</option>
                {broadcastKelasOptions.map((k) => (
                  <option key={k} value={k}>
                    Kelas: {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Ringkasan */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl p-4 border border-rose-200 shadow-sm space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Kelompok A — Sudah Presensi, Nilai Belum Lengkap
                </span>
                <Clock className="w-4 h-4 text-rose-500" />
              </div>
              <span className="text-2xl font-extrabold text-rose-700 font-mono">
                {broadcastRowsA.length}
              </span>
              <p className="text-[10px] text-slate-400">
                siswa • pesan ke {broadcastPengujiGroups.length} penguji
              </p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-amber-200 shadow-sm space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Kelompok B — Nilai Ada, Presensi Pasangan Belum
                </span>
                <Clock className="w-4 h-4 text-amber-500" />
              </div>
              <span className="text-2xl font-extrabold text-amber-700 font-mono">
                {broadcastRowsB.length}
              </span>
              <p className="text-[10px] text-slate-400">
                siswa • pesan ke {broadcastTimekeeperGroups.length} timekeeper
              </p>
            </div>
          </div>

          {/* Tabel Kelompok A */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-rose-900 text-xs uppercase tracking-wider">
                  Kelompok A — Sudah Presensi, Nilai Belum Lengkap
                </h3>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  Siswa sudah hadir tapi nilai belum diinput • tindak lanjut ke
                  penguji penanggung jawab.
                </p>
              </div>
              <span className="text-xs text-rose-700 font-mono font-bold shrink-0">
                {broadcastRowsA.length} siswa
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#1E3A8A] text-white uppercase text-[10px]">
                  <tr>
                    <th className="p-3">ID</th>
                    <th className="p-3">Nama Siswa</th>
                    <th className="p-3">Jenjang & Kelas</th>
                    <th className="p-3">Presensi Siswa</th>
                    <th className="p-3">Presensi Walmur</th>
                    <th className="p-3">Pos Belum Diisi + Penguji</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {broadcastRowsA.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="p-6 text-center text-slate-400"
                      >
                        <CheckCircle2 className="w-5 h-5 mx-auto mb-1.5 text-emerald-500" />
                        <span className="block text-xs font-bold text-slate-600">
                          Semua siswa yang hadir sudah lengkap nilainya.
                        </span>
                        <span className="block text-[11px] mt-0.5">
                          Tidak ada yang perlu dibroadcast ke penguji.
                        </span>
                      </td>
                    </tr>
                  ) : (
                    broadcastRowsA.map((r) => {
                      const jenjang = getJenjangFromKelas(r.siswa.kelas);
                      return (
                        <tr key={r.siswa.id} className="hover:bg-slate-50">
                          <td className="p-3 font-mono font-bold text-[#1E3A8A]">
                            {r.siswa.id}
                          </td>
                          <td className="p-3 font-bold text-slate-800">
                            {r.siswa.nama_siswa}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${jenjang === "SD" ? "bg-sky-100 text-sky-700" : jenjang === "SMP" ? "bg-blue-100 text-[#1E3A8A]" : "bg-purple-100 text-purple-800"}`}
                            >
                              {jenjang}
                            </span>
                            <span className="block mt-0.5 text-[10px] text-slate-500 font-semibold">
                              {formatKelas(r.siswa.kelas)}
                            </span>
                          </td>
                          <td className="p-3">
                            {r.presensiSiswa ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                <CheckCircle2 className="w-3 h-3" /> Hadir
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-700 font-bold text-[10px]">
                                <Clock className="w-3 h-3" /> Belum
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            {r.presensiWalmur ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                <CheckCircle2 className="w-3 h-3" /> Hadir
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-700 font-bold text-[10px]">
                                <Clock className="w-3 h-3" /> Belum
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="space-y-1">
                              {r.missing.map((m) => (
                                <div
                                  key={m.kategori}
                                  className="flex items-center gap-1.5 flex-wrap"
                                >
                                  <span className="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold text-[10px]">
                                    {displayKategori(m.kategori)}
                                  </span>
                                  <span className="text-[10px] text-slate-600">
                                    • {m.penguji}
                                  </span>
                                </div>
                              ))}
                              <span className="block text-[10px] text-slate-400 font-mono mt-0.5">
                                {r.filledCount}/{r.requiredCount} pos terisi
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tabel Kelompok B */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-amber-900 text-xs uppercase tracking-wider">
                  Kelompok B — Ada Nilai, Presensi Pasangannya Belum
                </h3>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Nilai ujian siswa harus dipasangkan presensi Siswa; nilai
                  interview harus dipasangkan presensi Walmur • tindak lanjut ke
                  timekeeper.
                </p>
              </div>
              <span className="text-xs text-amber-800 font-mono font-bold shrink-0">
                {broadcastRowsB.length} siswa
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#D97706] text-white uppercase text-[10px]">
                  <tr>
                    <th className="p-3">ID</th>
                    <th className="p-3">Nama Siswa</th>
                    <th className="p-3">Jenjang & Kelas</th>
                    <th className="p-3">Nilai Terisi</th>
                    <th className="p-3">Jenis Anomali</th>
                    <th className="p-3">Timekeeper Penanggung Jawab</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {broadcastRowsB.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="p-6 text-center text-slate-400"
                      >
                        <CheckCircle2 className="w-5 h-5 mx-auto mb-1.5 text-emerald-500" />
                        <span className="block text-xs font-bold text-slate-600">
                          Tidak ada anomali.
                        </span>
                        <span className="block text-[11px] mt-0.5">
                          Semua nilai yang terisi didukung catatan kehadiran
                          pasangannya.
                        </span>
                      </td>
                    </tr>
                  ) : (
                    broadcastRowsB.map((r) => {
                      const jenjang = getJenjangFromKelas(r.siswa.kelas);
                      return (
                        <tr key={r.siswa.id} className="hover:bg-slate-50">
                          <td className="p-3 font-mono font-bold text-[#1E3A8A]">
                            {r.siswa.id}
                          </td>
                          <td className="p-3 font-bold text-slate-800">
                            {r.siswa.nama_siswa}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${jenjang === "SD" ? "bg-sky-100 text-sky-700" : jenjang === "SMP" ? "bg-blue-100 text-[#1E3A8A]" : "bg-purple-100 text-purple-800"}`}
                            >
                              {jenjang}
                            </span>
                            <span className="block mt-0.5 text-[10px] text-slate-500 font-semibold">
                              {formatKelas(r.siswa.kelas)}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap gap-1">
                              {r.filled.map((kat) => (
                                <span
                                  key={kat}
                                  className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-bold text-[10px]"
                                >
                                  {displayKategori(kat)}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="space-y-1">
                              {r.masalahSiswa.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold text-[10px]">
                                    Presensi Siswa belum
                                  </span>
                                  <span className="text-[10px] text-slate-600">
                                    •{" "}
                                    {r.masalahSiswa
                                      .map(displayKategori)
                                      .join(", ")}
                                  </span>
                                </div>
                              )}
                              {r.masalahWalmur.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-2 py-0.5 rounded-lg bg-orange-100 text-orange-800 font-bold text-[10px]">
                                    Presensi Walmur belum
                                  </span>
                                  <span className="text-[10px] text-slate-600">
                                    •{" "}
                                    {r.masalahWalmur
                                      .map(displayKategori)
                                      .join(", ")}
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="p-3 text-slate-700 space-y-0.5">
                            <div className="text-[11px]">
                              <span className="font-bold text-slate-500">
                                Siswa:
                              </span>{" "}
                              {r.timekeeperSiswa}
                            </div>
                            <div className="text-[11px]">
                              <span className="font-bold text-slate-500">
                                Walmur:
                              </span>{" "}
                              {r.timekeeperWalmur}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pesan Broadcast (siap salin ke WhatsApp) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Kartu pesan per penguji */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[#1E3A8A]" />
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider">
                      Pesan Broadcast — Penguji ({broadcastPengujiGroups.length}{" "}
                      orang)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Salin lalu tempel (paste) ke WhatsApp masing-masing
                      penguji.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleCopyAllPenguji}
                  disabled={broadcastPengujiGroups.length === 0}
                  className="px-3 py-1.5 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-40 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer shrink-0"
                  title="Salin semua pesan penguji sekaligus"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Semua</span>
                </button>
              </div>
              <div className="p-4 space-y-4 max-h-[560px] overflow-y-auto">
                {broadcastPengujiGroups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
                    Tidak ada pesan. Semua nilai sudah terinput.
                  </div>
                ) : (
                  broadcastPengujiGroups.map((g) => {
                    const msg = buildPesanPenguji(g.penguji, g.items);
                    return (
                      <div
                        key={g.penguji}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-blue-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <strong className="text-xs text-slate-900 block truncate">
                              {g.penguji}
                            </strong>
                            <span className="text-[10px] text-slate-500">
                              {g.items.length} pos belum terinput
                            </span>
                          </div>
                          <button
                            onClick={() =>
                              handleCopyText(msg, `Pesan untuk ${g.penguji}`)
                            }
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </button>
                        </div>
                        <pre className="p-3 text-[11px] leading-relaxed text-slate-700 whitespace-pre-wrap font-sans">
                          {msg}
                        </pre>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Kartu pesan per timekeeper */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
              <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[#D97706]" />
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider">
                      Pesan Broadcast — Timekeeper (
                      {broadcastTimekeeperGroups.length} orang)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Salin lalu tempel (paste) ke WhatsApp masing-masing
                      timekeeper.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleCopyAllTimekeeper}
                  disabled={broadcastTimekeeperGroups.length === 0}
                  className="px-3 py-1.5 bg-[#D97706] hover:bg-amber-600 disabled:opacity-40 text-white rounded-xl text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer shrink-0"
                  title="Salin semua pesan timekeeper sekaligus"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Semua</span>
                </button>
              </div>
              <div className="p-4 space-y-4 max-h-[560px] overflow-y-auto">
                {broadcastTimekeeperGroups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
                    Tidak ada pesan. Tidak ada anomali kehadiran.
                  </div>
                ) : (
                  broadcastTimekeeperGroups.map((g) => {
                    const msg = buildPesanTimekeeper(g.timekeeper, g.items);
                    return (
                      <div
                        key={g.timekeeper}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-amber-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <strong className="text-xs text-slate-900 block truncate">
                              {g.timekeeper}
                            </strong>
                            <span className="text-[10px] text-slate-500">
                              {g.items.length} catatan perlu dicek
                            </span>
                          </div>
                          <button
                            onClick={() =>
                              handleCopyText(msg, `Pesan untuk ${g.timekeeper}`)
                            }
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </button>
                        </div>
                        <pre className="p-3 text-[11px] leading-relaxed text-slate-700 whitespace-pre-wrap font-sans">
                          {msg}
                        </pre>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: EXPORT DATA */}
      {activeSubTab === "export" && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-6 max-w-2xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-amber-50 text-[#D97706] flex items-center justify-center">
              <Download className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Ekspor Data Rekapitulasi SPMB
              </h3>
              <p className="text-xs text-slate-500">
                Unduh seluruh data jadwal, kehadiran, dan penilaian peserta ke
                format Microsoft Excel (.xlsx)
              </p>
            </div>
          </div>

          <div className="p-4 bg-blue-50 rounded-xl border border-blue-200 text-xs text-blue-950 space-y-2">
            <div className="font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#1E3A8A]" />
              <span>Format Rekapitulasi Terpadu AL-WILDAN 29</span>
            </div>
            <p className="leading-relaxed">
              File Excel yang diunduh mencakup 4 worksheet terpisah:{" "}
              <strong>web_jadwal</strong>, <strong>web_presensi</strong>,{" "}
              <strong>web_nilai</strong> (termasuk rincian skor JSON per pos
              ujian), dan <strong>web_tidak_hadir</strong> (ID, Nama, Kelas
              siswa jadwal Aktif yang belum presensi Siswa).
            </p>
          </div>

          <button
            onClick={handleExportWorkbook}
            className="w-full py-3.5 px-4 bg-[#1E3A8A] hover:bg-blue-900 active:scale-[0.99] text-white font-bold text-xs sm:text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-5 h-5 text-[#D97706]" />
            <span>Unduh File Excel Rekapitulasi (.XLSX)</span>
          </button>
        </div>
      )}

      {/* TAB 6: GOOGLE APPS SCRIPT BACKEND & DEPLOYMENT */}
      {activeSubTab === "gas" && (
        <div className="space-y-6">
          {/* Firebase Firestore Realtime Card */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame className="w-5 h-5 text-amber-500" />
                <h3 className="text-sm font-bold text-slate-900">
                  Firebase Cloud Firestore (Real-Time CRUD Instan)
                </h3>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1 ${
                  isFirebaseConfigured
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                <Zap className="w-3 h-3" />
                {isFirebaseConfigured
                  ? "Aktif Real-Time"
                  : "Menunggu Konfigurasi .env"}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Dengan Firebase Firestore, seluruh aksi penilaian dan presensi
              tersimpan secara instan (&lt;100ms) tanpa jeda reload antarmuka
              dan otomatis tersinkron ke semua perangkat petugas secara
              real-time.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 items-center justify-between p-3.5 bg-slate-50 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-700">
                <strong>Status Database:</strong>{" "}
                {isFirebaseConfigured ? (
                  <span className="text-emerald-700 font-semibold">
                    Tersambung ke Firestore. Real-time listener aktif.
                  </span>
                ) : (
                  <span className="text-amber-700 font-semibold">
                    Menggunakan Spreadsheet/Lokal. Masukkan kredensial Firebase
                    di .env untuk mengaktifkan.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                <button
                  type="button"
                  onClick={handleDownloadDatabaseBackup}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer w-full sm:w-auto"
                  title="Unduh seluruh koleksi data Firestore ke file JSON untuk backup offline"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>Cadangkan ke JSON</span>
                </button>

                <button
                  onClick={handleMigrateToFirebase}
                  disabled={isMigratingFirebase || !isFirebaseConfigured}
                  className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto"
                  title={
                    !isFirebaseConfigured
                      ? "Konfigurasikan Firebase di .env terlebih dahulu"
                      : "Salin seluruh data spreadsheet ke Firestore"
                  }
                >
                  <Flame
                    className={`w-4 h-4 ${isMigratingFirebase ? "animate-bounce" : ""}`}
                  />
                  <span>
                    {isMigratingFirebase
                      ? "Memigrasikan Data..."
                      : "⚡ Migrasi Spreadsheet (1-Click)"}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Card Sinkronisasi Penguji Otomatis dari Spreadsheet */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#1E3A8A]" />
                <h3 className="text-sm font-bold text-slate-900">
                  Sinkronisasi Petugas Penguji (Google Spreadsheet: web_penguji)
                </h3>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-100 text-[#1E3A8A] rounded flex items-center gap-1">
                Auto Sync Aktif
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Daftar penguji dan email resmi dimaintain langsung melalui Google
              Spreadsheet pada sheet{" "}
              <strong className="text-slate-800">web_penguji</strong>. Data
              penguji di Firestore otomatis disinkronkan saat dashboard dibuka,
              atau dapat disinkronkan secara manual melalui tombol di bawah:
            </p>

            <div className="flex flex-col sm:flex-row gap-3 items-center justify-between p-3.5 bg-slate-50 rounded-xl border border-slate-200">
              <div className="text-xs text-slate-700">
                <span>Total Penguji Terdaftar: </span>
                <strong className="text-blue-900 font-bold">
                  {pengujiList.length} Petugas
                </strong>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <a
                  href="https://docs.google.com/spreadsheets/d/1HWv5c9qK1VckVO533mFHrhGGNFFLtl8a0KKiIyTfxrk/edit#gid=819476442"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full sm:w-auto"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                  <span>Buka Sheet web_penguji</span>
                </a>

                <button
                  type="button"
                  onClick={handleSyncPengujiFromSheet}
                  disabled={isSyncingPenguji}
                  className="px-4 py-2 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm flex items-center justify-center gap-1.5 cursor-pointer w-full sm:w-auto"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncingPenguji ? "animate-spin" : ""}`}
                  />
                  <span>
                    {isSyncingPenguji
                      ? "Menyinkronkan..."
                      : "Sinkronkan Penguji"}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Card Arsitektur & Sinkronisasi Penguji */}
          <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 text-xs text-slate-600 space-y-2">
            <h4 className="font-bold text-slate-800 text-sm flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>
                Arsitektur Sistem: Full Firebase Firestore & Spreadsheet Sync
              </span>
            </h4>
            <p className="leading-relaxed">
              Seluruh operasi harian seperti input nilai penguji, presensi
              timekeeper, dan manajemen jadwal siswa kini berjalan 100% langsung
              di <strong>Firebase Cloud Firestore</strong> dengan kecepatan
              instan (&lt;100ms) dan sinkronisasi real-time tanpa jeda antrean.
            </p>
            <p className="leading-relaxed text-slate-500 text-[11px]">
              Google Spreadsheet difungsikan secara khusus sebagai master data
              untuk sheet{" "}
              <strong className="text-slate-700">web_penguji</strong> (daftar
              petugas penguji). Script lama (Code.gs) sudah tidak lagi menangani
              operasi tulis untuk menjamin integritas data dan mencegah konflik
              antar perangkat.
            </p>
          </div>
        </div>
      )}

      {/* TAB 7: CETAK RUANGAN */}
      {activeSubTab === "cetak" && (
        <div className="space-y-6">
          {/* Header Card Cetak Ruangan */}
          <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-5">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-[#D97706] flex items-center justify-center shrink-0 border border-amber-100 shadow-sm">
                  <Printer className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-extrabold text-slate-900">
                      Cetak Daftar Siswa per Ruangan
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-50 text-[#1E3A8A] rounded-full border border-blue-200">
                      Dokumen Pintu & Meja
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
                    Format cetak resmi berlogo AL-WILDAN 29 per lembar ruangan,
                    lengkap dengan jadwal peserta, penguji pos, dan timekeeper.
                  </p>
                </div>
              </div>

              {/* Tombol Cetak Massal */}
              <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                <button
                  type="button"
                  onClick={() => triggerPrint("siswa", null)}
                  disabled={siswaRoomGroups.length === 0}
                  className="flex-1 sm:flex-initial px-4 py-2.5 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap active:scale-[0.99]"
                  title="Cetak seluruh daftar ruang ujian siswa"
                >
                  <Printer className="w-4 h-4 text-[#D97706]" />
                  <span>Cetak Semua Ruang Ujian</span>
                  <span className="ml-0.5 px-2 py-0.5 bg-blue-800 text-[10px] rounded-full font-mono font-bold">
                    {siswaRoomGroups.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => triggerPrint("walmur", null)}
                  disabled={walmurRoomGroups.length === 0}
                  className="flex-1 sm:flex-initial px-4 py-2.5 bg-[#D97706] hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap active:scale-[0.99]"
                  title="Cetak seluruh daftar ruang wawancara orang tua"
                >
                  <Printer className="w-4 h-4 text-white" />
                  <span>Cetak Semua Ruang Wawancara</span>
                  <span className="ml-0.5 px-2 py-0.5 bg-amber-700 text-[10px] rounded-full font-mono font-bold">
                    {walmurRoomGroups.length}
                  </span>
                </button>
              </div>
            </div>

            {/* Bilah Kontrol & Filter Cetak */}
            <div className="pt-4 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Segmented Filter Pills */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start overflow-x-auto max-w-full">
                <button
                  type="button"
                  onClick={() => setCetakViewFilter("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                    cetakViewFilter === "all"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Semua ({siswaRoomGroups.length + walmurRoomGroups.length})
                </button>

                <button
                  type="button"
                  onClick={() => setCetakViewFilter("siswa")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    cetakViewFilter === "siswa"
                      ? "bg-[#1E3A8A] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>Ruang Siswa</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      cetakViewFilter === "siswa"
                        ? "bg-blue-800 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {siswaRoomGroups.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCetakViewFilter("walmur")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    cetakViewFilter === "walmur"
                      ? "bg-[#D97706] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>Ruang Wawancara</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      cetakViewFilter === "walmur"
                        ? "bg-amber-700 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {walmurRoomGroups.length}
                  </span>
                </button>
              </div>

              {/* Filter Tanggal & Input Search */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
                  <CalendarDays className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <select
                    value={cetakDateFilter}
                    onChange={(e) => setCetakDateFilter(e.target.value)}
                    className="bg-transparent py-1 pr-2 text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
                    title="Filter tanggal ujian ruangan"
                  >
                    <option value="">Tanggal: Semua</option>
                    {jadwalDateOptions.map((opt) => (
                      <option key={opt.date} value={opt.date}>
                        {formatTanggalUjian(opt.date)} ({opt.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={cetakSearch}
                    onChange={(e) => setCetakSearch(e.target.value)}
                    placeholder="Cari ruangan atau penguji..."
                    className="w-full pl-8 pr-7 py-1.5 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 transition-all placeholder:text-slate-400"
                  />
                  {cetakSearch && (
                    <button
                      type="button"
                      onClick={() => setCetakSearch("")}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                      title="Hapus pencarian"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {(cetakDateFilter ||
                  cetakSearch ||
                  cetakViewFilter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setCetakDateFilter("");
                      setCetakSearch("");
                      setCetakViewFilter("all");
                    }}
                    className="px-2.5 py-1.5 text-xs text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Reset filter cetak ruangan"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Daftar Ruangan */}
          <div className="space-y-6">
            {/* Bagian 1: Ruang Ujian Siswa */}
            {(cetakViewFilter === "all" || cetakViewFilter === "siswa") && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1E3A8A]"></span>
                    <span>
                      Ruang Ujian Siswa ({siswaRoomGroups.length} Ruangan)
                    </span>
                  </h4>
                  {cetakDateFilter && (
                    <span className="text-[11px] text-slate-500 font-medium">
                      Filter: {formatTanggalUjian(cetakDateFilter)}
                    </span>
                  )}
                </div>

                {siswaRoomGroups.length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 border border-dashed border-slate-300 text-center text-xs text-slate-500 space-y-1">
                    <p className="font-semibold text-slate-700">
                      Tidak ada ruangan ujian siswa yang cocok.
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Pastikan jadwal siswa telah memiliki nomor ruangan ujian.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {siswaRoomGroups.map((g) => (
                      <div
                        key={"s-" + g.room}
                        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          {/* Card Header */}
                          <div className="bg-[#1E3A8A] text-white px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-extrabold text-sm tracking-tight flex items-center gap-2">
                                <span>{g.room}</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-800 text-blue-100 rounded-full">
                                  {g.siswa.length} Siswa
                                </span>
                              </div>
                              <div className="text-[10px] text-blue-200 mt-0.5">
                                {formatTanggalUjian(g.date) ||
                                  "Tanggal tidak tercantum"}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => triggerPrint("siswa", g.room)}
                              className="px-3 py-1.5 bg-white text-[#1E3A8A] hover:bg-blue-50 font-bold text-xs rounded-xl transition-all shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95"
                              title={`Cetak lembar ${g.room}`}
                            >
                              <Printer className="w-3.5 h-3.5 text-[#D97706]" />
                              <span>Cetak</span>
                            </button>
                          </div>

                          {/* Tabel Siswa di Ruangan (ID Siswa di Kolom 2, Nama Siswa di Kolom 3) */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9px] tracking-wider border-b border-slate-200">
                                <tr>
                                  <th className="p-2 w-8 text-center">No</th>
                                  <th className="p-2 w-24">ID Siswa</th>
                                  <th className="p-2">Nama Siswa</th>
                                  <th className="p-2">Kelas</th>
                                  <th className="p-2">Gender</th>
                                  <th className="p-2">Waktu</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {printRoomRows(g.siswa, "siswa")}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Petugas Ruangan Footer */}
                        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">
                              Penguji Al-Qur'an / Bahasa Arab:
                            </span>
                            <strong className="text-slate-900">
                              {g.siswa[0]?.penguji_alq_arab || "-"}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">
                              Penguji Calistung / English:
                            </span>
                            <strong className="text-slate-900">
                              {g.siswa[0]?.penguji_catung_eng || "-"}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">
                              Timekeeper Siswa:
                            </span>
                            <strong className="text-[#1E3A8A]">
                              {g.siswa[0]?.timekeeper_siswa || "-"}
                            </strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Bagian 2: Ruang Wawancara Orang Tua */}
            {(cetakViewFilter === "all" || cetakViewFilter === "walmur") && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]"></span>
                    <span>
                      Ruang Wawancara Orang Tua ({walmurRoomGroups.length}{" "}
                      Ruangan)
                    </span>
                  </h4>
                  {cetakDateFilter && (
                    <span className="text-[11px] text-slate-500 font-medium">
                      Filter: {formatTanggalUjian(cetakDateFilter)}
                    </span>
                  )}
                </div>

                {walmurRoomGroups.length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 border border-dashed border-slate-300 text-center text-xs text-slate-500 space-y-1">
                    <p className="font-semibold text-slate-700">
                      Tidak ada ruang wawancara orang tua yang cocok.
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Pastikan jadwal peserta telah memiliki ruangan wawancara
                      wali.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {walmurRoomGroups.map((g) => (
                      <div
                        key={"w-" + g.room}
                        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          {/* Card Header */}
                          <div className="bg-[#D97706] text-white px-4 py-3 flex items-center justify-between">
                            <div>
                              <div className="font-extrabold text-sm tracking-tight flex items-center gap-2">
                                <span>{g.room}</span>
                                <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-700 text-amber-100 rounded-full">
                                  {g.siswa.length} Peserta
                                </span>
                              </div>
                              <div className="text-[10px] text-amber-100 mt-0.5">
                                {formatTanggalUjian(g.date) ||
                                  "Tanggal tidak tercantum"}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => triggerPrint("walmur", g.room)}
                              className="px-3 py-1.5 bg-white text-[#D97706] hover:bg-amber-50 font-bold text-xs rounded-xl transition-all shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95"
                              title={`Cetak lembar ${g.room}`}
                            >
                              <Printer className="w-3.5 h-3.5 text-[#D97706]" />
                              <span>Cetak</span>
                            </button>
                          </div>

                          {/* Tabel Siswa di Ruangan Wawancara */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9px] tracking-wider border-b border-slate-200">
                                <tr>
                                  <th className="p-2 w-8 text-center">No</th>
                                  <th className="p-2 w-24">ID Siswa</th>
                                  <th className="p-2">Nama Siswa</th>
                                  <th className="p-2">Kelas</th>
                                  <th className="p-2">Gender</th>
                                  <th className="p-2">Waktu</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {printRoomRows(g.siswa, "walmur")}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Petugas Wawancara Footer */}
                        <div className="px-4 py-3 bg-amber-50/40 border-t border-amber-100 text-[11px] text-slate-600 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">
                              Pewawancara Orang Tua:
                            </span>
                            <strong className="text-slate-900">
                              {g.siswa[0]?.interview_walmur || "-"}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">
                              Timekeeper Orang Tua:
                            </span>
                            <strong className="text-[#D97706]">
                              {g.siswa[0]?.timekeeper_walmur || "-"}
                            </strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRINT LAYER */}
      <div id="print-area">
        {printTarget?.group === "siswa" && renderPrintBlocks("siswa")}
        {printTarget?.group === "walmur" && renderPrintBlocks("walmur")}
      </div>

      {/* MODAL: Tambah/Edit Siswa Jadwal */}
      {isStudentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 my-8">
            <div className="bg-[#1E3A8A] text-white p-5 flex items-center justify-between border-b-4 border-[#D97706]">
              <h3 className="font-extrabold text-base">
                {isEditMode
                  ? "Edit Data Calon Siswa"
                  : "Tambah Calon Siswa Baru"}
              </h3>
              <button
                onClick={() => setIsStudentModalOpen(false)}
                className="p-1 text-blue-200 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveStudent}
              className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs text-slate-700"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    ID Siswa / NIS
                  </label>
                  <input
                    type="text"
                    value={studentFormData.id}
                    disabled={isEditMode}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        id: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:bg-white focus:outline-none"
                    placeholder="Contoh: 27282901001"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Nama Lengkap Siswa
                  </label>
                  <input
                    type="text"
                    value={studentFormData.nama_siswa}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        nama_siswa: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:bg-white focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Unit & Kelas
                  </label>
                  <select
                    value={studentFormData.kelas}
                    onChange={(e) => {
                      setStudentFormData({
                        ...studentFormData,
                        kelas: e.target.value,
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                    required
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {studentFormData.kelas &&
                      !STUDENT_CLASS_OPTIONS.some(
                        (option) => option.value === studentFormData.kelas,
                      ) && (
                        <option value={studentFormData.kelas}>
                          {studentFormData.kelas}
                        </option>
                      )}
                    {STUDENT_CLASS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Gelombang
                  </label>
                  <input
                    type="text"
                    list="gelombang-options-list"
                    value={studentFormData.gelombang || ""}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        gelombang: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:bg-white focus:outline-none"
                    placeholder="Contoh: Gel. 1 2027/2028"
                  />
                  <datalist id="gelombang-options-list">
                    {Array.from(
                      new Set(
                        jadwalList
                          .map((s) => (s.gelombang || "").trim())
                          .filter(Boolean),
                      ),
                    ).map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Status Jadwal / Pendaftaran
                  </label>
                  <select
                    value={studentFormData.status || "Aktif"}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        status: e.target.value as SiswaJadwal["status"],
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:bg-white focus:outline-none"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Reschedule">Reschedule</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Batal Daftar">Batal Daftar</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Jenis Kelamin
                  </label>
                  <select
                    value={studentFormData.gender}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        gender: e.target.value as "L" | "P" | "",
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                    required
                  >
                    <option value="">-- Pilih Jenis Kelamin --</option>
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Ruangan Ujian Siswa
                  </label>
                  <input
                    type="text"
                    value={studentFormData.ruangan_siswa}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        ruangan_siswa: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Penguji Pos Qur'an & Arab
                  </label>
                  <select
                    value={studentFormData.penguji_alq_arab}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        penguji_alq_arab: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                  >
                    <option value="">-- Pilih Penguji --</option>
                    {pengujiList.map((p) => (
                      <option key={`alq-${p.email_penguji}`} value={p.penguji}>
                        {p.penguji}
                      </option>
                    ))}
                    {studentFormData.penguji_alq_arab &&
                      !pengujiList.some(
                        (p) => p.penguji === studentFormData.penguji_alq_arab,
                      ) && (
                        <option value={studentFormData.penguji_alq_arab}>
                          {studentFormData.penguji_alq_arab}
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Penguji Pos Catung / Eng
                  </label>
                  <select
                    value={studentFormData.penguji_catung_eng}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        penguji_catung_eng: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                  >
                    <option value="">-- Pilih Penguji --</option>
                    {pengujiList.map((p) => (
                      <option
                        key={`catung-${p.email_penguji}`}
                        value={p.penguji}
                      >
                        {p.penguji}
                      </option>
                    ))}
                    {studentFormData.penguji_catung_eng &&
                      !pengujiList.some(
                        (p) => p.penguji === studentFormData.penguji_catung_eng,
                      ) && (
                        <option value={studentFormData.penguji_catung_eng}>
                          {studentFormData.penguji_catung_eng}
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Pewawancara Orang Tua
                  </label>
                  <select
                    value={studentFormData.interview_walmur}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        interview_walmur: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                  >
                    <option value="">-- Pilih Pewawancara --</option>
                    {pengujiList.map((p) => (
                      <option
                        key={`interview-${p.email_penguji}`}
                        value={p.penguji}
                      >
                        {p.penguji}
                      </option>
                    ))}
                    {studentFormData.interview_walmur &&
                      !pengujiList.some(
                        (p) => p.penguji === studentFormData.interview_walmur,
                      ) && (
                        <option value={studentFormData.interview_walmur}>
                          {studentFormData.interview_walmur}
                        </option>
                      )}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Ruangan Wawancara Orang Tua
                  </label>
                  <input
                    type="text"
                    value={studentFormData.ruangan_walmur}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        ruangan_walmur: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Hari & Tanggal Ujian
                  </label>
                  <input
                    type="date"
                    value={toISODate(studentFormData.hari_tanggal)}
                    onChange={(e) =>
                      setStudentFormData({
                        ...studentFormData,
                        hari_tanggal: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                    required
                  />
                  <p className="mt-1.5 text-[10px] text-slate-500 flex items-center gap-1.5">
                    {getModeUjianForDate(
                      sesiUjianList,
                      studentFormData.hari_tanggal,
                    ) === "Online" ? (
                      <Wifi className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <WifiOff className="w-3 h-3 text-slate-400" />
                    )}
                    Mode sesi:{" "}
                    <strong>
                      {getModeUjianForDate(
                        sesiUjianList,
                        studentFormData.hari_tanggal,
                      )}
                    </strong>
                    <span className="text-slate-400">
                      (diatur lewat panel Mode Ujian per Tanggal)
                    </span>
                  </p>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Waktu Ujian Qur'an / Arab
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_alq_arab.start}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_alq_arab",
                          "start",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam mulai ujian Qur'an / Arab"
                    />
                    <span className="text-slate-400 font-bold">-</span>
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_alq_arab.end}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_alq_arab",
                          "end",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam selesai ujian Qur'an / Arab"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Waktu Ujian Catung / English
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_catung_eng.start}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_catung_eng",
                          "start",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam mulai ujian Catung / English"
                    />
                    <span className="text-slate-400 font-bold">-</span>
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_catung_eng.end}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_catung_eng",
                          "end",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam selesai ujian Catung / English"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Waktu Wawancara Orang Tua
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_interview.start}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_interview",
                          "start",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam mulai wawancara orang tua"
                    />
                    <span className="text-slate-400 font-bold">-</span>
                    <input
                      type="time"
                      step={300}
                      value={studentTimeInputs.waktu_interview.end}
                      onChange={(e) =>
                        handleTimeInputChange(
                          "waktu_interview",
                          "end",
                          e.target.value,
                        )
                      }
                      className="w-full min-w-0 px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                      aria-label="Jam selesai wawancara orang tua"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-800 block mb-1">
                    Waktu Ujian Keseluruhan (Otomatis)
                  </label>
                  <input
                    type="text"
                    value={studentFormData.waktu_all}
                    readOnly
                    className="w-full px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-[#1E3A8A] font-mono font-bold focus:outline-none"
                    placeholder="Otomatis dari tiga waktu ujian"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Diambil dari jam paling awal sampai paling akhir.
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsStudentModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#1E3A8A] hover:bg-blue-900 text-white font-bold rounded-xl shadow cursor-pointer"
                >
                  {isEditMode ? "Simpan Perubahan" : "Tambahkan Siswa"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Bulk Import Jadwal CSV / Excel */}
      {isBulkImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 my-8">
            <div className="bg-[#1E3A8A] text-white p-5 flex items-center justify-between border-b-4 border-[#D97706]">
              <div className="flex items-center gap-2">
                <Upload className="w-5 h-5 text-amber-400" />
                <h3 className="font-extrabold text-base">
                  Bulk Import Data Jadwal Siswa
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkImportOpen(false)}
                className="p-1 text-blue-200 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs text-slate-700">
              {/* Petunjuk & Download Template */}
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-bold text-amber-950 flex items-center gap-1.5">
                    💡 Panduan Format CSV / Excel:
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="px-3 py-1.5 bg-white hover:bg-amber-100 text-[#1E3A8A] font-bold text-xs rounded-lg border border-amber-300 shadow-sm flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <FileDown className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Unduh Template CSV</span>
                  </button>
                </div>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Unggah file berformat <strong>.csv</strong> /{" "}
                  <strong>.xlsx</strong> atau tempelkan{" "}
                  <strong>link Google Spreadsheet</strong>. Jika kolom{" "}
                  <code className="bg-amber-100 px-1 rounded font-bold font-mono">
                    id
                  </code>{" "}
                  (NIS) sudah ada di database, sistem akan menampilkan{" "}
                  <strong>konfirmasi terlebih dahulu</strong> (pilih timpa data
                  lama atau lewati yang sama).
                </p>
              </div>

              {/* Pilih Sumber Data: File vs Link Spreadsheet */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setBulkImportMode("file");
                      setBulkParsedData([]);
                      setBulkParseErrors([]);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      bulkImportMode === "file"
                        ? "bg-white text-[#1E3A8A] shadow-sm border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload File CSV / Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkImportMode("url");
                      setBulkImportFile(null);
                      setBulkParsedData([]);
                      setBulkParseErrors([]);
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      bulkImportMode === "url"
                        ? "bg-white text-[#1E3A8A] shadow-sm border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Link Spreadsheet</span>
                  </button>
                </div>

                {bulkImportMode === "file" ? (
                  <div>
                    <label className="font-bold text-slate-800 block mb-2">
                      Pilih File CSV / Excel:
                    </label>
                    <input
                      type="file"
                      accept=".csv, .xlsx, .xls"
                      onChange={handleSelectBulkFile}
                      className="w-full text-xs text-slate-500 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-[#1E3A8A] file:text-white hover:file:bg-blue-900 cursor-pointer border border-slate-200 rounded-xl p-2 bg-slate-50"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="font-bold text-slate-800 block">
                      Link Google Spreadsheet / URL CSV:
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={bulkImportUrl}
                        onChange={(e) => setBulkImportUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleFetchBulkUrl();
                          }
                        }}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="flex-1 px-3 py-2.5 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/30 focus:border-[#1E3A8A]"
                      />
                      <button
                        type="button"
                        onClick={handleFetchBulkUrl}
                        disabled={isFetchingBulkUrl || !bulkImportUrl.trim()}
                        className="px-4 py-2.5 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isFetchingBulkUrl ? "animate-spin" : ""}`}
                        />
                        <span>{isFetchingBulkUrl ? "Memuat..." : "Muat Data"}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Pastikan akses berbagi Google Spreadsheet diatur ke{" "}
                      <strong>Siapa saja yang memiliki link</strong> (Anyone with
                      the link can view) atau gunakan link CSV/XLSX langsung.
                    </p>
                  </div>
                )}
              </div>

              {/* Preview Hasil Parsing */}
              {bulkParsedData.length > 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                      <span className="block text-[10px] text-blue-700 uppercase font-bold">
                        Total Terbaca
                      </span>
                      <strong className="text-base text-blue-900">
                        {bulkParsedData.length}
                      </strong>
                    </div>
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                      <span className="block text-[10px] text-emerald-700 uppercase font-bold">
                        Data Baru
                      </span>
                      <strong className="text-base text-emerald-900">
                        {bulkNewRows.length}
                      </strong>
                    </div>
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                      <span className="block text-[10px] text-amber-700 uppercase font-bold">
                        ID / NIS Sama
                      </span>
                      <strong className="text-base text-amber-900">
                        {bulkOverlapCount}
                      </strong>
                    </div>
                  </div>

                  {bulkOverlapCount > 0 && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-50/70 border border-amber-200 rounded-xl">
                      <span className="text-[11px] text-amber-900 font-semibold">
                        Ditemukan <strong>{bulkOverlapCount}</strong> ID / NIS
                        yang sudah terdaftar di database.
                      </span>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-950 cursor-pointer select-none shrink-0">
                        <input
                          type="checkbox"
                          checked={showOnlyBulkDuplicates}
                          onChange={(e) =>
                            setShowOnlyBulkDuplicates(e.target.checked)
                          }
                          className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>Hanya tampilkan duplikat</span>
                      </label>
                    </div>
                  )}

                  {/* Sample Preview Table */}
                  {(() => {
                    const previewSource = showOnlyBulkDuplicates
                      ? bulkDuplicateRows
                      : bulkParsedData;
                    const previewRows = previewSource.slice(0, 10);
                    return (
                      <>
                        <div className="border border-slate-200 rounded-xl overflow-x-auto overflow-y-auto max-h-48">
                          <table className="w-full text-left text-[11px] min-w-max">
                            <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 z-10">
                              <tr>
                                <th className="p-2 whitespace-nowrap">ID / NIS</th>
                                <th className="p-2 whitespace-nowrap">Nama Siswa</th>
                                <th className="p-2 whitespace-nowrap">Waktu Total (All)</th>
                                <th className="p-2 whitespace-nowrap">Waktu Al-Qur'an &amp; Arab</th>
                                <th className="p-2 whitespace-nowrap">Waktu Calistung &amp; Eng</th>
                                <th className="p-2 whitespace-nowrap">Waktu Interview</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {previewRows.map((row, idx) => {
                                const isDup = existingIdMap.has(
                                  String(row.id).trim().toUpperCase(),
                                );
                                return (
                                  <tr
                                    key={`${row.id}-${idx}`}
                                    className={
                                      isDup
                                        ? "bg-amber-50/80 hover:bg-amber-100/70"
                                        : "hover:bg-slate-50"
                                    }
                                  >
                                    <td className="p-2 font-mono font-bold text-slate-800 whitespace-nowrap">
                                      <span>{row.id}</span>
                                      {isDup && (
                                        <span className="ml-1.5 px-1.5 py-0.5 text-[9px] font-extrabold bg-amber-200 text-amber-950 rounded">
                                          Duplikat
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-2 font-semibold text-slate-900 whitespace-nowrap">
                                      {row.nama_siswa}
                                    </td>
                                    <td className="p-2 font-mono font-bold text-[#1E3A8A] whitespace-nowrap">
                                      {row.waktu_all || "-"}
                                    </td>
                                    <td className="p-2 font-mono text-slate-700 whitespace-nowrap">
                                      {row.waktu_alq_arab || "-"}
                                    </td>
                                    <td className="p-2 font-mono text-slate-700 whitespace-nowrap">
                                      {row.waktu_catung_eng || "-"}
                                    </td>
                                    <td className="p-2 font-mono text-slate-700 whitespace-nowrap">
                                      {row.waktu_interview || "-"}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {previewSource.length > 10 && (
                          <p className="text-[10px] text-slate-500 italic text-right">
                            * Menampilkan 10 dari {previewSource.length} calon
                            siswa
                            {showOnlyBulkDuplicates ? " duplikat" : " yang siap diimpor"}.
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}

              {/* Error messages if any */}
              {bulkParseErrors.length > 0 && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 space-y-1">
                  <span className="font-bold block">
                    Peringatan Baris Dilewati:
                  </span>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] max-h-24 overflow-y-auto">
                    {bulkParseErrors.slice(0, 5).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                    {bulkParseErrors.length > 5 && (
                      <li>
                        ...dan {bulkParseErrors.length - 5} baris lainnya.
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(false)}
                  disabled={isImporting}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmBulkImport}
                  disabled={isImporting || bulkParsedData.length === 0}
                  className="px-5 py-2 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-50 text-white font-bold rounded-xl shadow flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-amber-400" />
                  <span>
                    {isImporting
                      ? "Menyimpan ke Database..."
                      : `Proses Impor ${bulkParsedData.length} Siswa`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Tambah/Atur Tanggal Ujian */}
      {isSessionDateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="bg-[#1E3A8A] text-white p-5 flex items-start justify-between border-b-4 border-[#D97706]">
              <div>
                <h3 className="font-extrabold text-base">
                  Tambah / Atur Tanggal Ujian
                </h3>
                <p className="text-[11px] text-blue-200 mt-0.5">
                  Tanggal tanpa siswa tetap bisa disiapkan lebih awal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSessionDateModalOpen(false)}
                className="p-1 text-blue-200 hover:text-white"
                title="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSessionDate}
              className="p-6 space-y-4 text-xs text-slate-700"
            >
              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  Tanggal Ujian
                </label>
                <input
                  type="date"
                  value={sessionDateForm.date}
                  onChange={(e) => handleSessionDateChange(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]"
                  required
                />
                {sessionDateForm.date && (
                  <p className="mt-1.5 text-[10px] text-slate-500">
                    {formatTanggalUjian(sessionDateForm.date)}
                  </p>
                )}
              </div>

              <div>
                <label className="font-bold text-slate-800 block mb-1">
                  Mode Ujian
                </label>
                <select
                  value={sessionDateForm.mode}
                  onChange={(e) =>
                    setSessionDateForm({
                      ...sessionDateForm,
                      mode: e.target.value as ModeUjian,
                    })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                >
                  <option value="Offline">Offline</option>
                  <option value="Online">Online</option>
                </select>
                <p className="mt-1.5 text-[10px] text-slate-500">
                  Jika tanggal sudah ada, mode pada tanggal tersebut akan
                  diperbarui.
                </p>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsSessionDateModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#1E3A8A] hover:bg-blue-900 text-white font-bold rounded-xl shadow cursor-pointer"
                >
                  Simpan Tanggal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDialog && (
        <ConfirmDialog
          isOpen
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          variant={confirmDialog.variant}
          onCancel={() => setConfirmDialog(null)}
          onConfirm={() => {
            const action = confirmDialog.onConfirm;
            setConfirmDialog(null);
            action();
          }}
        />
      )}

      {/* MODAL: Konfirmasi Duplikat ID / NIS (Tambah Siswa 1 per 1) */}
      {duplicateStudentConfirm && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDuplicateStudentConfirm(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="p-5 flex items-start gap-3.5 border-b border-slate-200 bg-amber-50/70">
              <div className="shrink-0 w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900">
                  ID Siswa / NIS Sudah Terdaftar
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  ID / NIS{" "}
                  <span className="font-mono font-bold text-slate-900 bg-amber-100 px-1.5 py-0.5 rounded">
                    {duplicateStudentConfirm.incoming.id}
                  </span>{" "}
                  sudah ada di database. Apakah Anda ingin menimpa data lama
                  dengan data baru ini?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateStudentConfirm(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md cursor-pointer"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                  Data Lama (Tersimpan)
                </span>
                <p className="font-bold text-slate-900 truncate">
                  {duplicateStudentConfirm.existing.nama_siswa}
                </p>
                <p className="text-slate-600">
                  Kelas: <strong>{duplicateStudentConfirm.existing.kelas}</strong>
                </p>
                <p className="text-slate-600">
                  Tgl Ujian:{" "}
                  <strong>{duplicateStudentConfirm.existing.hari_tanggal}</strong>
                </p>
                <p className="text-slate-600 truncate">
                  Gelombang:{" "}
                  <strong>
                    {duplicateStudentConfirm.existing.gelombang || "-"}
                  </strong>
                </p>
              </div>

              <div className="p-3 rounded-xl border border-amber-300 bg-amber-50/50 space-y-1.5">
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wide text-amber-800">
                  Data Baru (Akan Disimpan)
                </span>
                <p className="font-bold text-slate-900 truncate">
                  {duplicateStudentConfirm.incoming.nama_siswa}
                </p>
                <p className="text-slate-600">
                  Kelas: <strong>{duplicateStudentConfirm.incoming.kelas}</strong>
                </p>
                <p className="text-slate-600">
                  Tgl Ujian:{" "}
                  <strong>{duplicateStudentConfirm.incoming.hari_tanggal}</strong>
                </p>
                <p className="text-slate-600 truncate">
                  Gelombang:{" "}
                  <strong>
                    {duplicateStudentConfirm.incoming.gelombang || "-"}
                  </strong>
                </p>
              </div>
            </div>

            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDuplicateStudentConfirm(null)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs rounded-xl cursor-pointer"
              >
                Batal / Ubah ID
              </button>
              <button
                type="button"
                onClick={handleConfirmOverwriteStudent}
                className="px-4 py-2 bg-[#D97706] hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow cursor-pointer"
              >
                Timpa Data Lama
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Konfirmasi Duplikat ID / NIS (Bulk Import) */}
      {isBulkDuplicateConfirmOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !isImporting) {
              setIsBulkDuplicateConfirmOpen(false);
            }
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="p-5 flex items-start gap-3.5 border-b border-slate-200 bg-amber-50/70">
              <div className="shrink-0 w-10 h-10 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-extrabold text-slate-900">
                  Ditemukan ID Siswa / NIS yang Sama
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Dari total <strong>{bulkParsedData.length}</strong> data di
                  file, terdapat <strong>{bulkDuplicateRows.length}</strong> ID
                  / NIS yang sudah terdaftar di database. Pilih tindakan yang
                  diinginkan:
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setIsBulkDuplicateConfirmOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md cursor-pointer disabled:opacity-50"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <span className="block text-[10px] font-bold text-emerald-700 uppercase">
                    Data Baru
                  </span>
                  <strong className="text-base text-emerald-900">
                    {bulkNewRows.length}
                  </strong>
                </div>
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl">
                  <span className="block text-[10px] font-bold text-amber-800 uppercase">
                    ID / NIS Duplikat
                  </span>
                  <strong className="text-base text-amber-950">
                    {bulkDuplicateRows.length}
                  </strong>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-700 flex items-center justify-between">
                  <span>Daftar ID / NIS yang Bentrok</span>
                  <span className="text-[10px] font-medium text-slate-500">
                    Klik baris untuk melihat detail perbedaan
                  </span>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {bulkDuplicateRows.map((row, idx) => {
                    const rowKey = `${String(row.id).trim().toUpperCase()}-${idx}`;
                    const existing = existingIdMap.get(
                      String(row.id).trim().toUpperCase(),
                    );
                    const diffs = getSiswaFieldDiffs(existing, row);
                    const isExpanded = !!expandedConflictKeys[rowKey];

                    return (
                      <div key={rowKey} className="bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedConflictKeys((prev) => ({
                              ...prev,
                              [rowKey]: !prev[rowKey],
                            }))
                          }
                          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-[11px] hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span className="font-mono font-bold text-slate-900 shrink-0">
                              {row.id}
                            </span>
                            <span className="font-semibold text-slate-800 truncate">
                              {row.nama_siswa}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              diffs.length > 0
                                ? "bg-amber-100 text-amber-900 border border-amber-200"
                                : "bg-slate-100 text-slate-600 border border-slate-200"
                            }`}
                          >
                            {diffs.length > 0
                              ? `${diffs.length} field berbeda`
                              : "Tidak ada perbedaan"}
                          </span>
                        </button>

                        {isExpanded && (
                          <div className="px-3 pb-3 pt-1 bg-slate-50/70 border-t border-slate-100">
                            {diffs.length === 0 ? (
                              <p className="text-[11px] text-slate-600 italic py-1.5 px-2 bg-white rounded-lg border border-slate-200">
                                Tidak ada perbedaan antara data baru dan data lama.
                              </p>
                            ) : (
                              <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
                                <table className="w-full text-left text-[10px]">
                                  <thead className="bg-slate-100 text-slate-600 font-bold">
                                    <tr>
                                      <th className="px-2.5 py-1.5">Field</th>
                                      <th className="px-2.5 py-1.5">Data Lama</th>
                                      <th className="px-2.5 py-1.5">Data Baru</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {diffs.map((diff) => (
                                      <tr key={diff.key}>
                                        <td className="px-2.5 py-1.5 font-semibold text-slate-800 whitespace-nowrap">
                                          {diff.label}
                                        </td>
                                        <td className="px-2.5 py-1.5 text-rose-700 bg-rose-50/40 break-words max-w-[160px]">
                                          {diff.oldVal}
                                        </td>
                                        <td className="px-2.5 py-1.5 text-emerald-700 bg-emerald-50/40 font-medium break-words max-w-[160px]">
                                          {diff.newVal}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setIsBulkDuplicateConfirmOpen(false)}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs rounded-xl cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isImporting || bulkNewRows.length === 0}
                onClick={() => executeBulkImport(bulkNewRows, "skip")}
                className="px-4 py-2 bg-[#1E3A8A] hover:bg-blue-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow cursor-pointer"
              >
                Lewati yang Sama ({bulkNewRows.length} Baru)
              </button>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => executeBulkImport(bulkParsedData, "overwrite")}
                className="px-4 py-2 bg-[#D97706] hover:bg-amber-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow cursor-pointer"
              >
                Timpa Data Lama ({bulkParsedData.length} Total)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin View Grade Modal */}
      {viewingGradeRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200 my-8">
            <div className="bg-[#1E3A8A] text-white p-5 flex items-start justify-between border-b-4 border-[#D97706]">
              <div>
                <h3 className="font-bold text-lg">Detail Hasil Penilaian</h3>
                <p className="text-xs text-blue-100 mt-1">
                  Rekapitulasi nilai siswa
                </p>
              </div>
              <button
                onClick={() => setViewingGradeRecord(null)}
                className="p-1.5 hover:bg-white/10 rounded-lg"
                title="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Nama Siswa
                  </p>
                  <p className="text-sm font-bold text-slate-800">
                    {viewingGradeRecord.nama_siswa}
                  </p>
                  <p className="text-xs font-mono text-[#1E3A8A]">
                    {viewingGradeRecord.id_siswa}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Kelas
                  </p>
                  <p className="text-sm font-bold text-slate-800">
                    {getStudentKelas(viewingGradeRecord.id_siswa)}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Kategori Ujian
                  </p>
                  <p className="text-sm font-bold text-slate-800">
                    {viewingGradeRecord.kategori_ujian}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Skor Akhir
                  </p>
                  <p className="text-sm font-bold font-mono text-emerald-700">
                    {viewingGradeRecord.skor_akhir_rata2.toFixed(2)}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Penguji
                  </p>
                  <p className="text-sm font-bold text-slate-800">
                    {viewingGradeRecord.nama_penguji}
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Waktu Input
                  </p>
                  <p className="text-sm font-semibold text-slate-800">
                    {formatWaktuInput(viewingGradeRecord.timestamp)}
                  </p>
                </div>
              </div>

              {needsAsesmenPsikologi(viewingGradeRecord) && (
                <div className="flex items-start gap-2.5 p-3.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <p className="font-black uppercase tracking-wider text-rose-700">
                      Perhatian Admin (SK Penerimaan)
                    </p>
                    <p className="font-semibold">
                      Diperlukan asesmen psikologi lanjutan untuk mendapatkan SK penerimaan.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                  Rincian Skor & Catatan
                </h4>
                {buildGradeDetailRows(viewingGradeRecord.detail_skor_json)
                  .length === 0 ? (
                  <p className="text-xs text-slate-400 italic">
                    Tidak ada rincian skor.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {buildGradeDetailRows(
                      viewingGradeRecord.detail_skor_json,
                    ).map((row) => (
                      <div
                        key={row.key}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs font-semibold text-slate-700">
                            {row.label}
                          </span>
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-900 font-bold font-mono text-xs rounded">
                            {row.score}
                          </span>
                        </div>
                        {row.note && (
                          <p className="mt-1.5 text-xs text-slate-500 italic">
                            <span className="font-semibold not-italic text-slate-600">
                              Catatan:{" "}
                            </span>
                            {row.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {needsAsesmenPsikologi(viewingGradeRecord) && (
                <div className="flex items-start gap-2.5 p-3.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-900">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <p className="font-black uppercase tracking-wider text-rose-700">
                      Perhatian Admin (SK Penerimaan)
                    </p>
                    <p className="font-semibold">
                      Diperlukan asesmen psikologi lanjutan untuk mendapatkan SK penerimaan.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                  Catatan Umum
                </h4>
                <p className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-xl p-3 whitespace-pre-line">
                  {viewingGradeRecord.catatan_umum ||
                    viewingGradeRecord.detail_skor_json?.catatan ||
                    "-"}
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => handleCopyExamResult(viewingGradeRecord)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> Salin ke Clipboard
              </button>
              <button
                onClick={() => {
                  const record = viewingGradeRecord;
                  setViewingGradeRecord(null);
                  openEditGrade(record);
                }}
                className="px-4 py-2 bg-[#D97706] hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow flex items-center gap-1.5"
              >
                <Edit className="w-3.5 h-3.5" /> Edit Nilai
              </button>
              <button
                onClick={() => setViewingGradeRecord(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Grade Edit Modal */}
      {isGradeModalOpen && editingGradeStudent && (
        <RubrikModal
          isOpen={isGradeModalOpen}
          siswa={editingGradeStudent}
          kategori={editingGradeKategori}
          existingNilai={nilaiList.find(
            (n) =>
              n.id_siswa.toUpperCase() ===
                editingGradeStudent.id.toUpperCase() &&
              n.kategori_ujian === editingGradeKategori,
          )}
          session={session}
          onClose={() => setIsGradeModalOpen(false)}
          onGradeSaved={() => {
            setIsGradeModalOpen(false);
            onDataChanged();
          }}
          showToast={showToast}
        />
      )}
    </div>
  );
};

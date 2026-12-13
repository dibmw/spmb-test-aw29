import React, { Component, useState, useEffect, useRef } from 'react';
import { Navbar } from './components/Navbar';
import { LandingPage } from './components/LandingPage';
import { TimekeeperDashboard } from './components/TimekeeperDashboard';
import { PengujiDashboard } from './components/PengujiDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { LoginModal } from './components/LoginModal';
import { StudentCardModal } from './components/StudentCardModal';
import { ToastContainer, ToastMessage } from './components/Toast';
import { apiService } from './services/apiService';
import { 
  isFirebaseConfigured, 
  subscribeToJadwal, 
  subscribeToPresensi, 
  subscribeToNilai, 
  subscribeToSesiUjian,
  subscribeToPenguji
} from './services/firebase';
import { SiswaJadwal, PresensiRecord, NilaiRecord, UserSession, Role, SesiUjian } from './types/spmb';
import { MapPin, ShieldCheck, MessageCircle, ExternalLink } from 'lucide-react';

class ErrorBoundary extends (Component as any) {
  constructor(props: any) {
    super(props);
    (this as any).state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: any) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }
  render() {
    if ((this as any).state.hasError) {
      return (
        <div className="p-8 max-w-xl mx-auto my-12 bg-white border border-rose-200 rounded-2xl shadow-lg text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center font-bold text-xl">!</div>
          <h2 className="text-lg font-bold text-slate-800">Terjadi Kendala Memuat Tampilan</h2>
          <p className="text-xs text-slate-600 font-mono bg-slate-50 p-3 rounded-xl border border-slate-200 text-left overflow-auto">
            {(this as any).state.error?.message || 'Unknown error'}
          </p>
          <button
            onClick={() => {
              window.location.reload();
            }}
            className="px-4 py-2 bg-[#1E3A8A] text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            Muat Ulang Halaman
          </button>
        </div>
      );
    }
    return (this as any).props.children;
  }
}

export default function App() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [currentTab, setCurrentTab] = useState<string>('landing');
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  
  // Data states
  const [jadwalList, setJadwalList] = useState<SiswaJadwal[]>([]);
  const [presensiList, setPresensiList] = useState<PresensiRecord[]>([]);
  const [nilaiList, setNilaiList] = useState<NilaiRecord[]>([]);
  const [sesiUjianList, setSesiUjianList] = useState<SesiUjian[]>([]);
  const syncInFlight = useRef(false);

  // Student Card Modal State
  const [selectedStudentForCard, setSelectedStudentForCard] = useState<SiswaJadwal | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (title: string, message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now().toString() + Math.random().toString().slice(2, 6);
    setToasts(prev => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4500);
  };

  const handleDismissToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Reload data from service
  const refreshData = () => {
    setJadwalList(apiService.getJadwalList());
    setPresensiList(apiService.getPresensiList());
    setNilaiList(session ? apiService.getNilaiList() : []);
    setSesiUjianList(apiService.getSesiUjianList());
  };

  useEffect(() => {
    const existingSession = apiService.getCurrentSession();
    if (existingSession) {
      setSession(existingSession);
      setNilaiList(apiService.getNilaiList());
      // Route back to the appropriate dashboard after a page refresh
      if (existingSession.activeRole === 'ADMIN') {
        setCurrentTab('admin');
      } else if (existingSession.activeRole === 'TIMEKEEPER') {
        setCurrentTab('timekeeper');
      } else if (existingSession.activeRole === 'PENGUJI') {
        setCurrentTab('penguji');
      }
    } else {
      setNilaiList([]);
    }
    setJadwalList(apiService.getJadwalList());
    setPresensiList(apiService.getPresensiList());
    setSesiUjianList(apiService.getSesiUjianList());

    if (isFirebaseConfigured) {
      // Real-time Firestore Listeners (Publik hanya menerima jadwal Aktif, Presensi, Sesi)
      const unsubJadwal = subscribeToJadwal((data) => {
        if (data.length > 0) {
          setJadwalList(data);
          localStorage.setItem('spmb29_jadwal', JSON.stringify(data));
        }
      }, !existingSession);
      const unsubPresensi = subscribeToPresensi((data) => {
        setPresensiList(data);
        localStorage.setItem('spmb29_presensi', JSON.stringify(data));
      });
      const unsubSesi = subscribeToSesiUjian((data) => {
        if (data.length > 0) {
          setSesiUjianList(data);
          localStorage.setItem('spmb29_sesi_ujian', JSON.stringify(data));
        }
      });

      return () => {
        if (unsubJadwal) unsubJadwal();
        if (unsubPresensi) unsubPresensi();
        if (unsubSesi) unsubSesi();
      };
    } else {
      // Background sync with live Google Apps Script if Firebase not yet configured
      apiService.syncFromGas().then((res) => {
        if (res.success) {
          refreshData();
        }
      }).catch(() => {
        // Keep local data gracefully
      });
    }
  }, []);

  // Real-time listeners khusus data sensitif petugas (Nilai & Penguji)
  useEffect(() => {
    if (!session || !isFirebaseConfigured) {
      setNilaiList([]);
      return;
    }

    setNilaiList(apiService.getNilaiList());

    const unsubJadwalAll = subscribeToJadwal((data) => {
      if (data.length > 0) {
        setJadwalList(data);
        localStorage.setItem('spmb29_jadwal', JSON.stringify(data));
      }
    }, false);
    const unsubNilai = subscribeToNilai((data) => {
      setNilaiList(data);
      localStorage.setItem('spmb29_nilai', JSON.stringify(data));
    });
    const unsubPenguji = subscribeToPenguji((data) => {
      if (data.length > 0) {
        localStorage.setItem('spmb29_penguji', JSON.stringify(data));
      }
    });

    return () => {
      if (unsubJadwalAll) unsubJadwalAll();
      if (unsubNilai) unsubNilai();
      if (unsubPenguji) unsubPenguji();
    };
  }, [session]);

  // Auto-sync ringan untuk GAS fallback jika Firebase belum aktif.
  useEffect(() => {
    if (!session || isFirebaseConfigured) return;

    const timer = window.setInterval(async () => {
      if (document.hidden || !navigator.onLine || syncInFlight.current) return;
      syncInFlight.current = true;
      try {
        const res = await apiService.syncFromGas();
        if (res.success) refreshData();
      } catch {
        // Biarkan data lokal tetap tampil saat jaringan bermasalah.
      } finally {
        syncInFlight.current = false;
      }
    }, 60000);

    return () => window.clearInterval(timer);
  }, [session]);

  const handleLoginSuccess = (userSession: UserSession) => {
    setSession(userSession);
    refreshData();
    showToast('Login Berhasil', `Selamat datang, ${userSession.nama}. Peran aktif: ${userSession.activeRole}`, 'success');

    // Route directly to appropriate dashboard based on primary role
    if (userSession.activeRole === 'ADMIN') {
      setCurrentTab('admin');
    } else if (userSession.activeRole === 'TIMEKEEPER') {
      setCurrentTab('timekeeper');
    } else if (userSession.activeRole === 'PENGUJI') {
      setCurrentTab('penguji');
    }
  };

  const handleLogout = () => {
    apiService.setSession(null);
    setSession(null);
    setNilaiList([]);
    localStorage.removeItem('spmb29_nilai');
    setCurrentTab('landing');
    showToast('Sesi Berakhir', 'Anda telah keluar dari portal petugas.', 'info');
  };

  const handleSwitchRole = (newRole: Role) => {
    const updated = apiService.switchRole(newRole);
    if (updated) {
      setSession({ ...updated });
      showToast('Peran Dialihkan', `Kini Anda beroperasi sebagai ${newRole}.`, 'info');

      if (newRole === 'ADMIN') setCurrentTab('admin');
      else if (newRole === 'TIMEKEEPER') setCurrentTab('timekeeper');
      else if (newRole === 'PENGUJI') setCurrentTab('penguji');
      else setCurrentTab('landing');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800 selection:bg-amber-200 selection:text-amber-950">
      {/* Toast System */}
      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />

      {/* Primary Navigation */}
      <Navbar
        currentTab={currentTab}
        onSelectTab={(tab) => setCurrentTab(tab)}
        session={session}
        onOpenLogin={() => setIsLoginOpen(true)}
        onLogout={handleLogout}
        onSwitchRole={handleSwitchRole}
      />

      {/* Main View Container */}
      <ErrorBoundary>
        <main className="flex-1">
          {currentTab === 'landing' && (
            <LandingPage
              jadwalList={jadwalList}
              presensiList={presensiList}
              sesiUjianList={sesiUjianList}
              onSelectStudentForCard={(s) => setSelectedStudentForCard(s)}
              onOpenLogin={() => setIsLoginOpen(true)}
            />
          )}

          {currentTab === 'timekeeper' && session && (
            <TimekeeperDashboard
              session={session}
              jadwalList={jadwalList}
              presensiList={presensiList}
              onAttendanceSubmitted={(newRecord) => {
                setPresensiList(prev => [newRecord, ...prev]);
              }}
              showToast={showToast}
            />
          )}

          {currentTab === 'penguji' && session && (
            <PengujiDashboard
              session={session}
              jadwalList={jadwalList}
              nilaiList={nilaiList}
              presensiList={presensiList}
              sesiUjianList={sesiUjianList}
              onGradeSaved={(newRecord) => {
                setNilaiList(prev => {
                  const idx = prev.findIndex(
                    n => n.id_siswa.toUpperCase() === newRecord.id_siswa.toUpperCase() && 
                         n.kategori_ujian === newRecord.kategori_ujian
                  );
                  if (idx >= 0) {
                    const copy = [...prev];
                    copy[idx] = newRecord;
                    return copy;
                  }
                  return [newRecord, ...prev];
                });
              }}
              showToast={showToast}
            />
          )}

          {currentTab === 'admin' && session && (
            <AdminDashboard
              session={session}
              jadwalList={jadwalList}
              presensiList={presensiList}
              nilaiList={nilaiList}
              sesiUjianList={sesiUjianList}
              onDataChanged={refreshData}
              showToast={showToast}
            />
          )}
        </main>
      </ErrorBoundary>

      {/* Official Footer */}
      <footer className="bg-slate-900 text-slate-300 border-t-4 border-[#D97706] py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          {/* Location & SPMB Contact */}
          <div className="bg-slate-800/80 rounded-2xl p-6 border border-slate-700/80 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            {/* Address */}
            <div className="space-y-2 flex-1">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-400">
                <MapPin className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>LOKASI AL-WILDAN ISLAMIC SCHOOL 29 DEPOK</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 font-medium leading-relaxed pl-6">
                Jl. H. Nawi Malik No.9, Serua, Kec. Bojongsari, Kota Depok, Jawa Barat 16517
              </p>
              <div className="pl-6">
                <a
                  href="https://maps.app.goo.gl/MtkrofBPnCkZG5Un8"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors underline underline-offset-4"
                >
                  <span>Buka di Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Hotline WhatsApp */}
            <div className="border-t md:border-t-0 md:border-l border-slate-700/80 pt-4 md:pt-0 md:pl-6 shrink-0">
              <span className="text-[11px] font-bold text-slate-400 block uppercase tracking-wider mb-1.5">
                Hotline Resmi SPMB
              </span>
              <a
                href="https://wa.me/6282312955731"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all hover:scale-[1.02] active:scale-95"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>+62 823 12955731 (WhatsApp)</span>
              </a>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-5 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-500 gap-2 text-center sm:text-left">
            <div>
              &copy; {new Date().getFullYear()} PANITIA SPMB AL-WILDAN ISLAMIC SCHOOL 29 DEPOK. HAK CIPTA DILINDUNGI.
            </div>
            <div className="flex items-center justify-center gap-1.5 text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>SISTEM TERPADU TES SPMB TERVERIFIKASI</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Login Modal */}
      <LoginModal
        isOpen={isLoginOpen}
        onClose={() => setIsLoginOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* Student Card Modal */}
      {selectedStudentForCard && (
        <StudentCardModal
          siswa={selectedStudentForCard}
          onClose={() => setSelectedStudentForCard(null)}
        />
      )}
    </div>
  );
}

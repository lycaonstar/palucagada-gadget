import { ArrowLeft, ChevronLeft, ShieldCheck, UserCheck } from 'lucide-react';
import RefreshButton from './RefreshButton';
import { SupervisorBellButton, useCurrentUser } from './SupervisorNotifications';

export default function Header({ title, subtitle, badge, showLogo = true, onBack }) {
  const currentUser = useCurrentUser();
  const operatorName =
    currentUser?.user_metadata?.nama ||
    currentUser?.nama ||
    currentUser?.email?.split('@')[0] ||
    '';
  const roleKey = (currentUser?.app_metadata?.role || currentUser?.role || 'karyawan').toLowerCase();
  const isSupervisor = roleKey === 'supervisor';
  const operatorRole = roleKey.toUpperCase();

  return (
    <header className="sticky top-0 z-20 lux-header pt-[env(safe-area-inset-top)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 lg:px-12 h-15 sm:h-18 lg:h-20 flex items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => onBack?.()}
            aria-label="Kembali"
            className="h-9 w-9 sm:w-auto sm:h-11 lg:h-12 sm:px-4 rounded-xl sm:rounded-2xl lux-btn-secondary font-medium flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4 sm:hidden text-gold-light" />
            <ArrowLeft className="hidden sm:block w-4 h-4 lg:w-5 lg:h-5 shrink-0 text-gold-light" />
            <span className="hidden sm:inline text-[14px] lg:text-[15px]">Kembali</span>
          </button>

          <div className="min-w-0">
            <h1 className="text-[15.5px] sm:text-[21px] lg:text-[24px] font-bold tracking-tight text-ink leading-tight truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-[11px] sm:text-[12.5px] text-secondary truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {badge && (
            <span className="hidden lg:inline-flex px-2.5 py-1 rounded-lg border border-gold/30 bg-gold/10 text-[10px] sm:text-[11px] font-bold text-gold-light tracking-wider uppercase max-w-[140px] truncate">
              {badge}
            </span>
          )}
          {operatorName && (
            <div
              title={`${operatorName} · ${operatorRole}`}
              className="hidden sm:flex items-center gap-2 h-10 lg:h-11 px-3 lg:px-3.5 rounded-xl border border-gold/30 bg-obsidian/75 shadow-[inset_0_1px_0_rgba(255,244,210,0.08)] max-w-[280px]"
            >
              {isSupervisor ? (
                <ShieldCheck className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-gold-light shrink-0" />
              ) : (
                <UserCheck className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-emerald-300 shrink-0" />
              )}
              <span className="text-[12px] lg:text-[13px] font-bold text-ink truncate">
                {operatorName}
              </span>
              <span className="text-secondary/60 text-[11px] shrink-0">·</span>
              <span
                className={`text-[10.5px] lg:text-[11px] font-bold tracking-[0.1em] uppercase shrink-0 ${
                  isSupervisor ? 'text-gold-light' : 'text-emerald-300'
                }`}
              >
                {operatorRole}
              </span>
            </div>
          )}
          <SupervisorBellButton />
          <div className="hidden sm:block">
            <RefreshButton onRefresh={() => window.location.reload()} />
          </div>
          {showLogo && (
            <img
              src="/logo-palucagada-icon.png"
              alt="PALUCAGADA GADGET"
              className="hidden sm:block h-8.5 w-8.5 sm:h-10 sm:w-10 lg:h-11 lg:w-11 rounded-xl border border-gold/35 object-cover shrink-0 shadow-[0_4px_14px_rgba(0,0,0,0.4)]"
            />
          )}
        </div>
      </div>

      {operatorName && (
        <div className="sm:hidden px-4 pb-2 pt-0.5 flex items-center justify-between gap-2 border-t border-gold/12 bg-obsidian/35">
          <div className="flex items-center gap-1.5 min-w-0 text-[11.5px]">
            {isSupervisor ? (
              <ShieldCheck className="w-3.5 h-3.5 text-gold-light shrink-0" />
            ) : (
              <UserCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            )}
            <span className="font-bold text-ink truncate">{operatorName}</span>
            <span className="text-secondary/60 shrink-0">·</span>
            <span
              className={`text-[10px] font-bold tracking-wider uppercase shrink-0 ${
                isSupervisor ? 'text-gold-light' : 'text-emerald-300'
              }`}
            >
              {operatorRole}
            </span>
          </div>
          {badge && (
            <span className="px-2 py-0.5 rounded-md border border-gold/25 bg-gold/10 text-[9.5px] font-bold text-gold-light uppercase shrink-0">
              {badge}
            </span>
          )}
        </div>
      )}
    </header>
  );
}

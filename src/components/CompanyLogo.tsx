import React from 'react';

export const KNOWN_COMPANIES = ['GPI', 'ERCON', 'GPS'] as const;
export type KnownCompany = (typeof KNOWN_COMPANIES)[number];

const COMPANY_ASSETS: Record<KnownCompany, { src: string; label: string; fullName: string }> = {
  GPI: {
    src: 'assets/logos/gpi.png',
    label: 'GPI',
    fullName: 'Gestión Predial Integral',
  },
  ERCON: {
    src: 'assets/logos/ercon.png',
    label: 'ERCON',
    fullName: 'ERCON Consultoría y Construcción',
  },
  GPS: {
    src: 'assets/logos/gps.png',
    label: 'GPS',
    fullName: 'Gestión Predial y Social S.A.C.',
  },
};

export function normalizeCompanyKey(name?: string | null): KnownCompany | null {
  const clean = (name || '').trim().toUpperCase();
  if (!clean) return null;
  if (
    clean === 'GPI' ||
    clean.includes('GESTIÓN PREDIAL INTEGRAL') ||
    clean.includes('GESTION PREDIAL INTEGRAL')
  ) {
    return 'GPI';
  }
  if (clean === 'ERCON' || clean.includes('ERCON')) {
    return 'ERCON';
  }
  if (
    clean === 'GPS' ||
    clean.includes('GESTIÓN PREDIAL Y SOCIAL') ||
    clean.includes('GESTION PREDIAL Y SOCIAL')
  ) {
    return 'GPS';
  }
  return null;
}

export function CompanyLogo({
  company,
  size = 'sm',
  showLabel = false,
  className = '',
}: {
  company?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'sidebar';
  showLabel?: boolean;
  className?: string;
}) {
  const key = normalizeCompanyKey(company);
  if (!key) {
    return showLabel ? <span className={className}>{company || '—'}</span> : null;
  }

  const meta = COMPANY_ASSETS[key];
  const sizeStyles = {
    xs: 'h-4 max-w-[52px]',
    sm: 'h-5 max-w-[74px]',
    md: 'h-7 max-w-[104px]',
    lg: 'h-10 max-w-[152px]',
    xl: 'h-12 max-w-[184px]',
    sidebar: 'h-14 max-w-[188px]',
  }[size];

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 ${className}`} title={meta.fullName}>
      <img
        src={meta.src}
        alt={meta.label}
        className={`${sizeStyles} w-auto object-contain select-none`}
      />
      {showLabel && <span className="font-medium">{company || meta.label}</span>}
    </span>
  );
}

export function CompanyBrandGroup({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg' | 'sidebar';
  className?: string;
}) {
  const imgClass =
    size === 'sm'
      ? 'h-5 max-w-[52px]'
      : size === 'sidebar'
        ? 'h-8 max-w-[66px]'
        : size === 'lg'
          ? 'h-10 max-w-[106px]'
          : 'h-7 max-w-[66px]';

  return (
    <div className={`flex items-center gap-2 flex-wrap ${className}`}>
      {KNOWN_COMPANIES.map((k) => {
        const meta = COMPANY_ASSETS[k];
        return (
          <img
            key={k}
            src={meta.src}
            alt={meta.label}
            title={meta.fullName}
            className={`${imgClass} w-auto object-contain shrink-0 transition-transform duration-200 hover:scale-[1.03] select-none`}
          />
        );
      })}
    </div>
  );
}

import { Store } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { getSafeCompanyLogoSrc } from '../lib/companyLogoUpload';

interface CompanyLogoProps {
  logoUrl?: string | null;
  logoInitials?: string | null;
  tradeName?: string | null;
  themeColor?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CompanyLogoProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px] rounded-md',
  sm: 'w-7 h-7 text-[11px] rounded-lg',
  md: 'w-9 h-9 text-xs rounded-lg',
  lg: 'w-11 h-11 text-sm rounded-xl',
  xl: 'w-14 h-14 text-base rounded-xl',
  '2xl': 'w-20 h-20 text-2xl rounded-2xl',
};

export const CompanyLogo: React.FC<CompanyLogoProps> = ({
  logoUrl,
  logoInitials,
  tradeName,
  themeColor,
  size = 'md',
  className = '',
}) => {
  const safeSrc = getSafeCompanyLogoSrc(logoUrl);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [safeSrc]);

  const sizeClass = SIZE_CLASSES[size];
  const initials = (logoInitials || '')
    .trim()
    .slice(0, 3)
    .toUpperCase();

  if (safeSrc && !imgError) {
    return (
      <div
        className={`${sizeClass} bg-white border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0 shadow-xs ${className}`}
      >
        <img
          src={safeSrc}
          alt={tradeName ? `Logo de ${tradeName}` : 'Logo da empresa'}
          onError={() => setImgError(true)}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: themeColor || '#0f766e' }}
      className={`${sizeClass} text-white flex items-center justify-center font-display font-extrabold shrink-0 shadow-xs ${className}`}
    >
      {initials || <Store className={size === '2xl' ? 'w-8 h-8' : 'w-4 h-4'} />}
    </div>
  );
};

export const CompanyReceiptLogo: React.FC<{
  logoUrl?: string | null;
  tradeName?: string | null;
}> = ({ logoUrl, tradeName }) => {
  const safeSrc = getSafeCompanyLogoSrc(logoUrl);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [safeSrc]);

  if (!safeSrc || imgError) return null;

  return (
    <img
      src={safeSrc}
      alt={tradeName ? `Logo de ${tradeName}` : 'Logo da empresa'}
      onError={() => setImgError(true)}
      className="w-12 h-12 mx-auto mb-1.5 rounded-md object-contain bg-white p-0.5 border border-slate-200 print:border-none"
    />
  );
};

import { ImagePlus, Link2, Trash2 } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { getSafeCompanyLogoSrc, processCompanyLogoFile } from '../lib/companyLogoUpload';
import { CompanyLogo } from './CompanyLogo';

interface CompanyLogoFieldProps {
  logoUrl: string;
  logoInitials: string;
  tradeName: string;
  themeColor: string;
  onChange: (nextLogoUrl: string) => void;
}

export const CompanyLogoField: React.FC<CompanyLogoFieldProps> = ({
  logoUrl,
  logoInitials,
  tradeName,
  themeColor,
  onChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showUrlInput, setShowUrlInput] = useState(() => {
    const trimmed = logoUrl.trim();
    return Boolean(trimmed && !trimmed.startsWith('data:'));
  });

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError('');
    setProcessing(true);
    try {
      const optimized = await processCompanyLogoFile(file);
      onChange(optimized);
      setShowUrlInput(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Não foi possível processar a imagem.');
    } finally {
      setProcessing(false);
    }
  }

  function handleUrlChange(value: string) {
    setUploadError('');
    onChange(value);
  }

  const trimmed = logoUrl.trim();
  const hasLogo = Boolean(trimmed);
  const isInvalidUrl = hasLogo && !trimmed.startsWith('data:') && !getSafeCompanyLogoSrc(trimmed);

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <CompanyLogo
            logoUrl={logoUrl}
            logoInitials={logoInitials}
            tradeName={tradeName}
            themeColor={themeColor}
            size="xl"
          />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100">
              Logo da Empresa
            </div>
            <p className="text-xs font-medium text-[#334155] dark:text-slate-400 leading-relaxed">
              Exibida no menu lateral, cabeçalho e comprovantes. Se ficar vazia, será usada a sigla ({logoInitials || 'PD'}).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileSelect}
            className="hidden"
          />
          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>{processing ? 'Processando...' : hasLogo ? 'Trocar Logo' : 'Enviar Logo'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowUrlInput((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{showUrlInput ? 'Ocultar URL' : 'Usar URL'}</span>
          </button>

          {hasLogo && (
            <button
              type="button"
              onClick={() => {
                setUploadError('');
                onChange('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-white dark:bg-slate-900 text-xs font-bold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remover</span>
            </button>
          )}
        </div>
      </div>

      {showUrlInput && (
        <div>
          <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
            URL externa da logo (https://...)
          </label>
          <input
            type="url"
            value={trimmed.startsWith('data:') ? '' : logoUrl}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder="https://seusite.com.br/logo.png"
            className="w-full px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      )}

      {(uploadError || isInvalidUrl) && (
        <p className="text-xs font-semibold text-red-700 dark:text-red-400">
          {uploadError || 'Informe uma URL começando com https:// ou http://.'}
        </p>
      )}

      <p className="text-[11px] font-medium text-[#334155] dark:text-slate-400">
        Formatos aceitos: PNG, JPG ou WebP (máx. 5 MB; redimensionado automaticamente para até 256×256 px ao enviar).
      </p>
    </div>
  );
};

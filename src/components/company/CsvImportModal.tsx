import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { apiFetch, downloadCsv } from '../../lib/api';
import {
  CUSTOMER_CSV_TEMPLATE_HEADERS,
  CUSTOMER_CSV_TEMPLATE_ROWS,
  PRODUCT_CSV_TEMPLATE_HEADERS,
  PRODUCT_CSV_TEMPLATE_ROWS,
  normalizeBarcode,
  normalizeDigits,
  parseCustomersCsv,
  parseProductsCsv,
  ParsedCsvCustomerRow,
  ParsedCsvProductRow,
} from '../../lib/csvImport';
import { ModalDialog } from '../ui/ModalDialog';

export interface CsvImportSkippedItem {
  row: number;
  name: string;
  reason: string;
}

export interface CsvImportResult {
  importedCount: number;
  skipped: CsvImportSkippedItem[];
}

interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  entity: 'products' | 'customers';
  existingBarcodes?: string[];
  existingPhones?: string[];
  existingDocuments?: string[];
  onImported: () => Promise<void> | void;
}

function formatBRL(v: number): string {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onClose,
  entity,
  existingBarcodes = [],
  existingPhones = [],
  existingDocuments = [],
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [productRows, setProductRows] = useState<ParsedCsvProductRow[]>([]);
  const [customerRows, setCustomerRows] = useState<ParsedCsvCustomerRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);

  const isProducts = entity === 'products';
  const title = isProducts ? 'Importar Produtos por Planilha (CSV)' : 'Importar Clientes por Planilha (CSV)';

  const existingBarcodeSet = useMemo(
    () => new Set(existingBarcodes.map(normalizeBarcode).filter(Boolean)),
    [existingBarcodes]
  );
  const existingPhoneSet = useMemo(
    () => new Set(existingPhones.map(normalizeDigits).filter(Boolean)),
    [existingPhones]
  );
  const existingDocSet = useMemo(
    () => new Set(existingDocuments.map(normalizeDigits).filter(Boolean)),
    [existingDocuments]
  );

  const productPreview = useMemo(() => {
    const seenInFile = new Set<string>();
    return productRows.map((row) => {
      if (row.error) return { ...row, status: 'invalid' as const, hint: row.error };
      const code = normalizeBarcode(row.barcode);
      if (code && existingBarcodeSet.has(code)) {
        return { ...row, status: 'duplicate' as const, hint: 'Código de barras já cadastrado' };
      }
      if (code && seenInFile.has(code)) {
        return { ...row, status: 'duplicate' as const, hint: 'Código de barras repetido na planilha' };
      }
      if (code) seenInFile.add(code);
      return { ...row, status: 'ok' as const, hint: 'Pronto para importar' };
    });
  }, [productRows, existingBarcodeSet]);

  const customerPreview = useMemo(() => {
    const seenPhones = new Set<string>();
    const seenDocs = new Set<string>();
    return customerRows.map((row) => {
      if (row.error) return { ...row, status: 'invalid' as const, hint: row.error };
      const phoneDigits = normalizeDigits(row.phone);
      const docDigits = normalizeDigits(row.document);
      if (phoneDigits && existingPhoneSet.has(phoneDigits)) {
        return { ...row, status: 'duplicate' as const, hint: 'Telefone já cadastrado' };
      }
      if (docDigits && existingDocSet.has(docDigits)) {
        return { ...row, status: 'duplicate' as const, hint: 'CPF/CNPJ já cadastrado' };
      }
      if (phoneDigits && seenPhones.has(phoneDigits)) {
        return { ...row, status: 'duplicate' as const, hint: 'Telefone repetido na planilha' };
      }
      if (docDigits && seenDocs.has(docDigits)) {
        return { ...row, status: 'duplicate' as const, hint: 'CPF/CNPJ repetido na planilha' };
      }
      if (phoneDigits) seenPhones.add(phoneDigits);
      if (docDigits) seenDocs.add(docDigits);
      return { ...row, status: 'ok' as const, hint: 'Pronto para importar' };
    });
  }, [customerRows, existingPhoneSet, existingDocSet]);

  const previewList = isProducts ? productPreview : customerPreview;
  const readyCount = previewList.filter((r) => r.status === 'ok').length;
  const skipPreviewCount = previewList.filter((r) => r.status !== 'ok').length;

  function resetState() {
    setFileName('');
    setParseError('');
    setProductRows([]);
    setCustomerRows([]);
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleClose() {
    if (importing) return;
    resetState();
    onClose();
  }

  function handleDownloadTemplate() {
    if (isProducts) {
      downloadCsv('modelo-produtos-upvendas.csv', PRODUCT_CSV_TEMPLATE_HEADERS, PRODUCT_CSV_TEMPLATE_ROWS);
    } else {
      downloadCsv('modelo-clientes-upvendas.csv', CUSTOMER_CSV_TEMPLATE_HEADERS, CUSTOMER_CSV_TEMPLATE_ROWS);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setParseError('');
    setResult(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setParseError('Arquivo muito grande. Use um CSV de até 2 MB (máximo 500 linhas por vez).');
      return;
    }

    try {
      const text = await file.text();
      setFileName(file.name);
      if (isProducts) {
        const parsed = parseProductsCsv(text);
        if (parsed.length === 0) {
          setParseError('Nenhuma linha válida encontrada. Baixe o modelo CSV e preencha a partir da segunda linha.');
          setProductRows([]);
          return;
        }
        setProductRows(parsed.slice(0, 500));
        if (parsed.length > 500) {
          setParseError('A planilha tem mais de 500 linhas. Apenas as primeiras 500 serão pré-visualizadas.');
        }
      } else {
        const parsed = parseCustomersCsv(text);
        if (parsed.length === 0) {
          setParseError('Nenhuma linha válida encontrada. Baixe o modelo CSV e preencha a partir da segunda linha.');
          setCustomerRows([]);
          return;
        }
        setCustomerRows(parsed.slice(0, 500));
        if (parsed.length > 500) {
          setParseError('A planilha tem mais de 500 linhas. Apenas as primeiras 500 serão pré-visualizadas.');
        }
      }
    } catch {
      setParseError('Não foi possível ler o arquivo selecionado. Salve como CSV (UTF-8) e tente novamente.');
    }
  }

  async function handleConfirmImport() {
    setImporting(true);
    setParseError('');
    try {
      const payload = isProducts ? { rows: productRows } : { rows: customerRows };
      const endpoint = isProducts ? '/api/company/products/import' : '/api/company/customers/import';
      const resp = await apiFetch<CsvImportResult>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(resp);
      await onImported();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Erro ao importar planilha.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={handleClose}
      disableClose={importing}
      size="2xl"
      icon={<FileSpreadsheet className="w-5 h-5 text-[#2563EB]" />}
      title={title}
      subtitle={
        isProducts
          ? 'Produtos com código de barras já existente são ignorados automaticamente para evitar duplicidade.'
          : 'Clientes com mesmo telefone ou CPF/CNPJ já existente são ignorados automaticamente para evitar duplicidade.'
      }
      footer={
        <>
          <button
            type="button"
            onClick={handleClose}
            disabled={importing}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {result ? 'Fechar' : 'Cancelar'}
          </button>
          {!result && previewList.length > 0 && (
            <button
              type="button"
              onClick={() => void handleConfirmImport()}
              disabled={importing || readyCount === 0}
              className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              {importing ? 'Importando...' : `Confirmar importação (${readyCount})`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Step 1: Template & File Upload */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <strong className="text-slate-900 dark:text-slate-100 block mb-0.5">
              1. Use o modelo oficial (CSV com vírgula ou ponto-e-vírgula)
            </strong>
            {isProducts
              ? 'Colunas: Nome, Tipo, Categoria, SKU, Código de Barras, Unidade, Preço de Custo, Preço de Venda, Estoque, Estoque Mínimo.'
              : 'Colunas: Nome, Telefone, CPF/CNPJ, Email, Endereço, Limite Fiado, Observações.'}
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300 text-xs font-bold hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar modelo CSV
          </button>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            2. Selecione o arquivo .CSV preenchido
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileSelected(e)}
            className="block w-full text-xs text-slate-700 dark:text-slate-200 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-[#0B1F4D] file:text-white hover:file:bg-[#2563EB] file:cursor-pointer border border-dashed border-slate-300 dark:border-slate-600 rounded-xl p-2 bg-white dark:bg-slate-900"
          />
          {fileName && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Arquivo carregado: <strong className="text-slate-800 dark:text-slate-200">{fileName}</strong>
            </p>
          )}
        </div>

        {parseError && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Result Report */}
        {result && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>
                Importação concluída: {result.importedCount} {isProducts ? 'produto(s)' : 'cliente(s)'} importado(s) e {result.skipped.length} ignorado(s).
              </span>
            </div>

            {result.skipped.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                {result.skipped.map((item, idx) => (
                  <div key={`${item.row}-${idx}`} className="px-3 py-2 text-xs flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-slate-400 mr-1.5">L{item.row}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {item.name || '(Sem nome)'}
                      </span>
                    </div>
                    <span className="text-amber-700 dark:text-amber-400 shrink-0 text-right">
                      {item.reason}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Preview Table */}
        {!result && previewList.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                3. Prévia ({previewList.length} linha(s))
              </span>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold">
                  {readyCount} novo(s)
                </span>
                {skipPreviewCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold">
                    {skipPreviewCount} serão ignorado(s)
                  </span>
                )}
              </div>
            </div>

            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5 font-bold">Linha</th>
                    <th className="py-2 px-2.5 font-bold">Nome</th>
                    {isProducts ? (
                      <>
                        <th className="py-2 px-2.5 font-bold">Barras</th>
                        <th className="py-2 px-2.5 font-bold text-right">Venda</th>
                        <th className="py-2 px-2.5 font-bold text-right">Est.</th>
                      </>
                    ) : (
                      <>
                        <th className="py-2 px-2.5 font-bold">Telefone</th>
                        <th className="py-2 px-2.5 font-bold">CPF/CNPJ</th>
                      </>
                    )}
                    <th className="py-2 px-2.5 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {isProducts
                    ? productPreview.slice(0, 100).map((r) => (
                        <tr key={r.row} className={r.status !== 'ok' ? 'bg-amber-50/40 dark:bg-amber-950/10' : ''}>
                          <td className="py-2 px-2.5 font-mono text-slate-400">{r.row}</td>
                          <td className="py-2 px-2.5 font-semibold text-slate-800 dark:text-slate-100 max-w-[180px] truncate">
                            {r.name || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                            {r.barcode || '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-slate-800 dark:text-slate-200">
                            {formatBRL(r.sale_price)}
                          </td>
                          <td className="py-2 px-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {r.item_type === 'service' ? 'SRV' : r.stock_qty}
                          </td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`text-[10px] font-bold ${
                                r.status === 'ok'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {r.hint}
                            </span>
                          </td>
                        </tr>
                      ))
                    : customerPreview.slice(0, 100).map((r) => (
                        <tr key={r.row} className={r.status !== 'ok' ? 'bg-amber-50/40 dark:bg-amber-950/10' : ''}>
                          <td className="py-2 px-2.5 font-mono text-slate-400">{r.row}</td>
                          <td className="py-2 px-2.5 font-semibold text-slate-800 dark:text-slate-100 max-w-[180px] truncate">
                            {r.name || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                            {r.phone || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                            {r.document || '—'}
                          </td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`text-[10px] font-bold ${
                                r.status === 'ok'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {r.hint}
                            </span>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
              {previewList.length > 100 && (
                <div className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800/70 text-center">
                  Exibindo prévia das primeiras 100 linhas. Todas as {previewList.length} serão processadas.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};

import JsBarcode from 'jsbarcode';
import React, { useEffect, useRef } from 'react';
import { isValidEan13 } from '../../lib/barcodeGenerator';

interface BarcodeSvgProps {
  value: string;
  height?: number;
  width?: number;
  fontSize?: number;
  displayValue?: boolean;
  className?: string;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  height = 36,
  width = 1.4,
  fontSize = 11,
  displayValue = true,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cleanValue = value.trim();

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !cleanValue) return;

    const format = isValidEan13(cleanValue) ? 'EAN13' : 'CODE128';
    try {
      JsBarcode(svg, cleanValue, {
        format,
        width,
        height,
        displayValue,
        fontSize,
        font: 'JetBrains Mono, monospace',
        textMargin: 2,
        margin: 4,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch {
      try {
        JsBarcode(svg, cleanValue, {
          format: 'CODE128',
          width,
          height,
          displayValue,
          fontSize,
          font: 'JetBrains Mono, monospace',
          textMargin: 2,
          margin: 4,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch {
        // Ignore unrenderable strings
      }
    }
  }, [cleanValue, height, width, fontSize, displayValue]);

  if (!cleanValue) return null;

  return <svg ref={svgRef} className={className} aria-label={`Código de barras ${cleanValue}`} />;
};

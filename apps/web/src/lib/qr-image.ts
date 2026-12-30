// QR Code como imagem PNG (data URL), para os PDFs gerados no navegador: desenha o QRCodeCanvas
// (o mesmo componente das telas) num elemento fora da página e lê o canvas.

import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { QRCodeCanvas } from 'qrcode.react';

/** PNG do QR Code de [value], com [size] px de lado. Nulo se o navegador não conseguir desenhar. */
export function qrPng(value: string, size = 240): string | null {
  if (typeof document === 'undefined') return null;
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(QRCodeCanvas, { value, size, level: 'M', marginSize: 0 })));
    return host.querySelector('canvas')?.toDataURL('image/png') ?? null;
  } catch {
    return null;
  } finally {
    root.unmount();
  }
}

'use client';

import { QRCodeSVG } from 'qrcode.react';
import { Printer } from 'lucide-react';
import type { Vehicle } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * QR único do veículo (o mesmo do adesivo para os passageiros): abre a página pública com o motorista de agora, a rota
 * de hoje, o checklist e a situação do veículo, "Como estou dirigindo?" e sugestões de melhoria.
 */
export function VehicleQrDialog({
  vehicle,
  url,
  onClose,
  onPrint,
  printing = false,
}: {
  vehicle: Vehicle | null;
  /** Endereço da página pública do veículo; null enquanto o código é gerado. */
  url: string | null;
  onClose: () => void;
  onPrint: () => void;
  printing?: boolean;
}) {
  if (!vehicle) return null;
  const subtitle = labelSubtitle(vehicle);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>QR Code de {vehicle.plate}</DialogTitle>
          <DialogDescription>
            Um QR só por veículo, para colar à vista dos passageiros. Abre o motorista de agora, a rota de hoje, se o checklist foi feito, &ldquo;Como estou dirigindo?&rdquo; e sugestões de melhoria.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 text-center">
          <p className="text-xs font-bold tracking-widest text-emerald-700">CHECK-ON</p>
          <p className="text-2xl font-black tracking-wider text-slate-900">{vehicle.plate}</p>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
          {url ? (
            <>
              <QRCodeSVG data-testid="vehicle-qr" value={url} size={200} level="M" includeMargin aria-label={`QR Code do veículo ${vehicle.plate}`} />
              <a href={url} target="_blank" rel="noreferrer" className="break-all text-xs font-medium text-emerald-700 underline">{url}</a>
            </>
          ) : (
            <div className="my-4 h-[200px] w-[200px] animate-pulse rounded-lg bg-slate-100" aria-label="Gerando o QR Code" />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          <Button onClick={onPrint} disabled={printing || !url}><Printer className="mr-2 h-4 w-4" />{printing ? 'Gerando…' : 'Imprimir adesivo'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Linha de baixo da etiqueta: prefixo e marca/modelo. */
function labelSubtitle(vehicle: Vehicle): string {
  return [vehicle.prefix ? `Prefixo ${vehicle.prefix}` : null, [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Abre a janela de impressão das etiquetas em lote. Precisa ser chamada no clique (o navegador
 * bloqueia janela aberta depois); o conteúdo é escrito por <VehicleLabelsPrint /> logo em seguida.
 */
export function openLabelsWindow(): Window | null {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (win) win.document.write('<!doctype html><title>Etiquetas</title><p style="font-family:system-ui;padding:24px">Gerando etiquetas…</p>');
  return win;
}

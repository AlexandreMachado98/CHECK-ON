'use client';

import { SheetImportDialog, type SheetImportConfig } from '@/components/sheet-import';

function fleetImport(unitNames: string[], canCreateUnits: boolean): SheetImportConfig {
  const unit = unitNames[0] || 'Nome do contrato';
  return {
    endpoint: '/fleets/import',
    title: 'Importar frotas por planilha',
    description:
      'Uma linha por frota, com o nome da frota e do contrato (como está em Contratos). '
      + (canCreateUnits ? 'Contrato que ainda não existe é criado junto (o cliente é opcional). ' : 'O contrato precisa existir e ser seu. ')
      + 'Descrição é opcional. Depois, importe os veículos em Veículos › Importar planilha.',
    columns: {
      frota: 'fleet', nome: 'fleet', 'nome da frota': 'fleet',
      contrato: 'unit', frente: 'unit', 'frente de trabalho': 'unit',
      cliente: 'client', descricao: 'description',
    },
    required: [{ field: 'fleet', header: 'frota' }],
    template: {
      fileName: 'modelo-importacao-frotas.csv',
      rows: [
        ['contrato', 'cliente', 'frota', 'descricao'],
        [unit, '', 'Caminhões basculantes', 'Transporte de minério'],
        [unit, '', 'Ônibus de turno', ''],
        ...(canCreateUnits ? [['Novo contrato (exemplo)', 'Nome do cliente', 'Vans', 'Apoio administrativo']] : []),
      ],
    },
    noun: ['frota', 'frotas'],
    resultKey: { field: 'fleet', header: 'Frota' },
    previewNote: (response) => {
      const names = Array.isArray(response.newUnits) ? (response.newUnits as string[]) : [];
      return names.length ? `Contratos novos que serão criadas: ${names.join(', ')}.` : null;
    },
    doneMessage: (response) => {
      const created = Number(response.created ?? 0);
      const units = Number(response.unitsCreated ?? 0);
      return `${created} ${created === 1 ? 'frota importada' : 'frotas importadas'}${units ? ` e ${units} ${units === 1 ? 'contrato criado' : 'contratos criados'}` : ''}.`;
    },
  };
}

/** Importação de frotas (e contratos novos, para o administrador) por planilha CSV. */
export function FleetImportDialog({ open, onClose, onImported, unitNames, canCreateUnits }: { open: boolean; onClose: () => void; onImported: () => void; unitNames: string[]; canCreateUnits: boolean }) {
  return <SheetImportDialog config={fleetImport(unitNames, canCreateUnits)} open={open} onClose={onClose} onImported={onImported} />;
}

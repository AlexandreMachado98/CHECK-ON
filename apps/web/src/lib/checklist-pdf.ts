// ─── PDF da inspeção ─────────────────────────────────────────────────────────
//
// Gerado no navegador, a partir dos mesmos dados dos detalhes da inspeção (já filtrados pela
// empresa e pelos contratos de quem está logado). As bibliotecas só são carregadas
// quando a pessoa pede o PDF. Fotos entram reduzidas, para o arquivo não ficar pesado.

import { answerPhotoList, type Checklist, type ChecklistAnswer } from './types';
import { NC_SEVERITY, NC_STATUS } from './status';
import { photoAtWidth } from './photo-url';
import { formatKm } from './utils';
import { DANGER, DANGER_SOFT, GOOD, GOOD_SOFT, LINE, MARGIN, MUTED, SOFT, TEXT, createPdf, drawMark } from './pdf-kit';
import { qrPng } from './qr-image';

const PHOTO_MAX_SIDE = 900;

export interface PdfContext {
  /** Empresa (nome) de quem gerou. */
  companyName?: string | null;
  /** Quem gerou o PDF (aparece no rodapé). */
  generatedBy?: string | null;
}

/** "1 item" / "3 itens". */
export function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** "21/11/2026 14:05" (ou com segundos) no fuso do navegador. */
export function formatDateTime(value?: string | null, seconds = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}${seconds ? `:${pad(date.getSeconds())}` : ''}`;
}

/** Nome do arquivo: inspecao_ABC1D23_2026-11-21_1405.pdf */
export function pdfFileName(checklist: Checklist): string {
  const plate = (checklist.vehicle?.plate ?? 'veiculo').replace(/[^A-Za-z0-9]/g, '');
  const date = new Date(checklist.completedAt ?? checklist.startedAt);
  const stamp = Number.isNaN(date.getTime())
    ? 'sem-data'
    : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `inspecao_${plate}_${stamp}.pdf`;
}

/** Resposta em texto, como aparece na tabela. */
export function answerLabel(answer: ChecklistAnswer): string {
  if (answer.notApplicable) return 'N/A (não se aplica)';
  const type = answer.itemType ?? answer.item?.type;
  const parts: string[] = [];
  if (type === 'PASS_FAIL' || (!answer.textValue && answer.numberValue == null && !answer.photoUrl)) {
    parts.push(answer.isCompliant ? 'Conforme' : 'Não conforme');
  } else if (!answer.isCompliant) {
    parts.push('Não conforme');
  }
  if (answer.numberValue !== null && answer.numberValue !== undefined) parts.push(answer.numberValue.toLocaleString('pt-BR'));
  if (answer.textValue) parts.push(answer.textValue);
  if (answerPhotoList(answer).length) parts.push(answerPhotoList(answer).length > 1 ? `${answerPhotoList(answer).length} fotos (ver página de fotos)` : 'Foto (ver página de fotos)');
  return parts.join(' · ');
}

/** Respostas agrupadas pela seção do modelo, na ordem em que aparecem. */
export function groupBySection(answers: ChecklistAnswer[]): { section: string; answers: ChecklistAnswer[] }[] {
  const groups: { section: string; answers: ChecklistAnswer[] }[] = [];
  for (const answer of answers) {
    const section = answer.categoryName?.trim() || 'Itens inspecionados';
    let group = groups.find((item) => item.section === section);
    if (!group) {
      group = { section, answers: [] };
      groups.push(group);
    }
    group.answers.push(answer);
  }
  return groups;
}

/** Totais do resumo: N/A fica fora da conta de conformes e não conformes. */
export function summarize(answers: ChecklistAnswer[]) {
  const applicable = answers.filter((answer) => !answer.notApplicable);
  const nonCompliant = applicable.filter((answer) => !answer.isCompliant);
  return {
    total: answers.length,
    compliant: applicable.length - nonCompliant.length,
    nonCompliant: nonCompliant.length,
    critical: nonCompliant.filter((answer) => answer.itemIsCritical ?? answer.item?.isCritical).length,
    notApplicable: answers.length - applicable.length,
  };
}

/** Foto reduzida em JPEG (data URL), ou null se não abrir. */
export async function loadPhoto(url: string): Promise<{ data: string; width: number; height: number } | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (context) {
      // Assinatura vem em PNG transparente: sem o fundo branco, o JPEG pinta o transparente de preto.
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    }
    bitmap.close();
    return { data: canvas.toDataURL('image/jpeg', 0.72), width: canvas.width, height: canvas.height };
  } catch {
    return null;
  }
}

/** Gera e baixa o PDF da inspeção (com as respostas já carregadas). */
export async function downloadChecklistPdf(checklist: Checklist, context: PdfContext = {}): Promise<void> {
  const pdf = await createPdf('portrait');
  const { doc } = pdf;
  const F = pdf.font;
  const pageWidth = pdf.W;
  const contentWidth = pdf.width;
  const answers = checklist.answers ?? [];
  const totals = summarize(answers);
  const templateName = checklist.templateName || checklist.template?.name || 'Checklist';
  // Versão do formulário do cliente (ex.: "Rev. 05 · 10/12/2026"); sem ela, a versão interna do modelo.
  const version = checklist.formVersion ? `Versão do checklist ${checklist.formVersion}` : checklist.templateVersion ? `Versão ${checklist.templateVersion}` : null;

  const vehicle = checklist.vehicle;
  const unit = vehicle?.fleet?.unit;
  const vehicleText = [vehicle?.plate, vehicle?.prefix ? `prefixo ${vehicle.prefix}` : null, [vehicle?.brand, vehicle?.model].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(' · ');
  const driver = checklist.driver;
  const location =
    checklist.latitude != null && checklist.longitude != null
      ? `${checklist.latitude.toFixed(5)}, ${checklist.longitude.toFixed(5)}`
      : 'Não informada';
  const result = totals.nonCompliant > 0 ? plural(totals.nonCompliant, 'item não conforme', 'itens não conformes') : 'Todos os itens conformes';

  // ── Capa ──
  pdf.cover({
    kind: 'Relatório de inspeção',
    title: templateName,
    subtitle: [vehicleText, version].filter(Boolean).join(' · ') || null,
    highlights: [
      { label: 'Resultado', value: totals.nonCompliant > 0 ? 'Com NC' : 'Conforme', tone: totals.nonCompliant > 0 ? 'bad' : 'good' },
      { label: 'Itens conferidos', value: String(totals.total) },
      { label: 'Não conformes', value: String(totals.nonCompliant), tone: totals.nonCompliant ? 'bad' : 'neutral' },
      { label: 'Críticos reprovados', value: String(totals.critical), tone: totals.critical ? 'bad' : 'neutral' },
    ],
    meta: [
      ['Veículo', vehicle?.plate],
      ['Motorista / inspetor', driver?.name],
      ['Contrato', unit?.name],
      ['Concluída em', formatDateTime(checklist.completedAt)],
      ['Empresa', context.companyName],
      ['Código', checklist.id.slice(0, 8).toUpperCase()],
    ],
  });

  // ── Dados da inspeção ──
  let y = pdf.section('Dados da inspeção', pdf.newPage());
  const info: [string, string][] = [
    ['Veículo', vehicleText || '—'],
    ['Frota', vehicle?.fleet?.name ?? '—'],
    ['Km do veículo', checklist.odometerKm != null ? formatKm(checklist.odometerKm) : 'Não informado'],
    ['Contrato', unit ? `${unit.name}${unit.client ? ` · ${unit.client}` : ''}` : '—'],
    ['Motorista / inspetor', driver ? `${driver.name}${driver.matricula ? ` · matrícula ${driver.matricula}` : ''}` : '—'],
    ['Início', formatDateTime(checklist.startedAt)],
    ['Conclusão', formatDateTime(checklist.completedAt)],
    ['Recebida pelo servidor', formatDateTime(checklist.syncedAt)],
    ['Localização', location],
  ];
  if (checklist.deviceInfo) info.push(['Aparelho', checklist.deviceInfo]);
  info.push(['Código da inspeção', checklist.id]);
  y = pdf.facts(info, y, 46);

  // ── Resumo ──
  y = pdf.ensure(y, 20);
  const bad = totals.nonCompliant > 0;
  doc.setFillColor(...(bad ? DANGER_SOFT : GOOD_SOFT)).roundedRect(MARGIN, y, contentWidth, 15, 2, 2, 'F');
  doc.setFillColor(...(bad ? DANGER : GOOD)).rect(MARGIN, y + 2.5, 1, 10, 'F');
  doc.setFont(F, 'bold').setFontSize(11).setTextColor(...(bad ? DANGER : GOOD)).text(result, MARGIN + 5, y + 6.4);
  const summaryLine = [
    plural(totals.total, 'item', 'itens'),
    plural(totals.compliant, 'conforme', 'conformes'),
    plural(totals.nonCompliant, 'não conforme', 'não conformes'),
    totals.critical ? plural(totals.critical, 'crítico', 'críticos') : null,
    totals.notApplicable ? `${totals.notApplicable} N/A` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.setFont(F, 'normal').setFontSize(8.5).setTextColor(...MUTED).text(summaryLine, MARGIN + 5, y + 11.4);
  y += 21;

  // ── Respostas por seção ──
  for (const group of groupBySection(answers)) {
    y = pdf.ensure(y, 24);
    y = pdf.table({
      startY: y,
      head: [[group.section, 'Resposta', 'Observação']],
      body: group.answers.map((answer) => {
        const critical = answer.itemIsCritical ?? answer.item?.isCritical;
        const nc = answer.nonConformity
          ? `NC ${NC_SEVERITY[answer.nonConformity.severity]?.label.toLowerCase() ?? ''} · ${NC_STATUS[answer.nonConformity.status]?.label ?? answer.nonConformity.status}`
          : answer.recurrentNcId
            ? 'Reincidência de NC em tratativa'
            : '';
        return [
          `${answer.itemText || answer.item?.text || 'Item'}${critical ? ' (crítico)' : ''}`,
          answerLabel(answer),
          [answer.observations, nc].filter(Boolean).join('\n'),
        ];
      }),
      styles: { valign: 'top' },
      columnStyles: { 0: { cellWidth: contentWidth * 0.42 }, 1: { cellWidth: contentWidth * 0.25 } },
      didParseCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 1) return;
        const answer = group.answers[data.row.index];
        if (!answer.notApplicable && !answer.isCompliant) {
          data.cell.styles.textColor = DANGER;
          data.cell.styles.fontStyle = 'bold';
        }
      },
    }) - 2;
  }

  // ── Assinatura ──
  const signerName = checklist.signedName || driver?.name || '';
  const signatureBlock = 46;
  y = pdf.ensure(y + 7, signatureBlock);
  pdf.section('Assinatura do colaborador', y - 5);
  const lineWidth = 90;
  const lineX = (pageWidth - lineWidth) / 2;
  const signature = checklist.signatureUrl ? await loadPhoto(checklist.signatureUrl) : null;
  if (signature) {
    const maxW = lineWidth;
    const maxH = 28;
    const scale = Math.min(maxW / signature.width, maxH / signature.height);
    const width = signature.width * scale;
    const height = signature.height * scale;
    doc.addImage(signature.data, 'JPEG', (pageWidth - width) / 2, y + 7 + (maxH - height), width, height);
  } else {
    doc.setFont(F, 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(checklist.signatureUrl ? 'Assinatura indisponível' : 'Sem assinatura (aplicativo anterior à assinatura)', pageWidth / 2, y + 24, { align: 'center' });
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(lineX, y + 36, lineX + lineWidth, y + 36);
  doc.setFont(F, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  doc.text(signerName, pageWidth / 2, y + 41, { align: 'center' });
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(`Concluída em ${formatDateTime(checklist.completedAt)}`, pageWidth / 2, y + 45, { align: 'center' });
  y += signatureBlock + 4;

  // ── Conferência do responsável (Supervisor, TST ou gestor) ──
  // Assinatura digital: selo "Documento assinado digitalmente" com QR Code e código para conferir na página pública.
  // As antigas (imagem desenhada) continuam como antes.
  // Excluídas não entram no PDF.
  const reviews = (checklist.signatures ?? []).filter((r) => !r.revokedAt);
  const stampHeight = 36;
  y = pdf.ensure(y + 4, stampHeight + 14);
  pdf.section('Conferência do responsável', y - 5);
  if (!reviews.length) {
    doc.setFont(F, 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text('Aguardando a assinatura de um responsável.', MARGIN, y + 11);
    y += 18;
  } else {
    const origin = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '');
    const gap = 6;
    const slot = (contentWidth - gap) / 2;
    const images = await Promise.all(reviews.map((r) => (r.method !== 'AVANCADA' && r.imageUrl ? loadPhoto(r.imageUrl) : Promise.resolve(null))));
    y += 4;
    reviews.forEach((r, i) => {
      const column = i % 2;
      if (column === 0 && i > 0) y += stampHeight + gap;
      if (column === 0) y = pdf.ensure(y, stampHeight + 2);
      const x = MARGIN + column * (slot + gap);
      const problem = r.seal === 'INVALIDO' ? 'SELO NÃO CONFERE: REGISTRO ALTERADO' : r.intact === false ? 'CHECKLIST ALTERADO DEPOIS DA ASSINATURA' : null;
      doc.setDrawColor(...(problem ? DANGER : LINE)).setFillColor(255, 255, 255).setLineWidth(0.3);
      doc.roundedRect(x, y, slot, stampHeight, 2, 2, 'FD');
      if (r.method === 'AVANCADA' && r.code) {
        const url = `${origin}/assinatura/${r.code}`;
        const qr = qrPng(url, 240);
        const qrSize = 26;
        if (qr) doc.addImage(qr, 'PNG', x + slot - qrSize - 4, y + (stampHeight - qrSize) / 2, qrSize, qrSize);
        const tx = x + 4;
        const maxText = slot - qrSize - 12;
        drawMark(doc, tx, y + 4, 6);
        doc.setFont(F, 'bold');
        doc.setFontSize(6);
        doc.setTextColor(...MUTED);
        doc.text(['DOCUMENTO ASSINADO', 'DIGITALMENTE'], tx + 8, y + 6.2, { lineHeightFactor: 1.25 });
        doc.setFontSize(9.5);
        doc.setTextColor(...TEXT);
        doc.text(doc.splitTextToSize(r.userName, maxText)[0] as string, tx, y + 15);
        doc.setFont(F, 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(...MUTED);
        doc.text(doc.splitTextToSize(r.roleLabel ?? r.role, maxText)[0] as string, tx, y + 19.5);
        doc.text(`Data: ${formatDateTime(r.signedAt, true)}`, tx, y + 23.5);
        doc.setTextColor(...TEXT);
        doc.text(`Código: ${r.code}`, tx, y + 27.5);
        doc.setTextColor(...MUTED);
        doc.setFontSize(6.5);
        doc.text(doc.splitTextToSize(`Verifique em ${origin.replace(/^https?:\/\//, '')}/assinatura`, maxText)[0] as string, tx, y + 31.5);
      } else {
        const cx = x + slot / 2;
        const img = images[i];
        if (img) {
          const scale = Math.min(60 / img.width, 16 / img.height);
          doc.addImage(img.data, 'JPEG', cx - (img.width * scale) / 2, y + 3 + (16 - img.height * scale), img.width * scale, img.height * scale);
        }
        doc.setDrawColor(148, 163, 184);
        doc.line(cx - 35, y + 21, cx + 35, y + 21);
        doc.setFont(F, 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...TEXT);
        doc.text(r.userName, cx, y + 25.5, { align: 'center' });
        doc.setFontSize(7);
        doc.setTextColor(...MUTED);
        doc.text(`${r.roleLabel ?? r.role} · assinado em ${formatDateTime(r.signedAt)}`, cx, y + 29.5, { align: 'center' });
        if (r.contentHash) doc.text(`Assinatura desenhada · conteúdo ${r.contentHash.slice(0, 16)}…`, cx, y + 33, { align: 'center' });
      }
      if (problem) {
        doc.setFont(F, 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...DANGER);
        doc.text(problem, x + 4, y + stampHeight - 1.5);
      }
    });
    y += stampHeight + 6;
    doc.setFont(F, 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize('Assinatura eletrônica avançada (Lei 14.063/2020): o responsável confirmou a senha da própria conta ao assinar. Aponte a câmera para o QR Code ou digite o código para conferir quem assinou, quando e se o checklist continua igual.', contentWidth), MARGIN, y);
    y += 8;
  }

  // ── Fotos ──
  // Cada foto do item (até 3) ocupa um quadro, com a legenda do item.
  const withPhotos = answers.flatMap((answer) => {
    const list = answerPhotoList(answer);
    return list.map((url, i) => ({ answer, url, label: list.length > 1 ? ` (foto ${i + 1} de ${list.length})` : '' }));
  });
  if (withPhotos.length) {
    const photos = await Promise.all(withPhotos.map((p) => loadPhoto(photoAtWidth(p.url, 900))));
    const columnWidth = (contentWidth - 6) / 2;
    const boxHeight = 62;
    y = pdf.section('Fotos', pdf.newPage(), plural(withPhotos.length, 'foto', 'fotos')) + 2;
    withPhotos.forEach(({ answer, label }, index) => {
      const column = index % 2;
      if (column === 0 && index > 0) y += boxHeight + 12;
      if (column === 0) y = pdf.ensure(y, boxHeight + 12);
      const x = MARGIN + column * (columnWidth + 6);
      const photo = photos[index];
      if (photo) {
        const scale = Math.min(columnWidth / photo.width, boxHeight / photo.height);
        const width = photo.width * scale;
        const height = photo.height * scale;
        doc.setFillColor(...SOFT).roundedRect(x, y, columnWidth, boxHeight, 2, 2, 'F');
        doc.addImage(photo.data, 'JPEG', x + (columnWidth - width) / 2, y + (boxHeight - height) / 2, width, height);
      } else {
        doc.setFillColor(...SOFT).setDrawColor(...LINE).roundedRect(x, y, columnWidth, boxHeight, 2, 2, 'FD');
        doc.setFont(F, 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...MUTED);
        doc.text('Foto indisponível', x + columnWidth / 2, y + boxHeight / 2, { align: 'center' });
      }
      doc.setFont(F, 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...TEXT);
      const caption = doc.splitTextToSize(`${answer.itemText || answer.item?.text || 'Item'}${label} · ${answerLabel(answer).replace(/ · (\d+ fotos|Foto) \(ver página de fotos\)/, '').replace(/(\d+ fotos|Foto) \(ver página de fotos\)/, 'Foto')}`, columnWidth);
      doc.text(caption.slice(0, 2), x, y + boxHeight + 4);
    });
  }

  pdf.save(pdfFileName(checklist), { title: `Inspeção · ${templateName} · ${vehicle?.plate ?? ''}`.trim(), company: context.companyName, generatedBy: context.generatedBy });
}

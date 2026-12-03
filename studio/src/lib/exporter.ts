import type { Suggestion } from '@/types';

export async function exportToTxt(text: string, suggestions: Suggestion[]): Promise<void> {
  const applied = suggestions.filter(s => s.status === 'accepted' && s.original !== s.corrected);
  let result = text;

  // Apply accepted suggestions (from end to start to preserve offsets)
  const sorted = [...applied].sort((a, b) => b.start - a.start);
  for (const s of sorted) {
    result = result.slice(0, s.start) + s.corrected + result.slice(s.end);
  }

  const auditLog = applied.map(s =>
    `[${s.category}] '${s.original}' → '${s.corrected}'\n  ${s.reason}`
  ).join('\n\n');

  const full = result + '\n\n' + '─'.repeat(40) + '\n교정 감사 로그\n' + '─'.repeat(40) + '\n' + auditLog;

  const blob = new Blob([full], { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, '교정본.txt');
}

export async function exportToDocx(text: string, suggestions: Suggestion[]): Promise<void> {
  const { Document, Paragraph, TextRun, Packer, Table, TableRow, TableCell, WidthType } = await import('docx');

  const applied = suggestions.filter(s => s.status === 'accepted' && s.original !== s.corrected);
  let result = text;
  const sorted = [...applied].sort((a, b) => b.start - a.start);
  for (const s of sorted) {
    result = result.slice(0, s.start) + s.corrected + result.slice(s.end);
  }

  const bodyParagraphs = result.split('\n').map(line =>
    new Paragraph({ children: [new TextRun({ text: line, font: 'Malgun Gothic', size: 24 })] })
  );

  const auditRows = applied.map(s =>
    new TableRow({
      children: [
        new TableCell({ children: [new Paragraph(s.category)] }),
        new TableCell({ children: [new Paragraph(s.original)] }),
        new TableCell({ children: [new Paragraph(s.corrected)] }),
        new TableCell({ children: [new Paragraph(s.reason)] }),
      ]
    })
  );

  const auditTable = auditRows.length > 0 ? [
    new Paragraph({ children: [new TextRun({ text: '\n교정 감사 로그', bold: true, size: 24 })] }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: ['분류', '원문', '교정', '사유'].map(h =>
            new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })] })
          ),
          tableHeader: true,
        }),
        ...auditRows,
      ]
    })
  ] : [];

  const doc = new Document({
    sections: [{
      children: [...bodyParagraphs, ...auditTable],
    }]
  });

  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, '교정본.docx');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

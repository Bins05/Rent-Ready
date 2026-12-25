const park = 'Maybunga Rainforest Park';
export async function downloadReport(type, title, rows) {
  const filename = 'MRP-' + title.replace(/[^a-z0-9]+/gi, '-');
  if (type === 'excel') {
    const { default: write } = await import('write-excel-file/browser');
    const sheet = [[park], [title], ...rows, [], ['Prepared by', '', 'Checked by']].map((row, i) =>
      row.map((value) => ({
        value: value ?? '',
        type: typeof value === 'number' ? Number : String,
        fontWeight: i < 3 ? 'bold' : 'normal'
      }))
    );
    return write(sheet, { columns: rows[0].map(() => ({ width: 24 })) }).toFile(filename + '.xlsx');
  }
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable')
  ]);
  const doc = new jsPDF({ orientation: rows[0].length > 5 ? 'landscape' : 'portrait' });
  const img = new Image();
  img.src = '/pasig.png';
  await img.decode();
  doc.addImage(img, 'PNG', 14, 10, 38, 14);
  doc.setTextColor(24, 57, 110);
  doc.setFontSize(15);
  doc.text(park, 58, 16);
  doc.setFontSize(10);
  doc.text(title, 58, 23);
  autoTable(doc, {
    startY: 30,
    head: [rows[0]],
    body: rows.slice(1),
    styles: { fontSize: 9, cellPadding: 2.6 },
    headStyles: { fillColor: [32, 88, 180] }
  });
  let y = doc.lastAutoTable.finalY + 18;
  if (y > doc.internal.pageSize.height - 10) {
    doc.addPage();
    y = 25;
  }
  doc.text('Prepared by __________________', 14, y);
  doc.text('Checked by __________________', 110, y);
  doc.save(filename + '.pdf');
}

import type { Row } from "write-excel-file/universal";
import { coverage, statementRows, type Statement } from "./statementRows";

function title(data: Statement, sw: boolean) {
  return data.name + (data.combined ? (sw ? " · Matawi yote hai" : " · All active branches") : "") +
    " · " + data.from + " - " + data.through + " · TZS";
}

export async function download(data: Statement, sw: boolean, kind: "pdf" | "xlsx") {
  const sections = statementRows(data, sw);
  const filename = "DukaPilot-" + data.from + "-" + data.through + "." + kind;
  const heading = title(data, sw);
  const branches = coverage(data, sw);
  if (kind === "xlsx") {
    const { default: write } = await import("write-excel-file/universal");
    const rows: Row[] = [[{ value: "DukaPilot", fontWeight: "bold" }], [{ value: heading, columnSpan: 3 }]];
    for (const branch of branches) rows.push([{ value: branch, columnSpan: 3 }]);
    for (const section of sections) {
      rows.push([], [{ value: section.title, fontWeight: "bold", backgroundColor: "#D1FAE5" }, ...(section.columns || ["TZS"])]);
      if (section.note) rows.push([{ value: section.note, columnSpan: 3, wrap: true, height: 36 }]);
      for (const [label, value, second] of section.rows) {
        rows.push([label, { value, format: "#,##0" }, second === undefined ? null : { value: second, format: "#,##0" }]);
      }
    }
    const blob = await write(rows, { sheet: sw ? "Taarifa" : "Statements", columns: [{ width: 46 }, { width: 22 }, { width: 22 }] }).toBlob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return;
  }
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ format: "a4", unit: "mm" });
  let y = 0;
  const header = () => {
    pdf.setFont("helvetica", "bold").setFontSize(15).setTextColor("#065F46").text("DukaPilot", 16, 17);
    pdf.setFontSize(9).text(String(pdf.getNumberOfPages()), 194, 17, { align: "right" });
    pdf.setFont("helvetica", "normal").setTextColor("#334155");
    const lines = pdf.splitTextToSize(heading, 176);
    pdf.text(lines, 16, 24);
    y = 26 + lines.length * 5;
  };
  const space = (h: number) => { if (y + h > 282) { pdf.addPage(); header(); } };
  const note = (value: string) => {
    pdf.setFontSize(9).setFont("helvetica", "normal").setTextColor("#475569");
    const lines: string[] = pdf.splitTextToSize(value, 176);
    for (const line of lines) { space(5); pdf.text(line, 16, y); y += 5; }
  };
  header();
  branches.forEach(note);
  for (const section of sections) {
    space(17 + (section.note ? 12 : 0) + section.rows.length * 7);
    y += 5;
    pdf.setFontSize(11).setFont("helvetica", "bold").setTextColor("#065F46").text(section.title, 16, y);
    section.columns?.forEach((label, i) => pdf.setFontSize(9).text(label, 145 + i * 49, y, { align: "right" }));
    y += 6;
    if (section.note) note(section.note);
    section.rows.forEach(([label, value, second], i) => {
      space(7);
      if (i % 2 === 0) pdf.setFillColor("#F1F5F9").rect(15, y - 3, 180, 7, "F");
      pdf.setFont("helvetica", i === section.rows.length - 1 ? "bold" : "normal").setFontSize(10).setTextColor("#0F172A");
      pdf.text(label, 16, y + 2);
      pdf.text(value.toLocaleString("en-GB"), second === undefined ? 194 : 145, y + 2, { align: "right" });
      if (second !== undefined) pdf.text(second.toLocaleString("en-GB"), 194, y + 2, { align: "right" });
      y += 7;
    });
    y += 3;
  }
  pdf.save(filename);
}

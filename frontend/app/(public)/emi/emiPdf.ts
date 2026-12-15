import {
    EmiInputs,
    EmiResult,
    MODES,
    MON,
    dstr,
    isoDate,
    parseDate,
    rs,
    spanLabel,
} from "./emiUtils";

const PUR: [number, number, number] = [95, 4, 187];
const LAV: [number, number, number] = [191, 151, 230];
const TINT: [number, number, number] = [243, 236, 252];
const INK: [number, number, number] = [26, 16, 48];
const MUTE: [number, number, number] = [94, 86, 112];

async function loadLogoDataUrl(): Promise<string | null> {
    try {
        const res = await fetch("/images/vidyaloans-logo-transparent.png");
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

export async function generateEmiPdf(o: EmiInputs, r: EmiResult): Promise<void> {
    const win = window as unknown as {
        jspdf?: { jsPDF?: new (opts: Record<string, unknown>) => any };
    };
    const JsPDF = win.jspdf?.jsPDF;
    if (!JsPDF) {
        throw new Error("PDF library not loaded yet.");
    }

    const logoDataUrl = await loadLogoDataUrl();
    const doc = new JsPDF({ unit: "pt", format: "a4" });
    const W = doc.internal.pageSize.getWidth();
    const M = 40;

    doc.setFillColor(...PUR);
    doc.rect(0, 0, W, 96, "F");
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(M, 16, 64, 64, 8, 8, "F");
    if (logoDataUrl) {
        doc.addImage(logoDataUrl, "PNG", M + 5, 21, 54, 54);
    }

    doc.setTextColor(...LAV);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("V I D Y A   L O A N S", M + 80, 38);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(20);
    doc.text("EMI & repayment schedule", M + 80, 62);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(230, 216, 250);
    doc.text("Generated " + dstr(new Date()), M + 80, 78);

    let y = 124;
    doc.setTextColor(...MUTE);
    doc.setFontSize(10);
    doc.text("Monthly EMI", M, y);
    doc.setTextColor(...PUR);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(30);
    doc.text(rs(r.paidOff ? 0 : r.emi), M, y + 30);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(
        r.paidOff
            ? `Paid off during the moratorium  ·  total payable ${rs(r.paid)}`
            : `for ${r.n} months from ${MON[r.emiStart.getMonth()]} ${r.emiStart.getFullYear()}  ·  total payable ${rs(r.paid)}`,
        M,
        y + 48
    );

    const figs: Array<[string, string]> = [
        ["Interest added while studying", rs(Math.max(0, r.cap))],
        ["Balance when EMI starts", rs(r.B)],
        ["Total interest", rs(r.ti)],
        ["Debt-free by", r.end ? MON[r.end.getMonth()] + " " + r.end.getFullYear() : "-"],
    ];
    y += 70;
    const cw = (W - 2 * M) / 4;
    doc.setDrawColor(...PUR);
    doc.setLineWidth(2);
    doc.line(M, y, W - M, y);
    figs.forEach(([l, v], i) => {
        doc.setFontSize(8.5);
        doc.setTextColor(...MUTE);
        doc.text(l, M + i * cw, y + 16);
        doc.setFontSize(13);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...(i === 0 ? PUR : INK));
        doc.text(v, M + i * cw, y + 34);
        doc.setFont("helvetica", "normal");
    });

    y += 54;
    const det = [
        ["Loan amount", rs(o.amt)],
        ["Interest rate", o.rate + "% p.a."],
        ["First due date", dstr(parseDate(o.start))],
        ["Course duration", spanLabel(Math.round(o.course * 12))],
        ["Moratorium", o.mor + " months (course + 1 year)"],
        ["Paid during moratorium", o.mor > 0 ? (o.mode === "part" ? rs(o.part) + " a month" : MODES[o.mode]) : "-"],
        ["Repayment period", o.ten + " months (" + spanLabel(o.ten) + ")"],
        ["EMI basis", o.ovr > 0 ? "Lender EMI entered (formula: " + rs(r.calc) + ")" : "Calculated"],
    ];
    doc.autoTable({
        startY: y,
        body: det,
        theme: "plain",
        margin: { left: M, right: M },
        styles: { fontSize: 9.5, cellPadding: 4, textColor: INK },
        columnStyles: { 0: { textColor: MUTE, cellWidth: 150 }, 1: { fontStyle: "bold" } },
        alternateRowStyles: { fillColor: TINT },
    });

    doc.autoTable({
        startY: doc.lastAutoTable.finalY + 18,
        head: [["#", "Due date", "Phase", "Payment", "Principal", "Interest", "Balance"]],
        body: r.rows.map((x, i) => [
            i + 1,
            dstr(x.d),
            x.ph,
            rs(x.pay),
            (x.prin < 0 ? "-" : "") + rs(Math.abs(x.prin)),
            rs(x.int),
            rs(x.bal),
        ]),
        margin: { left: M, right: M, top: 50, bottom: 44 },
        styles: { fontSize: 8.5, cellPadding: 3.5, textColor: INK, lineColor: [231, 222, 243], lineWidth: 0.5 },
        headStyles: { fillColor: PUR, textColor: 255, fontStyle: "bold" },
        columnStyles: {
            0: { halign: "right", cellWidth: 26 },
            3: { halign: "right" },
            4: { halign: "right" },
            5: { halign: "right" },
            6: { halign: "right" },
        },
        didParseCell: (d: any) => {
            if (d.section === "head" && (d.column.index === 0 || d.column.index > 2)) {
                d.cell.styles.halign = "right";
            }
            if (d.section === "body" && d.row.raw[2] === "Moratorium") {
                d.cell.styles.fillColor = TINT;
            }
        },
        didDrawPage: () => {
            const H = doc.internal.pageSize.getHeight();
            doc.setFillColor(...PUR);
            doc.rect(0, H - 26, W, 26, "F");
            doc.setFontSize(8);
            doc.setTextColor(230, 216, 250);
            doc.text("VidyaLoans · Estimate for planning, not a loan offer. Lender figures may differ.", M, H - 10);
            doc.text("Page " + doc.internal.getNumberOfPages(), W - M, H - 10, { align: "right" });
        },
    });

    if (logoDataUrl && doc.GState) {
        const PH = doc.internal.pageSize.getHeight();
        const ws = 300;
        const wh = (ws * 400) / 394;
        for (let p = 1; p <= doc.internal.getNumberOfPages(); p++) {
            doc.setPage(p);
            doc.saveGraphicsState();
            doc.setGState(new doc.GState({ opacity: 0.07 }));
            doc.addImage(logoDataUrl, "PNG", (W - ws) / 2, (PH - wh) / 2 + 20, ws, wh, "wm");
            doc.restoreGraphicsState();
        }
    }

    doc.save(`VidyaLoans-EMI-schedule-${isoDate(new Date())}.pdf`);
}

import crypto from "node:crypto";

export interface CleaningPdfReportInput {
  reportCode: string;
  deviceId: string;
  cleaningEventId: string;
  eventType: "filter_cleaning" | "chamber_cleaning";
  cleaningTimestampIso: string;
  cleaningCycleCount: number;
  cyclesSinceChamberCleaning: number;
  chamberThreshold: number;
  cleaningOutcome: string;
  sensorReadings: {
    beforeFlowLpm: number | null;
    afterFlowLpm: number | null;
    latestFlowLpm: number | null;
    filterLoadPercent: number | null;
    readingCount: number;
    lastReadingAtIso: string | null;
  };
  microfiberCollection: {
    measuredWeightGrams: number | null;
    chamberEmptied: boolean;
    notes: string | null;
  };
  aiObservation: string | null;
  dataAvailabilityNotes: string[];
  generatedAtIso: string;
}

function sanitizePdfText(text: string): string {
  // Replace non-ASCII chars cleanly for standard PDF WinAnsiEncoding Helvetica
  return text
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars = 84): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

interface TextLineSpec {
  text: string;
  bold?: boolean;
  size?: number;
  colorRgb?: [number, number, number];
  gapAfter?: number;
}

function buildReportLines(input: CleaningPdfReportInput): TextLineSpec[] {
  const lines: TextLineSpec[] = [];
  const addHeading = (title: string) => {
    lines.push({ text: title, bold: true, size: 11, colorRgb: [0.06, 0.46, 0.43], gapAfter: 4 });
  };
  const addKv = (label: string, value: string) => {
    const wrapped = wrapText(`${label}: ${value}`, 86);
    for (let i = 0; i < wrapped.length; i++) {
      lines.push({
        text: wrapped[i]!,
        size: 9.5,
        colorRgb: [0.12, 0.16, 0.22],
        gapAfter: i === wrapped.length - 1 ? 3 : 2,
      });
    }
  };

  lines.push({
    text: "MICROTRAP - OFFICIAL CLEANING & FILTRATION REPORT",
    bold: true,
    size: 14,
    colorRgb: [0.05, 0.35, 0.48],
    gapAfter: 3,
  });
  lines.push({
    text: "From Waste to Wellness | Non-PII Authorised Environmental & Maintenance Record",
    size: 9,
    colorRgb: [0.35, 0.42, 0.48],
    gapAfter: 10,
  });

  addHeading("1. REPORT & EVENT IDENTIFICATION");
  addKv("Report ID", input.reportCode);
  addKv("Device ID", input.deviceId);
  addKv("Cleaning Event ID", input.cleaningEventId);
  addKv(
    "Event Type",
    input.eventType === "chamber_cleaning"
      ? "Collection Chamber Emptying & Verification"
      : "Filter Mesh Cleaning Cycle",
  );
  addKv("Cleaning Date & Time (UTC)", input.cleaningTimestampIso);
  addKv("Cleaning Outcome", input.cleaningOutcome);
  lines.push({ text: "", size: 6, gapAfter: 4 });

  addHeading("2. SENSOR READINGS (ESP8266 / YF-S201)");
  addKv(
    "Flow Before Cleaning",
    input.sensorReadings.beforeFlowLpm !== null
      ? `${input.sensorReadings.beforeFlowLpm.toFixed(2)} L/min`
      : "Unavailable (no pre-cleaning sensor sample recorded)",
  );
  addKv(
    "Flow After Cleaning",
    input.sensorReadings.afterFlowLpm !== null
      ? `${input.sensorReadings.afterFlowLpm.toFixed(2)} L/min`
      : "Unavailable (no post-cleaning sensor sample recorded)",
  );
  addKv(
    "Latest Available Flow",
    input.sensorReadings.latestFlowLpm !== null
      ? `${input.sensorReadings.latestFlowLpm.toFixed(2)} L/min`
      : "Unavailable",
  );
  addKv(
    "Filter Condition / Clogging Load",
    input.sensorReadings.filterLoadPercent !== null
      ? `${input.sensorReadings.filterLoadPercent.toFixed(1)}% (threshold: 80% brush trigger)`
      : "Unavailable",
  );
  addKv("Recorded Sensor Samples Used", String(input.sensorReadings.readingCount));
  addKv("Last Sensor Timestamp", input.sensorReadings.lastReadingAtIso ?? "Unavailable");
  lines.push({ text: "", size: 6, gapAfter: 4 });

  addHeading("3. CLEANING CYCLE & MICROFIBER COLLECTION");
  addKv("Total Filter Cleaning Cycles", String(input.cleaningCycleCount));
  addKv(
    "Cycles Since Last Chamber Cleaning",
    `${input.cyclesSinceChamberCleaning} / ${input.chamberThreshold}`,
  );
  addKv("Chamber Emptied Confirmed", input.microfiberCollection.chamberEmptied ? "Yes" : "No");
  addKv(
    "Collected Microfiber Mass",
    input.microfiberCollection.measuredWeightGrams !== null
      ? `${input.microfiberCollection.measuredWeightGrams.toFixed(2)} g (measured/user-reported)`
      : "Not measured / not entered (never fabricated)",
  );
  if (input.microfiberCollection.notes) {
    addKv("Event Notes", input.microfiberCollection.notes);
  }
  lines.push({ text: "", size: 6, gapAfter: 4 });

  addHeading("4. AI ANALYSIS OBSERVATIONS & DATA AVAILABILITY");
  addKv(
    "AI Observations",
    input.aiObservation ??
      "No verified AI analysis stored for this device/scope yet. Run AI analysis when sufficient sensor and cleaning history exists.",
  );
  for (const note of input.dataAvailabilityNotes) {
    addKv("Data Note", note);
  }
  lines.push({ text: "", size: 6, gapAfter: 6 });

  lines.push({
    text: `Generated at (UTC): ${input.generatedAtIso} | Privacy: Personal user identifiers excluded.`,
    size: 8.5,
    colorRgb: [0.4, 0.45, 0.5],
    gapAfter: 2,
  });

  return lines;
}

export function generateCleaningPdfReport(input: CleaningPdfReportInput): {
  pdfBuffer: Buffer;
  base64: string;
  checksumSha256: string;
} {
  if (!input.reportCode || !input.deviceId || !input.cleaningEventId) {
    throw new Error(
      "Missing required identifiers (reportCode, deviceId, cleaningEventId) for PDF.",
    );
  }

  const lines = buildReportLines(input);
  const commands: string[] = [];
  // Top accent bar
  commands.push("0.06 0.46 0.43 rg 40 762 515 4 re f");

  let y = 742;
  for (const spec of lines) {
    if (y < 48) break;
    const size = spec.size ?? 10;
    const font = spec.bold ? "/F2" : "/F1";
    const [r, g, b] = spec.colorRgb ?? [0.1, 0.1, 0.1];
    if (spec.text.length > 0) {
      commands.push("BT");
      commands.push(`${font} ${size.toFixed(1)} Tf`);
      commands.push(`${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg`);
      commands.push(`1 0 0 1 42 ${y.toFixed(1)} Tm`);
      commands.push(`(${sanitizePdfText(spec.text)}) Tj`);
      commands.push("ET");
    }
    y -= size + (spec.gapAfter ?? 3);
  }

  const contentStream = commands.join("\n");
  const contentBytes = Buffer.byteLength(contentStream, "utf8");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${contentBytes} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n%\xFF\xFF\xFF\xFF\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]!).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const pdfBuffer = Buffer.from(pdf, "latin1");
  const checksumSha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  const base64 = pdfBuffer.toString("base64");

  return { pdfBuffer, base64, checksumSha256 };
}

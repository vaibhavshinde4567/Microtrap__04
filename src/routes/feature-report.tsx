import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, FileText, Printer, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/common";
import { FEATURE_REPORT_META, FEATURE_REPORT_SECTIONS } from "@/lib/feature-report-data";

export const Route = createFileRoute("/feature-report")({
  head: () => ({
    meta: [
      { title: "MicroTrap Feature Inventory & Executive Report (PDF)" },
      {
        name: "description",
        content:
          "Printable MicroTrap executive architecture and implemented feature summary for Team Aqua Nova.",
      },
    ],
  }),
  component: FeatureReportPage,
});

function FeatureReportPage() {
  const [paperSize, setPaperSize] = useState<"A4" | "letter">("A4");
  const totalFeatures = FEATURE_REPORT_SECTIONS.reduce((sum, s) => sum + s.items.length, 0);
  const generatedDate = new Date().toLocaleDateString("en-IN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-3 text-slate-900 dark:bg-slate-950 sm:px-6 print:bg-white print:p-0">
      <style>{`@page { size: ${paperSize}; margin: 12mm; }`}</style>

      {/* Non-printing Toolbar */}
      <div className="no-print mx-auto mb-5 flex max-w-5xl flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-soft">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to App
          </Link>
          <div>
            <p className="text-xs font-bold text-foreground">Executive Feature Report</p>
            <p className="text-[11px] text-muted-foreground">
              Choose paper format and click Print / Save as PDF
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border bg-muted p-1 text-xs">
            <button
              type="button"
              onClick={() => setPaperSize("A4")}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                paperSize === "A4"
                  ? "bg-card text-foreground shadow-soft"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              A4
            </button>
            <button
              type="button"
              onClick={() => setPaperSize("letter")}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                paperSize === "letter"
                  ? "bg-card text-foreground shadow-soft"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              US Letter
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => window.print()}
            className="min-h-[40px] gap-1.5 bg-teal-700 text-white hover:bg-teal-800"
          >
            <Printer className="h-4 w-4" />
            Print / Save as PDF
          </Button>
        </div>
      </div>

      {/* Printable Branded Executive Document */}
      <article className="print-document mx-auto max-w-5xl rounded-3xl border border-slate-200 bg-white shadow-soft overflow-hidden print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Executive Masthead */}
        <header className="bg-gradient-to-r from-[#062033] via-[#0b3847] to-[#0f766e] px-8 py-7 text-white print-avoid-break">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="rounded-2xl bg-white/10 p-2 backdrop-blur-sm">
                <Logo className="h-11 w-11" />
              </div>
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-200">
                  {FEATURE_REPORT_META.documentCode} · {FEATURE_REPORT_META.subtitle}
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                  {FEATURE_REPORT_META.title}
                </h1>
                <p className="mt-1.5 text-xs text-cyan-100/90">
                  {FEATURE_REPORT_META.organization}
                </p>
              </div>
            </div>

            <div className="shrink-0 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-right text-[11px]">
              <p className="font-semibold text-cyan-100">Generated {generatedDate}</p>
              <p className="mt-0.5 font-mono text-cyan-200">
                {FEATURE_REPORT_SECTIONS.length} Domains · {totalFeatures} Capabilities
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-2.5 border-t border-white/15 pt-4 text-xs sm:grid-cols-3">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-cyan-200/80">
                Engineering Team
              </span>
              <span className="font-semibold text-white">
                {FEATURE_REPORT_META.authors.join(" · ")}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-cyan-200/80">
                Active Sensor Architecture
              </span>
              <span className="font-semibold text-white">
                {FEATURE_REPORT_META.hardwareProfile}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-cyan-200/80">
                Zero-Cost Stack
              </span>
              <span className="font-semibold text-white">
                PostgreSQL + Drizzle ORM + n8n + Brevo SMTP/API
              </span>
            </div>
          </div>
        </header>

        {/* Executive Overview & Quick Section Index */}
        <div className="space-y-7 p-8">
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 print-avoid-break">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal-800">
              <FileText className="h-4 w-4" />
              Executive Summary &amp; Section Index
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              This report documents the complete set of production-implemented capabilities across
              the MicroTrap smart microfibre filtration platform—spanning role-isolated access
              control, Company QR onboarding, flow-sensor telemetry ingestion via ESP8266 and n8n,
              chamber maintenance escalation, industrial chain-of-custody tracking, and non-PII
              government compliance oversight.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURE_REPORT_SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs transition hover:border-teal-500"
                >
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-700 font-mono text-[11px] font-bold text-white">
                    {sec.number}
                  </span>
                  <span className="font-semibold text-slate-800 line-clamp-1">{sec.title}</span>
                </a>
              ))}
            </div>
          </section>

          {/* 6 Feature Inventory Sections */}
          {FEATURE_REPORT_SECTIONS.map((section) => (
            <section key={section.id} id={section.id} className="space-y-3 print-avoid-break">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-teal-700/20 pb-2">
                <div className="flex items-baseline gap-2.5">
                  <span className="font-mono text-sm font-extrabold text-teal-700">
                    SECTION {section.number}
                  </span>
                  <h2 className="font-display text-lg font-bold text-slate-900">{section.title}</h2>
                </div>
                <span className="text-[11px] font-medium text-slate-500">{section.subtitle}</span>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {section.items.map((item) => (
                  <div
                    key={item.name}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 print-avoid-break"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                        {item.name}
                      </h3>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                        {item.scope}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                      {item.details}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {/* Scientific Honesty & Data Integrity Notice */}
          <footer className="rounded-2xl border border-teal-700/20 bg-teal-50/60 p-4 text-[11px] text-slate-700 print-avoid-break">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <div className="space-y-1">
                <p className="font-bold text-slate-900">
                  Data Provenance &amp; Scientific Honesty Standard
                </p>
                <p className="leading-relaxed">
                  MicroTrap strictly separates <strong>Measured</strong> telemetry (YF-S201 flow
                  rate L/min, physically weighed collection batches), <strong>Estimated</strong>{" "}
                  indicators (flow-derived mesh load %, washes remaining), and{" "}
                  <strong>User-entered</strong> weights (dried household fibre logs). Capture
                  efficiency percentages are never fabricated prior to certified laboratory testing.
                </p>
              </div>
            </div>
          </footer>
        </div>
      </article>
    </div>
  );
}

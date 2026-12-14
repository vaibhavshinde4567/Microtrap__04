import type { DataProvenance } from "@/lib/microtrap-logic";
import { useAppLocale } from "@/lib/i18n";

const PROVENANCE_COLOR: Record<DataProvenance, string> = {
  Measured: "text-primary",
  Estimated: "text-warn",
  "User-entered": "text-deep",
};

export function ProvenanceTag({ type, extra }: { type: DataProvenance; extra?: string }) {
  const { t } = useAppLocale();
  const label =
    type === "Measured" ? t("measured") : type === "Estimated" ? t("estimated") : t("userEntered");

  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider ${PROVENANCE_COLOR[type]}`}
    >
      <span>{label}</span>
      {extra ? <span className="font-normal text-muted-foreground">· {extra}</span> : null}
    </span>
  );
}

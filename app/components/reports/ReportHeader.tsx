// components/reports/ReportHeader.tsx
//
// Report page header in the shared report theme (gradient hero with
// "All Reports", Print / PDF and Excel buttons).

"use client";

import React from "react";
import { Icon } from "@iconify/react";
import { ReportHero, reportHeroButton, reportHeroSolidButton } from "./ReportTheme";

interface ReportHeaderProps {
  title: string;
  subtitle: string;
  onExportPdf: () => void;
  onExportExcel: () => void;
  isProcessing: "pdf" | "xlsx" | null;
  /** Iconify icon for the hero tile. */
  icon?: string;
}

export const ReportHeader: React.FC<ReportHeaderProps> = ({
  title,
  subtitle,
  onExportPdf,
  onExportExcel,
  isProcessing,
  icon = "tabler:report-analytics",
}) => {
  return (
    <ReportHero
      title={title}
      subtitle={subtitle}
      icon={icon}
      actions={
        <>
          <button
            type="button"
            disabled={isProcessing !== null}
            onClick={onExportPdf}
            className={reportHeroButton}
          >
            <Icon
              icon={isProcessing === "pdf" ? "svg-spinners:180-ring-with-bg" : "tabler:printer"}
              className="h-4.5 w-4.5"
            />
            Print / PDF
          </button>
          <button
            type="button"
            disabled={isProcessing !== null}
            onClick={onExportExcel}
            className={reportHeroSolidButton}
          >
            <Icon
              icon={isProcessing === "xlsx" ? "svg-spinners:180-ring-with-bg" : "tabler:file-spreadsheet"}
              className="h-4.5 w-4.5"
            />
            Export Excel
          </button>
        </>
      }
    />
  );
};

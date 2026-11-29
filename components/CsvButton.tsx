"use client";
import { Download } from "lucide-react";
import { toCsv } from "@/lib/quant";
export default function CsvButton({ name, rows, label = "Download CSV" }: { name: string; rows: (string | number | null)[][]; label?: string }) {
  return <button className="btn alt sm" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv" })); a.download = name; a.click(); }}><Download size={14} />{label}</button>;
}

import type { Metadata } from "next";
import { OperationHistory } from "@/components/operation-history";
import { PocketShell } from "@/components/pocket-shell";
import { readScreenDataState } from "@/lib/screen-state";

export const metadata: Metadata = {
  title: "История операций — Карман",
  description: "Записанные расходы по датам",
};

export default async function HistoryPage({ searchParams }: PageProps<"/history">) {
  const { state, type } = await searchParams;
  const matched = readScreenDataState(state);
  const preview = state === "success" || matched !== "success" ? matched : undefined;

  return (
    <PocketShell title="История операций" currentSection="history">
      <OperationHistory key={preview ?? "live"} preview={preview} filterParam={type} />
    </PocketShell>
  );
}

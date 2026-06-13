import { getCorrectionRule, upsertCorrectionRule } from "../../db/database";
import type { ParsedItemDraft } from "./zhipuVision";

type ManualFix = {
  name: string;
  buy_date: string;
};

export async function applyLocalCorrections(draft: ParsedItemDraft): Promise<ParsedItemDraft> {
  let name = draft.name;
  let buyDate = draft.buy_date;

  if (name) {
    const corrected = await getCorrectionRule("name", name);
    if (corrected) name = corrected;
  }

  if (buyDate) {
    const correctedDate = await getCorrectionRule("date", buyDate);
    if (correctedDate) buyDate = correctedDate;
  }

  return {
    ...draft,
    name,
    buy_date: buyDate,
  };
}

export async function learnFromManualFix(
  aiDraft: ParsedItemDraft | undefined,
  manual: ManualFix
) {
  if (!aiDraft) return;

  if (aiDraft.name && manual.name && aiDraft.name.trim() !== manual.name.trim()) {
    await upsertCorrectionRule("name", aiDraft.name, manual.name);
  }

  if (aiDraft.buy_date && manual.buy_date && aiDraft.buy_date.trim() !== manual.buy_date.trim()) {
    await upsertCorrectionRule("date", aiDraft.buy_date, manual.buy_date);
  }
}


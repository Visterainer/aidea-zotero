/* ---------------------------------------------------------------------------
 * pdfTranslator/pdfSourceResolver.ts  –  Resolve PDF path from Zotero Item
 *
 * Given a Zotero.Item, find the first / best PDF attachment and return
 * its absolute filesystem path.
 * -------------------------------------------------------------------------*/

import { resolveSourcePdf } from "./translationAttachment";

/** Single and batch entry points must agree on the chosen original. */
export async function resolveItemPdfPath(item: any): Promise<string | null> {
  return (await resolveSourcePdf(item as Zotero.Item))?.pdfPath ?? null;
}

/**
 * Get the default output directory for translated PDFs.
 * Uses the same directory as the source PDF.
 *
 * @param pdfPath  absolute path to the source PDF
 * @returns        absolute path to the parent directory
 */
export function getDefaultOutputDir(pdfPath: string): string {
  // PathUtils is a Gecko global
  return (globalThis as any).PathUtils?.parent?.(pdfPath) || "";
}

import type { MentionSource } from "../mentionSources";
import type {
  DocumentLocator,
  DocumentKind,
  DocumentCompleteness,
} from "./types";

export type EvidenceRef = {
  id: string;
  mention?: MentionSource;
  itemId: number;
  attachmentId?: string;
  itemKey?: string;
  libraryId?: number;
  libraryType?: string;
  groupId?: number;
  title: string;
  kind?: DocumentKind | "web";
  sourceRevision?: string;
  /** Portable content hash, checked again before using imported positions. */
  documentHash?: string;
  segmentId?: string;
  text: string;
  locator?: DocumentLocator;
  /** Online source URL for web/academic grounding citations. */
  url?: string;
  domain?: string;
  source?: string;
};
export type DocumentContextResult = {
  text: string;
  evidenceRefs: EvidenceRef[];
  coverage: {
    extraction: DocumentCompleteness;
    supplied: "full" | "excerpts" | "abstract" | "unavailable";
  };
  budgetUsage: number;
};
export type SummaryCheckpoint = {
  text: string;
  coveredMessageIds: number[];
};

export type DocumentCoverage = DocumentContextResult["coverage"] & {
  itemId: number;
  title: string;
};

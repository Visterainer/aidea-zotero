import { isResponsesBase } from "../../utils/apiHelpers";
import {
  decodeAttachmentText,
  extractTextFromPdfPath,
  extractTextFromStoredFile,
} from "../../utils/fileExtraction";
import { computeSHA256Hex, extractManagedBlobHash } from "./attachmentStorage";
import { retainAttachmentFiles } from "../../utils/attachmentRefStore";
import { MAX_UPLOAD_PDF_SIZE_BYTES, MAX_UPLOAD_TOTAL_BYTES } from "./constants";
import type { ChatAttachment } from "./types";

export async function prepareChatAttachments(
  files: ChatAttachment[],
  base?: string,
): Promise<ChatAttachment[]> {
  const release = retainAttachmentFiles(files);
  const prepared: ChatAttachment[] = [];
  let bytes = 0;
  try {
    for (const file of files) {
      if (file.category === "image") {
        prepared.push(file);
        continue;
      }
      const path = file.storedPath;
      let content = file.textContent;
      if (file.processing)
        throw new Error(`Still processing / 附件正在处理：${file.name}`);
      if (!content?.trim() && path) {
        const invalid = () =>
          new Error(
            `File missing or changed. Attach it again. / 附件缺失或已变化，请重新添加：${file.name}`,
          );
        try {
          const io = IOUtils;
          const expected = file.contentHash || extractManagedBlobHash(path);
          const size =
            typeof io.stat === "function"
              ? (await io.stat(path)).size
              : file.sizeBytes;
          if (
            !Number.isSafeInteger(size) ||
            !size ||
            size > MAX_UPLOAD_PDF_SIZE_BYTES ||
            (bytes += size) > MAX_UPLOAD_TOTAL_BYTES
          )
            throw invalid();
          const text = ["code", "text", "markdown"].includes(file.category);
          let data: Uint8Array | undefined;
          if (expected) {
            const digest =
              typeof io.computeHexDigest === "function"
                ? await io.computeHexDigest(path, "sha256")
                : await computeSHA256Hex(
                    (data = await io.read(path, { maxBytes: size + 1 })),
                  );
            if (digest.toLowerCase() !== expected.toLowerCase())
              throw invalid();
          }
          if (text)
            content = decodeAttachmentText(
              data || (await io.read(path, { maxBytes: 200000 })),
            );
          else if (file.category === "pdf")
            content = await extractTextFromPdfPath(path);
          else
            content = await extractTextFromStoredFile(
              path,
              file.mimeType || "",
            );
        } catch {
          throw invalid();
        }
      }
      if (!content?.trim() && (!path || !isResponsesBase(base || "")))
        throw new Error(
          `No readable content. Reattach or remove this file. / 无法读取正文，请重新添加或移除附件：${file.name}`,
        );
      prepared.push(
        content === file.textContent ? file : { ...file, textContent: content },
      );
    }
    return prepared;
  } finally {
    release();
  }
}

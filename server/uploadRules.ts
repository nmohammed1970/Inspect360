/**
 * What may be uploaded: photos, PDFs, office documents, plain text, audio and video.
 * The decision is made from the file's own bytes, never from the name or type the sender gives.
 */
export type UploadKind = "photo" | "pdf" | "document" | "text" | "media";

const MB = 1024 * 1024;
export const UPLOAD_MAX_BYTES: Record<UploadKind, number> = {
  photo: 25 * MB,
  pdf: 25 * MB,
  document: 25 * MB,
  text: 25 * MB,
  media: 100 * MB,
};
export const UPLOAD_ALLOWED_TEXT =
  "Allowed files: photos (JPG, PNG, GIF, WebP, HEIC), PDF, Word, Excel, CSV, plain text, audio and video.";

export class UploadRefusedError extends Error {
  constructor(message: string, public readonly status: 400 | 413 | 415) {
    super(message);
    this.name = "UploadRefusedError";
  }
}

const ascii = (buffer: Buffer, from: number, to: number) => buffer.subarray(from, to).toString("latin1");
const starts = (buffer: Buffer, ...bytes: number[]) => bytes.every((byte, i) => buffer[i] === byte);

/** Programs and scripts, whatever they are called. */
function isProgram(buffer: Buffer): boolean {
  return (
    ascii(buffer, 0, 2) === "MZ" || // Windows
    starts(buffer, 0x7f, 0x45, 0x4c, 0x46) || // Linux
    [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe].includes(buffer.readUInt32BE(0)) || // macOS, Java
    ascii(buffer, 0, 2) === "#!"
  );
}

/** Text a browser could run as a page: web pages and pictures drawn in SVG (which can carry script). */
const PAGE_MARKUP = /<\s*(!doctype|html|head|body|script|svg|iframe|object|embed|meta|link)\b|<\?xml/i;
const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1", "avif"];

function looksLikeText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8192);
  // UTF-16 text (Excel's "Unicode text" export) starts with a byte-order mark.
  if (starts(sample, 0xff, 0xfe) || starts(sample, 0xfe, 0xff)) return true;
  return !sample.includes(0);
}

/** The kind of file these bytes are, or null when it is nothing we accept. */
export function sniffUpload(buffer: Buffer): UploadKind | null {
  if (buffer.length < 4 || isProgram(buffer)) return null;
  if (starts(buffer, 0xff, 0xd8, 0xff)) return "photo"; // JPEG
  if (starts(buffer, 0x89, 0x50, 0x4e, 0x47)) return "photo"; // PNG
  if (ascii(buffer, 0, 4) === "GIF8") return "photo";
  if (ascii(buffer, 0, 4) === "RIFF") {
    const form = ascii(buffer, 8, 12);
    return form === "WEBP" ? "photo" : form === "WAVE" || form === "AVI " ? "media" : null;
  }
  if (ascii(buffer, 4, 8) === "ftyp") return HEIC_BRANDS.includes(ascii(buffer, 8, 12)) ? "photo" : "media"; // HEIC, or MP4/M4A/MOV/3GP
  if (ascii(buffer, 0, 4) === "%PDF") return "pdf";
  if (starts(buffer, 0x50, 0x4b, 0x03, 0x04)) return "document"; // docx, xlsx
  if (starts(buffer, 0xd0, 0xcf, 0x11, 0xe0)) return "document"; // doc, xls
  if (
    ascii(buffer, 0, 3) === "ID3" || // MP3
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) || // MP3 and AAC frames
    ["OggS", "fLaC", "caff"].includes(ascii(buffer, 0, 4)) ||
    ascii(buffer, 0, 5) === "#!AMR" ||
    starts(buffer, 0x1a, 0x45, 0xdf, 0xa3) // WebM
  ) {
    return "media";
  }
  if (looksLikeText(buffer)) {
    const text = buffer.subarray(0, 65536).toString(starts(buffer, 0xff, 0xfe) ? "utf16le" : "utf8");
    return PAGE_MARKUP.test(text) ? null : "text";
  }
  return null;
}

/** What the sender said it was, reduced to the kind it would have to be. Null: says nothing useful. */
function claimedKind(contentType: string | undefined): UploadKind | "refused" | null {
  const type = (contentType || "").split(";")[0].trim().toLowerCase();
  if (!type || type === "application/octet-stream" || type.startsWith("multipart/")) return null;
  if (/^(text\/(html|xml|javascript)|image\/svg\+xml|application\/(xhtml\+xml|xml|javascript|x-msdownload|x-sh|x-httpd-php))$/.test(type)) {
    return "refused";
  }
  if (type.startsWith("image/")) return "photo";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("audio/") || type.startsWith("video/")) return "media";
  return null;
}

/**
 * Throws unless the file is one of the allowed kinds, is what it claims to be, and is within the
 * size for its kind. Returns the kind found.
 */
export function checkUpload(buffer: Buffer, contentType?: string): UploadKind {
  const refuse = (why: string): never => {
    throw new UploadRefusedError(`${why} ${UPLOAD_ALLOWED_TEXT}`, 415);
  };
  const claimed = claimedKind(contentType);
  if (claimed === "refused") refuse("This type of file can't be uploaded.");
  let kind = sniffUpload(buffer);
  // Phones record sound in many formats; an unrecognised recording is kept as long as it is not text or a program.
  if (!kind && claimed === "media" && buffer.length >= 4 && !isProgram(buffer) && !looksLikeText(buffer)) kind = "media";
  if (!kind) return refuse("This type of file can't be uploaded.");
  if (claimed && claimed !== kind) refuse("This file is not what its name says it is.");
  if (buffer.length > UPLOAD_MAX_BYTES[kind]) {
    throw new UploadRefusedError(
      `This file is too large. The limit is ${UPLOAD_MAX_BYTES[kind] / MB}MB for ${kind === "media" ? "audio and video" : "photos and documents"}.`,
      413,
    );
  }
  return kind;
}

/** Only pictures and PDFs open inside the browser; everything else is handed over as a download. */
export function opensInBrowser(contentType: string): boolean {
  return /^(image\/(jpeg|png|gif|webp)|application\/pdf)$/.test(contentType.split(";")[0].trim().toLowerCase());
}

import { format } from "date-fns";
import { parseSignatureValue, isTenantSignatureField, formatSignerDisplayName } from "@shared/signature";
import {
  cipCountFieldKey,
  expandCipFieldsForCount,
  getCipsForSection,
  isMetaSection,
  parseCipExpandedFieldKey,
  resolveCipInstanceCount,
} from "@shared/templateCustomInspectionPoints";
import {
  parseInspectionNote,
  resolveAiIncludeMaintenanceIssues,
  resolveAiIncludeRecommendedActions,
} from "@shared/inspectionNoteSections";
import {
  normalizeReportSectionOrder,
  REPORT_SECTION_META,
  type ReportSectionId,
} from "@shared/reportSectionOrder";
import {
  formatFloorArea,
  fromMillimetres,
  looksLikeAreaOnlyDimensions,
} from "@shared/propertyRooms";
import {
  extractRepeatableCountsFromEntries,
  listRepeatableInstances,
  resolveSectionInstanceLabel,
  sectionShouldExpandAsInstances,
} from "@shared/inspectionGallery";
import {
  dedupeInspectionEntries,
  entryLookupKey,
  mergeEntriesAcrossRefs,
} from "@shared/inspectionProgress";
import { repeatableCountsFromPropertyRoomInstances } from "@shared/propertyRooms";
import { getDefaultCoverLogoDataUrl } from "./reportLogo";
import {
  optionPillStyle,
  resolveBooleanOptionColor,
  resolveOptionColor,
  type BooleanOptionColors,
  type FieldOption,
} from "@shared/fieldOptionColors";
import { isFieldVisibleToLandlord } from "@shared/fieldLandlordVisibility";
import {
  whiteCoverCss,
  buildWhiteCoverHtml,
  sectionHeadingBannerCss,
  renderCoverSubjectImageHtml,
  resolvePropertyOrBlockCoverDataUrl,
  applyBrandThemeToHtml,
  themeFromOrgBranding,
  renderHtmlToBrandedPdf,
  tocAnchorHtml,
  tocPageSlotHtml,
  sanitizeTocKey,
  type CoverMetaRow,
} from "./reportPdfShared";
import { withPdfPage } from "./pdfBrowserPool";
import { embedInspectionEntryPhotos } from "./inspectionPdfPhotos";
import { REPORT_LINK_MS, signObjectUrl } from "./objectAccess";
import { aiNotesStatement } from "@shared/aiNoteStatement";

// Convert image URL to base64 data URL for embedding in PDF
async function imageUrlToBase64(url: string, baseUrl?: string): Promise<string | null> {
  if (!url || url.trim() === '') {
    console.log('[PDF] imageUrlToBase64: Empty URL provided');
    return null;
  }
  
  // If already a data URL, return as-is
  if (url.startsWith('data:')) {
    console.log('[PDF] imageUrlToBase64: Already a data URL, returning as-is');
    return url;
  }
  
  // Convert relative URLs to absolute URLs
  let absoluteUrl = url;
  if (url.startsWith('/') && baseUrl) {
    absoluteUrl = `${baseUrl}${url}`;
    console.log('[PDF] imageUrlToBase64: Converted relative URL to absolute:', absoluteUrl.substring(0, 100) + '...');
  }
  
  console.log('[PDF] imageUrlToBase64: Converting URL:', absoluteUrl.substring(0, 100) + '...');
  
  try {
    const response = await fetch(signObjectUrl(absoluteUrl, REPORT_LINK_MS, baseUrl), {
      headers: {
        'Accept': 'image/*',
      },
    });
    
    if (!response.ok) {
      console.warn(`[PDF] Failed to fetch image: ${absoluteUrl} - Status: ${response.status}`);
      return null;
    }
    
    const contentType = response.headers.get('content-type') || 'image/png';
    const arrayBuffer = await response.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    
    console.log(`[PDF] Successfully converted image to base64. Content-Type: ${contentType}, Size: ${base64.length} chars`);
    
    return `data:${contentType};base64,${base64}`;
  } catch (error) {
    console.warn(`[PDF] Error converting image to base64: ${absoluteUrl}`, error);
    return null;
  }
}

// HTML escape utility to prevent XSS
function escapeHtml(unsafe: string): string {
  if (typeof unsafe !== 'string') return String(unsafe || '');
  
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Remove emoji / dingbat / symbol glyphs that Chromium PDF often renders as
 * empty “missing character” boxes (looks messy next to section titles).
 */
function stripPdfSymbols(text: string): string {
  if (typeof text !== "string" || !text) return "";
  return text
    // Emoticons, symbols, transport, flags, supplemental, dingbats, etc.
    .replace(
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu,
      "",
    )
    // Private Use Area (often used by icon fonts)
    .replace(/[\uE000-\uF8FF]/g, "")
    // Leftover spaces / separators after stripping
    .replace(/^[\s|·•\-–—:_]+|[\s|·•\-–—:_]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Escape text for PDF after stripping decorative symbols. */
function pdfText(unsafe: string): string {
  return escapeHtml(stripPdfSymbols(unsafe));
}

/** Small camera mark for photo gallery headings (renders reliably in PDF). */
const PDF_CAMERA_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;display:inline-block;vertical-align:-2px;"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;

/** Gallery heading: avoid "...photos Photos" when the field label already ends with photo(s). */
function pdfPhotoGalleryHeading(fieldLabel: string): string {
  const cleaned = stripPdfSymbols(fieldLabel || "").trim();
  if (!cleaned) return "Photos";
  if (/\bphotos?\s*$/i.test(cleaned)) return escapeHtml(cleaned);
  return `${escapeHtml(cleaned)} Photos`;
}

// Sanitize URL for use in HTML attributes (whitelist-based approach)
function sanitizeUrl(url: string, baseUrl?: string): string {
  if (typeof url !== 'string' || !url.trim()) return '';
  
  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();
  
  // Handle relative URLs (convert to absolute using baseUrl)
  if (trimmed.startsWith('/') && baseUrl) {
    return escapeHtml(signObjectUrl(`${baseUrl}${trimmed}`, REPORT_LINK_MS, baseUrl));
  }
  
  // For data URLs, only allow safe image types (NO SVG - can contain XSS)
  // Don't escape data URLs as they need to be used as-is
  const safeDataImages = [
    'data:image/png',
    'data:image/jpeg',
    'data:image/jpg',
    'data:image/gif',
    'data:image/webp',
  ];
  
  const isSafeDataUrl = safeDataImages.some(prefix => lower.startsWith(prefix));
  if (isSafeDataUrl) {
    // Data URLs are safe and should NOT be HTML escaped (breaks base64)
    return trimmed;
  }
  
  // Allow only safe protocols via whitelist
  const safeProtocols = ['https://', 'http://'];
  const isSafeProtocol = safeProtocols.some(protocol => lower.startsWith(protocol));
  
  if (!isSafeProtocol) {
    // Reject all other protocols/schemes (javascript:, vbscript:, etc.)
    console.warn(`Blocked potentially unsafe URL: ${url.substring(0, 50)}...`);
    return '';
  }
  
  // Return escaped URL (escape special chars for HTML attribute safety)
  return escapeHtml(signObjectUrl(trimmed, REPORT_LINK_MS, baseUrl));
}

// Format text while preserving line breaks but escaping dangerous HTML
function formatText(text: string): string {
  if (!text) return '';
  
  // First escape HTML to prevent XSS
  const escaped = escapeHtml(text);
  
  // Convert line breaks to <br> tags for proper display
  const withBreaks = escaped.replace(/\n/g, '<br>');
  
  return withBreaks;
}

// Sanitize rich text HTML - strict whitelist approach
function sanitizeRichText(html: string): string {
  if (!html) return '';
  
  // Allowed tags for rich text formatting (whitelist)
  const allowedTags = new Set(['b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'br', 'p', 'div', 'span']);
  
  let result = '';
  let i = 0;
  
  while (i < html.length) {
    if (html[i] === '<') {
      const closeIdx = html.indexOf('>', i);
      if (closeIdx === -1) {
        result += escapeHtml(html.substring(i));
        break;
      }
      
      const tagContent = html.substring(i + 1, closeIdx);
      const isClosing = tagContent.startsWith('/');
      const tagName = (isClosing ? tagContent.substring(1) : tagContent.split(/\s/)[0]).toLowerCase();
      
      if (allowedTags.has(tagName)) {
        if (isClosing) {
          result += `</${tagName}>`;
        } else {
          result += `<${tagName}>`;
        }
      }
      i = closeIdx + 1;
    } else {
      const nextTag = html.indexOf('<', i);
      if (nextTag === -1) {
        result += escapeHtml(html.substring(i));
        break;
      } else {
        result += escapeHtml(html.substring(i, nextTag));
        i = nextTag;
      }
    }
  }
  
  return result;
}

// Get condition score (5 = best, 1 = worst)
function getConditionScore(condition: string | null | undefined): number | null {
  if (!condition) return null;
  const lower = condition.toLowerCase();
  if (lower === 'new' || lower === 'excellent') return 5;
  if (lower === 'good') return 4;
  if (lower === 'fair') return 3;
  if (lower === 'poor') return 2;
  if (lower === 'very poor') return 1;
  return null;
}

// Get cleanliness score (5 = best, 1 = worst)
function getCleanlinessScore(cleanliness: string | null | undefined): number | null {
  if (!cleanliness) return null;
  const lower = cleanliness.toLowerCase();
  if (lower === 'excellent') return 5;
  if (lower === 'good') return 4;
  if (lower === 'fair') return 3;
  if (lower === 'poor') return 2;
  if (lower === 'very poor') return 1;
  return null;
}

interface TemplateField {
  id: string;
  key?: string;
  label: string;
  type: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
  options?: FieldOption[];
  booleanColors?: BooleanOptionColors;
  validation?: Record<string, any>;
  dependsOn?: Record<string, any>;
  includeCondition?: boolean;
  includeCleanliness?: boolean;
  visibleToLandlord?: boolean;
}

interface TemplateSection {
  id: string;
  title: string;
  description?: string;
  repeatable?: boolean;
  fields: TemplateField[];
}

interface Inspection {
  id: string;
  organizationId: string;
  templateId?: string;
  /** Display name of the inspection template (preferred on cover / summary). */
  templateName?: string | null;
  templateSnapshotJson?: { sections: TemplateSection[] };
  propertyId?: string;
  blockId?: string;
  inspectorId: string;
  type: string;
  status: string;
  scheduledDate?: string;
  startedAt?: string;
  completedDate?: string;
  submittedAt?: string;
  notes?: string;
  property?: {
    id: string;
    name: string;
    address: string;
    propertyType?: string;
    imageUrl?: string | null;
  };
  block?: {
    id: string;
    name: string;
    address: string;
    imageUrl?: string | null;
  };
  inspector?: {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    username?: string;
    role?: string;
  };
}

interface InspectionEntry {
  id: string;
  inspectionId: string;
  sectionRef: string;
  fieldKey: string;
  value?: any;
  note?: string;
  photos?: string[];
  condition?: string;
  cleanliness?: string;
  markedForReview?: boolean;
  updatedAt?: string | Date;
}

interface TrademarkInfo {
  imageUrl: string;
  altText?: string | null;
}

interface BrandingInfo {
  logoUrl?: string | null;
  trademarkUrl?: string | null;
  trademarks?: TrademarkInfo[];
  brandingName?: string | null;
  brandingEmail?: string | null;
  brandingPhone?: string | null;
  brandingAddress?: string | null;
  brandingWebsite?: string | null;
  brandingPrimaryColor?: string | null;
  brandingReportPalette?: any;
}

interface MaintenanceRequest {
  id: string;
  title: string;
  description?: string;
  status: string;
  priority?: string;
  category?: string;
  createdAt: Date;
}

interface ReportConfig {
  showCover?: boolean;
  showContentsPage?: boolean;
  showFloorPlan?: boolean;
  showTradeMarks?: boolean;
  showGlossary?: boolean;
  showMaintenanceLog?: boolean;
  showInspection?: boolean;
  showInventory?: boolean;
  showTermsConditions?: boolean;
  showClosingSection?: boolean;
  sectionOrder?: ReportSectionId[] | string[];
  // Custom content fields
  coverPageTitle?: string;
  coverPageSubtitle?: string;
  termsConditionsText?: string;
  closingSectionTitle?: string;
  closingSectionText?: string;
}

export type FloorPlanReportRoom = {
  name: string;
  categoryName: string;
  widthMm?: number | null;
  lengthMm?: number | null;
  ceilingHeightMm?: number | null;
};

export type FloorPlanReportData = {
  floorPlanUrl?: string | null;
  floorPlanMimeType?: string | null;
  floorPlanFileName?: string | null;
  /** Embedded data URL when the floor plan is an image. */
  floorPlanImageDataUrl?: string | null;
  sqft?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  kitchens?: number | null;
  livingRooms?: number | null;
  rooms: FloorPlanReportRoom[];
};

export type InspectionPdfOptions = {
  /** When false, omit tenant signature fields (tenancies module off). Default true. */
  includeTenantSurfaces?: boolean;
  /**
   * full = all inspection points (internal).
   * landlord = same general report sections, only fields with visibleToLandlord === true.
   */
  audience?: "full" | "landlord";
};

export async function generateInspectionPDF(
  inspection: Inspection,
  entries: InspectionEntry[],
  baseUrl: string,
  branding?: BrandingInfo,
  maintenanceRequests?: MaintenanceRequest[],
  reportConfig?: ReportConfig,
  options?: InspectionPdfOptions,
  floorPlanData?: FloorPlanReportData | null,
): Promise<Buffer> {
  // Convert branding images to base64 for embedding in PDF
  let processedBranding = branding;
  if (branding) {
    console.log('[PDF] Processing branding images...');
    console.log('[PDF] Logo URL:', branding.logoUrl?.substring(0, 100) || 'none');
    console.log('[PDF] Trademark URL:', branding.trademarkUrl?.substring(0, 100) || 'none');
    console.log('[PDF] Trademarks array:', branding.trademarks?.length || 0);
    
    processedBranding = { ...branding };
    
    // Convert logo to base64 (org logo, or Inspect360 LogoWhite for teal covers)
    if (branding.logoUrl) {
      const logoBase64 = await imageUrlToBase64(branding.logoUrl, baseUrl);
      if (logoBase64) {
        processedBranding.logoUrl = logoBase64;
        console.log('[PDF] Logo converted to base64 successfully');
      } else {
        const fallback = getDefaultCoverLogoDataUrl("on-dark");
        processedBranding.logoUrl = fallback;
        console.log('[PDF] Logo conversion failed, using Inspect360 default cover logo');
      }
    } else {
      processedBranding.logoUrl = getDefaultCoverLogoDataUrl("on-light");
      console.log('[PDF] No org logo — using Inspect360 logo for white cover');
    }
    
    // Convert legacy trademark to base64
    if (branding.trademarkUrl) {
      const trademarkBase64 = await imageUrlToBase64(branding.trademarkUrl, baseUrl);
      if (trademarkBase64) {
        processedBranding.trademarkUrl = trademarkBase64;
        console.log('[PDF] Legacy trademark converted to base64 successfully');
      } else {
        console.log('[PDF] Legacy trademark conversion failed, keeping original URL');
      }
    }
    
    // Convert new trademarks array to base64
    if (branding.trademarks && branding.trademarks.length > 0) {
      console.log('[PDF] Converting', branding.trademarks.length, 'trademark images...');
      const processedTrademarks = await Promise.all(
        branding.trademarks.map(async (tm, idx) => {
          const imageBase64 = await imageUrlToBase64(tm.imageUrl, baseUrl);
          console.log(`[PDF] Trademark ${idx + 1} conversion:`, imageBase64 ? 'success' : 'failed');
          return {
            ...tm,
            imageUrl: imageBase64 || tm.imageUrl,
          };
        })
      );
      processedBranding.trademarks = processedTrademarks;
    }
    
    console.log('[PDF] Branding image processing complete');
  } else {
    processedBranding = {
      logoUrl: getDefaultCoverLogoDataUrl("on-light"),
      brandingName: "Inspect360",
    };
    console.log('[PDF] No branding provided — using Inspect360 logo for white cover');
  }

  // Property/block cover photo (omit when missing or unloadable)
  let coverSubjectImageHtml = "";
  try {
    const isBlockOnly = Boolean(inspection.blockId) && !inspection.propertyId;
    const coverDataUrl = await resolvePropertyOrBlockCoverDataUrl(
      isBlockOnly
        ? { property: null, block: inspection.block }
        : { property: inspection.property, block: inspection.block },
      baseUrl,
    );
    coverSubjectImageHtml = renderCoverSubjectImageHtml(
      coverDataUrl,
      isBlockOnly ? "Block" : "Property",
    );
    if (coverSubjectImageHtml) {
      console.log("[PDF] Property/block cover image embedded on cover page");
    }
  } catch (coverError) {
    console.warn("[PDF] Cover subject image failed; continuing without it:", coverError);
  }
  
  let processedFloorPlan: FloorPlanReportData | null = floorPlanData
    ? { ...floorPlanData, rooms: floorPlanData.rooms ?? [] }
    : null;
  if (processedFloorPlan?.floorPlanUrl) {
    const mime = (processedFloorPlan.floorPlanMimeType || "").toLowerCase();
    const fileName = (processedFloorPlan.floorPlanFileName || "").toLowerCase();
    const looksLikePdf = mime.includes("pdf") || fileName.endsWith(".pdf");
    if (!looksLikePdf) {
      try {
        const dataUrl = await imageUrlToBase64(processedFloorPlan.floorPlanUrl, baseUrl);
        if (dataUrl) {
          processedFloorPlan = { ...processedFloorPlan, floorPlanImageDataUrl: dataUrl };
          console.log("[PDF] Floor plan image embedded");
        }
      } catch (floorPlanError) {
        console.warn("[PDF] Floor plan image conversion failed:", floorPlanError);
      }
    }
  }

  // Fetch/embed field photos in parallel once so Chromium does not download them during print.
  const entriesWithEmbeddedPhotos = await embedInspectionEntryPhotos(entries as any[], baseUrl, 8);

  const html = generateInspectionHTML(
    inspection,
    entriesWithEmbeddedPhotos as any,
    baseUrl,
    processedBranding,
    maintenanceRequests,
    reportConfig,
    options,
    coverSubjectImageHtml,
    processedFloorPlan,
  );

  const reportTheme = themeFromOrgBranding(processedBranding || null);
  const locationName =
    inspection.property?.name ||
    inspection.block?.name ||
    processedBranding?.brandingName ||
    "Inspect360";
  const rawAddr =
    inspection.property?.address ||
    inspection.block?.address ||
    "";
  const footerAddress =
    typeof rawAddr === "string"
      ? rawAddr.trim()
      : rawAddr && typeof rawAddr === "object"
        ? [rawAddr.street, rawAddr.city, rawAddr.state, rawAddr.postalCode, rawAddr.country]
            .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
            .join(", ")
        : "";
  const logoForHeader =
    typeof processedBranding?.logoUrl === "string" && processedBranding.logoUrl.startsWith("data:")
      ? processedBranding.logoUrl
      : null;

  // Reuse warm Chromium; cover+body share one HTML load (images settled once).
  // Contents page numbers: draft body PDF → measure markers → fill DOM → reprint body only.
  return await withPdfPage(async (page) =>
    renderHtmlToBrandedPdf(
      page,
      html,
      {
        landscape: false,
        format: "A4",
        theme: reportTheme,
        address: footerAddress || locationName,
        propertyName: locationName,
        logoDataUrl: logoForHeader,
      },
      { fillTocPageNumbers: true },
    ),
  );
}

function renderFieldValue(value: any, field: TemplateField): string {
  if (value === null || value === undefined || value === "") {
    return '<span style="color: #999;">Not provided</span>';
  }

  try {
    if (typeof value === "object" && value !== null) {
      if (Array.isArray(value)) {
        // Escape each array item
        const escaped = value.map(v => escapeHtml(String(v)));
        return escaped.length > 0 ? escaped.join(", ") : '<span style="color: #999;">Empty</span>';
      }
      // Escape JSON output
      return `<pre style="background: #f5f5f5; padding: 8px; border-radius: 4px; font-size: 12px; overflow-x: auto;">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
    }

    if (field.type === "boolean" || field.type === "checkbox" || field.type === "toggle") {
      const isYes = value === true || value === "true" || value === "Yes";
      const isNo = value === false || value === "false" || value === "No";
      if (isYes || isNo) {
        const hex = resolveBooleanOptionColor(field, isYes);
        const style = optionPillStyle(hex);
        const bg = style?.backgroundColor || "rgba(148,163,184,0.14)";
        const border = style?.borderColor || "rgba(148,163,184,0.4)";
        const color = style?.color || "#334155";
        const label = isYes ? "Yes" : "No";
        return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid ${border};background:${bg};color:${color};font-size:12px;font-weight:500;line-height:1.4;">${escapeHtml(label)}</span>`;
      }
      return '<span style="color: #999;">Not answered</span>';
    }

    if (field.type === "select" || field.type === "radio") {
      const label = String(value);
      const hex = resolveOptionColor(field.options, label);
      const style = optionPillStyle(hex);
      const bg = style?.backgroundColor || "rgba(148,163,184,0.14)";
      const border = style?.borderColor || "rgba(148,163,184,0.4)";
      const color = style?.color || "#334155";
      return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid ${border};background:${bg};color:${color};font-size:12px;font-weight:500;line-height:1.4;">${escapeHtml(label)}</span>`;
    }

    if (field.type === "date" && typeof value === "string") {
      try {
        const formatted = format(new Date(value), "PPP");
        return escapeHtml(formatted);
      } catch {
        return escapeHtml(String(value));
      }
    }

    // Escape all string values
    return escapeHtml(String(value));
  } catch (error) {
    console.error("Error rendering field value:", error);
    return escapeHtml(String(value || ""));
  }
}

function formatRoomDimensionLine(room: FloorPlanReportRoom): string {
  const w = fromMillimetres(room.widthMm, "m");
  const l = fromMillimetres(room.lengthMm, "m");
  if (w == null || l == null) return "Dimensions not set";
  const area = formatFloorArea(room.widthMm, room.lengthMm, "m2");
  const parts: string[] = [];
  if (looksLikeAreaOnlyDimensions(room.widthMm, room.lengthMm) && area) {
    parts.push(area);
  } else {
    parts.push(`${w} m × ${l} m`);
    if (area) parts.push(area);
  }
  const ceiling = fromMillimetres(room.ceilingHeightMm, "m");
  if (ceiling != null) parts.push(`Ceiling ${ceiling} m`);
  return parts.join(" · ");
}

function buildFloorPlanSectionHTML(
  config: { showFloorPlan: boolean },
  floorPlanData: FloorPlanReportData | null | undefined,
): string {
  if (!config.showFloorPlan || !floorPlanData) return "";

  const rooms = floorPlanData.rooms ?? [];
  const hasImage = Boolean(floorPlanData.floorPlanImageDataUrl);
  const mime = (floorPlanData.floorPlanMimeType || "").toLowerCase();
  const fileName = (floorPlanData.floorPlanFileName || "").toLowerCase();
  const isPdf =
    Boolean(floorPlanData.floorPlanUrl) &&
    (mime.includes("pdf") || fileName.endsWith(".pdf"));
  const hasLayoutSummary =
    (floorPlanData.bedrooms ?? 0) > 0 ||
    (floorPlanData.bathrooms ?? 0) > 0 ||
    (floorPlanData.kitchens ?? 0) > 0 ||
    (floorPlanData.livingRooms ?? 0) > 0 ||
    (floorPlanData.sqft ?? 0) > 0;

  if (!hasImage && !isPdf && rooms.length === 0 && !hasLayoutSummary) {
    return "";
  }

  const statChips: Array<{ label: string; value: string }> = [];
  if (floorPlanData.bedrooms != null) {
    statChips.push({ label: "Bedrooms", value: String(floorPlanData.bedrooms) });
  }
  if (floorPlanData.bathrooms != null) {
    statChips.push({ label: "Bathrooms", value: String(floorPlanData.bathrooms) });
  }
  if (floorPlanData.kitchens != null) {
    statChips.push({ label: "Kitchens", value: String(floorPlanData.kitchens) });
  }
  if (floorPlanData.livingRooms != null) {
    statChips.push({ label: "Living rooms", value: String(floorPlanData.livingRooms) });
  }
  if (floorPlanData.sqft != null && floorPlanData.sqft > 0) {
    statChips.push({ label: "Total area", value: `${floorPlanData.sqft.toLocaleString()} sq ft` });
  }

  const roomsByCategory = new Map<string, FloorPlanReportRoom[]>();
  for (const room of rooms) {
    const key = room.categoryName || "Other";
    const list = roomsByCategory.get(key) ?? [];
    list.push(room);
    roomsByCategory.set(key, list);
  }

  const imageBlock = hasImage
    ? `
      <div style="background: linear-gradient(180deg, #f0fdfa 0%, #f8fafc 100%); border: 1px solid #ccfbf1; border-radius: 12px; padding: 20px; margin-bottom: 20px; text-align: center;">
        <img
          src="${sanitizeUrl(floorPlanData.floorPlanImageDataUrl!)}"
          alt="Property floor plan"
          style="max-width: 100%; max-height: 420px; object-fit: contain; border-radius: 8px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08); background: white;"
        />
        ${
          floorPlanData.floorPlanFileName
            ? `<div style="margin-top: 12px; font-size: 12px; color: #64748b;">${escapeHtml(floorPlanData.floorPlanFileName)}</div>`
            : ""
        }
      </div>
    `
    : isPdf
      ? `
      <div style="background: #f8fafc; border: 1px dashed #94a3b8; border-radius: 12px; padding: 28px 20px; margin-bottom: 20px; text-align: center;">
        <div style="font-size: 14px; font-weight: 600; color: #334155; margin-bottom: 6px;">Floor plan uploaded as PDF</div>
        <div style="font-size: 13px; color: #64748b;">
          ${escapeHtml(floorPlanData.floorPlanFileName || "Floor plan document")} — open the property record to view the full document.
        </div>
      </div>
    `
      : "";

  const statsBlock =
    statChips.length > 0
      ? `
      <div style="display: grid; grid-template-columns: repeat(${Math.min(statChips.length, 5)}, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px;">
        ${statChips
          .map(
            (chip) => `
          <div style="background: white; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 12px; text-align: center;">
            <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; margin-bottom: 4px;">${escapeHtml(chip.label)}</div>
            <div style="font-size: 20px; font-weight: 700; color: #0f766e; font-variant-numeric: tabular-nums;">${escapeHtml(chip.value)}</div>
          </div>
        `,
          )
          .join("")}
      </div>
    `
      : "";

  const roomsBlock =
    roomsByCategory.size > 0
      ? `
      <div style="margin-top: 4px;">
        <h3 style="font-size: 14px; font-weight: 600; color: #3B7A8C; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 12px;">
          Room dimensions
        </h3>
        ${Array.from(roomsByCategory.entries())
          .map(([category, categoryRooms]) => {
            const rows = categoryRooms
              .map((room) => {
                const dims = formatRoomDimensionLine(room);
                const hasDims = dims !== "Dimensions not set";
                return `
                  <tr>
                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: #1e293b; font-weight: 500; width: 38%;">
                      ${escapeHtml(room.name)}
                    </td>
                    <td style="padding: 10px 14px; border-bottom: 1px solid #e2e8f0; color: ${hasDims ? "#475569" : "#94a3b8"}; font-size: 13px; font-variant-numeric: tabular-nums;">
                      ${escapeHtml(dims)}
                    </td>
                  </tr>
                `;
              })
              .join("");
            return `
              <div style="margin-bottom: 16px;">
                <div style="font-size: 13px; font-weight: 600; color: #64748b; margin-bottom: 8px;">
                  ${escapeHtml(category)}
                  <span style="font-weight: 400; font-variant-numeric: tabular-nums;"> · ${categoryRooms.length}</span>
                </div>
                <table style="width: 100%; border-collapse: collapse; background: white; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden;">
                  <tbody>${rows}</tbody>
                </table>
              </div>
            `;
          })
          .join("")}
      </div>
    `
      : "";

  return `
    <!-- Floor Plan & Dimensions -->
    <div class="report-section" style="position:relative; margin-bottom: 32px; page-break-inside: avoid;">
      ${tocAnchorHtml("floorPlan")}
      <h2 class="report-section-title">
        Floor Plan &amp; Dimensions
      </h2>
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px;">
        ${imageBlock}
        ${statsBlock}
        ${roomsBlock}
      </div>
    </div>
  `;
}

function generateInspectionHTML(
  inspection: Inspection,
  entries: InspectionEntry[],
  baseUrl: string,
  branding?: BrandingInfo,
  maintenanceRequests?: MaintenanceRequest[],
  reportConfig?: ReportConfig,
  options?: InspectionPdfOptions,
  coverSubjectImageHtml = "",
  floorPlanData?: FloorPlanReportData | null,
): string {
  const includeTenantSurfaces = options?.includeTenantSurfaces !== false;
  const landlordOnly = options?.audience === "landlord";
  const shouldIncludeField = (field: TemplateField): boolean => {
    if (
      !includeTenantSurfaces &&
      field.type === "signature" &&
      isTenantSignatureField(field)
    ) {
      return false;
    }
    if (landlordOnly && !isFieldVisibleToLandlord(field)) {
      return false;
    }
    return true;
  };
  // Default all report sections to true if not specified
  const config = {
    showCover: reportConfig?.showCover ?? true,
    showContentsPage: reportConfig?.showContentsPage ?? true,
    showFloorPlan: reportConfig?.showFloorPlan ?? true,
    showTradeMarks: reportConfig?.showTradeMarks ?? true,
    showGlossary: reportConfig?.showGlossary ?? true,
    showMaintenanceLog: reportConfig?.showMaintenanceLog ?? true,
    showInspection: reportConfig?.showInspection ?? true,
    showInventory: reportConfig?.showInventory ?? true,
    showTermsConditions: reportConfig?.showTermsConditions ?? true,
    showClosingSection: reportConfig?.showClosingSection ?? true,
    sectionOrder: normalizeReportSectionOrder(reportConfig?.sectionOrder),
    // Custom content fields
    coverPageTitle: reportConfig?.coverPageTitle || '',
    coverPageSubtitle: reportConfig?.coverPageSubtitle || '',
    termsConditionsText: reportConfig?.termsConditionsText || '',
    closingSectionTitle: reportConfig?.closingSectionTitle || '',
    closingSectionText: reportConfig?.closingSectionText || '',
  };
  const templateStructure = inspection.templateSnapshotJson as { sections: TemplateSection[] } | null;
  const sections = templateStructure?.sections || [];
  const showRecommendedActions = resolveAiIncludeRecommendedActions(
    inspection.templateSnapshotJson as any,
  );
  const showMaintenanceIssues = resolveAiIncludeMaintenanceIssues(
    inspection.templateSnapshotJson as any,
  );

  // Prefer block details for block inspections (property may be unset)
  const isBlockInspection = Boolean(inspection.blockId) && !inspection.propertyId;
  const locationEntity = isBlockInspection
    ? inspection.block || inspection.property
    : inspection.property || inspection.block;
  const propertyName =
    locationEntity?.name ||
    inspection.block?.name ||
    inspection.property?.name ||
    (isBlockInspection ? "Unknown Block" : "Unknown Property");
  const rawPropertyAddress =
    locationEntity?.address ||
    inspection.block?.address ||
    inspection.property?.address ||
    "";
  const propertyAddress =
    typeof rawPropertyAddress === "string"
      ? rawPropertyAddress.trim()
      : rawPropertyAddress && typeof rawPropertyAddress === "object"
        ? [rawPropertyAddress.street, rawPropertyAddress.city, rawPropertyAddress.state, rawPropertyAddress.postalCode, rawPropertyAddress.country]
            .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
            .join(", ")
        : "";
  const propertyAddressDisplay = propertyAddress || "No address";
  const locationAddressLabel = isBlockInspection || (!inspection.property && inspection.block)
    ? "Block Address"
    : "Property Address";
  const assigneeRoleLabel = inspection.inspector?.role === "contractor" ? "Contractor" : "Inspector";
  const inspectorName =
    formatSignerDisplayName(inspection.inspector) || `Unknown ${assigneeRoleLabel}`;
  const inspectionDate = inspection.completedDate || inspection.scheduledDate || inspection.startedAt;
  const formattedDate = inspectionDate ? format(new Date(inspectionDate), "PPP") : "Not specified";
  const inspectionTypeLabel =
    (typeof inspection.templateName === "string" && inspection.templateName.trim()) ||
    (inspection.type
      ? inspection.type.charAt(0).toUpperCase() + inspection.type.slice(1).replace(/_/g, " ")
      : "Inspection");
  
  const companyName = branding?.brandingName || "Inspect360";
  const hasLogo = !!branding?.logoUrl;
  // Handle logo URL - if it's a data URL (base64), use it directly; otherwise sanitize
  const logoUrl = branding?.logoUrl || '';
  const logoSrc = logoUrl.startsWith('data:') 
    ? logoUrl  // Data URLs should be used as-is (already base64 encoded)
    : sanitizeUrl(logoUrl, baseUrl);
  const logoHtml = hasLogo && logoSrc
    ? `<img src="${logoSrc}" alt="${escapeHtml(companyName)}" class="cover-logo-img" />`
    : '';

  // Trademark HTML for second page - supports multiple trademarks in a row
  // Filter out trademarks without valid imageUrl to prevent broken links
  const trademarksList = (branding?.trademarks || []).filter(tm => tm.imageUrl && tm.imageUrl.trim() !== '');
  const hasLegacyTrademark = !!branding?.trademarkUrl && branding.trademarkUrl.trim() !== '';
  const hasNewTrademarks = trademarksList.length > 0;
  
  let trademarkHtml = '';
  if (hasNewTrademarks) {
    // Display multiple trademarks in a horizontal row
    const trademarkImages = trademarksList.map(tm => 
      `<img src="${sanitizeUrl(tm.imageUrl)}" alt="${escapeHtml(tm.altText || 'Certification')}" class="cover-trademark-img" />`
    ).join('');
    trademarkHtml = `<div class="cover-trademarks-row">${trademarkImages}</div>`;
  } else if (hasLegacyTrademark) {
    // Fallback to legacy single trademark
    trademarkHtml = `<div class="cover-trademark"><img src="${sanitizeUrl(branding.trademarkUrl!)}" alt="Certification" class="cover-trademark-img" /></div>`;
  }

  // Collapse offline sectionRef+fieldKey rows (offline sync) so stale keystroke
  // values like "P" cannot override the full note in the PDF.
  const dedupedEntries = dedupeInspectionEntries(entries as any[]) as InspectionEntry[];
  const entriesMap = new Map<string, InspectionEntry>();
  const entriesRecord: Record<string, InspectionEntry> = {};
  dedupedEntries.forEach((entry) => {
    const key = `${entry.sectionRef}-${entry.fieldKey}`;
    entriesMap.set(key, entry);
    entriesRecord[key] = entry;
  });
  // Match Capture: entry counts + floor-plan room instances (Kitchen/Living forced expand).
  const repeatableCounts = {
    ...extractRepeatableCountsFromEntries(dedupedEntries),
    ...repeatableCountsFromPropertyRoomInstances(
      (templateStructure as any)?.propertyRoomInstances,
    ),
  };

  // Helper function to get rating color based on score
  const getRatingColor = (score: number | null): string => {
    if (score === null) return '#999';
    if (score >= 5) return '#16a34a'; // Excellent - green
    if (score >= 4) return '#22c55e'; // Good - green
    if (score >= 3) return '#f59e0b'; // Fair - amber
    if (score >= 2) return '#ef4444'; // Poor - red
    return '#dc2626'; // Very Poor - dark red
  };

  // Helper to format rating with dot indicator
  const formatRating = (value: string | null | undefined, score: number | null): string => {
    if (!value || score === null) return '<span style="color: #999;">-</span>';
    const color = getRatingColor(score);
    return `<span style="display: inline-flex; align-items: center; gap: 6px;">
      <span style="width: 8px; height: 8px; border-radius: 50%; background: ${color};"></span>
      <span style="color: ${color};">${escapeHtml(value)} (${score})</span>
    </span>`;
  };

  // Same instance refs + human labels as Capture / gallery (never raw UUID suffixes).
  type SectionInstance = { sectionRef: string; title: string; aliasRefs: string[] };
  const getRepeatableInstances = (sectionId: string): SectionInstance[] => {
    const section = (Array.isArray((templateStructure as any)?.sections)
      ? (templateStructure as any).sections
      : []
    ).find((s: any) => s?.id === sectionId);
    const force = section ? !section.repeatable : false;
    const instances = listRepeatableInstances(
      templateStructure as any,
      sectionId,
      repeatableCounts,
      force,
    );
    if (instances.length > 0) {
      return instances.map((inst) => ({
        sectionRef: inst.sectionRef,
        title: inst.sectionLabel,
        aliasRefs: inst.aliasRefs,
      }));
    }

    const instanceMap = new Map<string, string>();
    dedupedEntries.forEach((entry) => {
      if (entry.sectionRef.startsWith(`${sectionId}/`)) {
        const label =
          resolveSectionInstanceLabel(
            templateStructure as any,
            entry.sectionRef,
            repeatableCounts,
          ) ||
          entry.sectionRef.split("/")[1] ||
          sectionId;
        // Skip opaque UUID-looking suffixes when we have no better label
        if (/^[0-9a-f-]{36}$/i.test(String(label).trim())) return;
        instanceMap.set(entry.sectionRef, String(label).trim());
      }
    });
    return Array.from(instanceMap.entries())
      .map(([sectionRef, title]) => ({ sectionRef, title, aliasRefs: [] as string[] }))
      .sort((a, b) => {
        const numA = parseInt(a.title.match(/\d+$/)?.[0] || "0", 10);
        const numB = parseInt(b.title.match(/\d+$/)?.[0] || "0", 10);
        return numA - numB;
      });
  };

  // Helper function to render a field row (used for both repeatable and non-repeatable sections)
  const renderFieldRow = (
    field: TemplateField,
    sectionRef: string,
    fieldCounter: number,
    sectionIndex: number,
    sectionHasCondition: boolean,
    sectionHasCleanliness: boolean,
    aliasRefs: string[] = [],
  ): { rowHTML: string; photoHTML: string } => {
    const fieldKey = field.id || field.key || field.label;
    const key = `${sectionRef}-${fieldKey}`;
    const entry =
      mergeEntriesAcrossRefs(entriesRecord, String(fieldKey), sectionRef, aliasRefs) ||
      entriesMap.get(key) ||
      entriesMap.get(entryLookupKey(sectionRef, String(fieldKey)));
    const fieldRef = `${sectionIndex + 1}.${fieldCounter}`;

    // Extract data from entry - condition/cleanliness are stored inside valueJson
    // Support both 'value' and 'valueJson' for backward compatibility
    const valueData = (entry as any)?.valueJson ?? (entry as any)?.value;
    const note = entry?.note;
    const photos = entry?.photos || [];

    // Parse value to extract condition, cleanliness, and description
    let condition: string | null = null;
    let cleanliness: string | null = null;
    let description: any = null;

    if (valueData !== undefined && valueData !== null) {
      if (Array.isArray(valueData)) {
        description = valueData;
      } else if (typeof valueData === 'object') {
        // Extract from structured object (for fields with condition/cleanliness)
        condition = (valueData as any).condition || null;
        cleanliness = (valueData as any).cleanliness || null;
        if (field.type === "signature") {
          description = (valueData as any).value !== undefined && (valueData as any).value !== null
            ? (valueData as any).value
            : valueData;
        } else if ("value" in (valueData as object)) {
          // Keep false / 0 — do not coalesce with ||
          description = (valueData as any).value;
        } else {
          description = null;
        }
      } else if (
        typeof valueData === 'string' ||
        typeof valueData === 'boolean' ||
        typeof valueData === 'number'
      ) {
        description = valueData;
      } else {
        description = String(valueData);
      }
    }

    // Always use the assigned inspector/contractor name — never a saved email/username leftover
    if (field.type === "auto_inspector") {
      description = inspectorName;
    }

    // Also fix entries that stored an email in a field labeled Inspector Name
    if (
      field.type !== "auto_inspector" &&
      typeof description === "string" &&
      description.includes("@") &&
      /inspector|contractor/i.test(`${field.label || ""} ${field.key || ""} ${field.id || ""}`)
    ) {
      description = inspectorName;
    }

    // Get scores for ratings
    const conditionScore = getConditionScore(condition);
    const cleanlinessScore = getCleanlinessScore(cleanliness);
    const photoCount = photos.length;

    // Determine description value - check if it's a signature (base64 image)
    const signaturePayload = field.type === "signature" ? parseSignatureValue(description ?? valueData) : null;
    const isSignature = !!signaturePayload ||
                       (typeof description === 'string' && description.startsWith('data:image'));
    
    const formatOptionPillHTML = (label: string, colorHex?: string): string => {
      const style = optionPillStyle(colorHex);
      const bg = style?.backgroundColor || "rgba(148,163,184,0.14)";
      const border = style?.borderColor || "rgba(148,163,184,0.4)";
      const color = style?.color || "#334155";
      return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid ${border};background:${bg};color:${color};font-size:12px;font-weight:500;line-height:1.4;vertical-align:middle;">${escapeHtml(label)}</span>`;
    };

    const formatBooleanCheckboxesHTML = (value: unknown): string => {
      const isYes = value === true || value === "true" || value === "Yes";
      const isNo = value === false || value === "false" || value === "No";
      if (isYes || isNo) {
        return formatOptionPillHTML(
          isYes ? "Yes" : "No",
          resolveBooleanOptionColor(field, isYes),
        );
      }
      const box = (checked: boolean) =>
        checked
          ? `<span style="display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border:1.5px solid #00D5CC;border-radius:3px;background:#00D5CC;color:#fff;font-size:10px;line-height:1;vertical-align:middle;">✓</span>`
          : `<span style="display:inline-block;width:14px;height:14px;border:1.5px solid #94a3b8;border-radius:3px;background:#fff;vertical-align:middle;"></span>`;
      return `
        <span style="display:inline-flex;align-items:center;gap:18px;font-size:13px;color:#334155;">
          <span style="display:inline-flex;align-items:center;gap:6px;">${box(isYes)} Yes</span>
          <span style="display:inline-flex;align-items:center;gap:6px;">${box(isNo)} No</span>
        </span>
      `;
    };

    let descriptionHTML = '-';
    if (field.type === "boolean" || field.type === "toggle") {
      descriptionHTML = formatBooleanCheckboxesHTML(description);
    } else if (field.type === "select" || field.type === "radio") {
      if (description !== null && description !== undefined && description !== "") {
        const label = String(description);
        descriptionHTML = formatOptionPillHTML(
          label,
          resolveOptionColor(field.options, label),
        );
      } else {
        descriptionHTML = '-';
      }
    } else if (field.type === "photo" || field.type === "photo_array") {
      descriptionHTML = photoCount > 0
        ? `<span style="color:#64748b;">See photos</span>`
        : '-';
    } else if (signaturePayload || (description !== null && description !== '' && !(Array.isArray(description) && description.length === 0))) {
      if (isSignature) {
        const sigImage = signaturePayload?.image || (typeof description === 'string' ? description : '');
        const isTenant = isTenantSignatureField(field);
        const nameLabel = isTenant
          ? "Tenant Name"
          : (inspection.inspector?.role === "contractor" ? "Contractor Name" : "Inspector Name");
        const signerName = signaturePayload?.signedByName || (!isTenant ? inspectorName : "");
        const signedAtRaw = signaturePayload?.signedAt || entry?.updatedAt;
        const signedAtFormatted = signedAtRaw
          ? format(new Date(signedAtRaw), "PPP")
          : "";

        const metaHtml = `
          <div style="margin-top: 10px; font-size: 12px; color: #333; line-height: 1.5;">
            ${signerName ? `<div><strong>${escapeHtml(nameLabel)}:</strong> ${escapeHtml(signerName)}</div>` : ""}
            ${signedAtFormatted ? `<div><strong>Date Signed:</strong> ${escapeHtml(signedAtFormatted)}</div>` : ""}
          </div>
        `;

        if (sigImage.startsWith("data:image/")) {
          descriptionHTML = `
            <div>
              <img src="${sigImage}" alt="Signature" style="max-width: 560px; width: 100%; height: 220px; object-fit: contain; border: 2px solid #e5e7eb; border-radius: 6px; background: #fff; padding: 6px;" />
              ${metaHtml}
            </div>
          `;
        } else {
          descriptionHTML = `
            <div>
              <div style="max-width: 560px; min-height: 160px; border: 2px solid #e5e7eb; border-radius: 6px; padding: 20px; font-size: 28px; font-style: italic; font-family: cursive;">
                ${escapeHtml(sigImage)}
              </div>
              ${metaHtml}
            </div>
          `;
        }
      } else if (Array.isArray(description)) {
        descriptionHTML = description.length > 0
          ? escapeHtml(description.map(String).join(", "))
          : '-';
      } else if (field.type === "rating") {
        const n = typeof description === "number" ? description : Number(description);
        descriptionHTML = Number.isFinite(n) && n > 0 ? escapeHtml(`${n} / 5`) : '-';
      } else if (field.type === "date" || field.type === "auto_inspection_date") {
        try {
          descriptionHTML = escapeHtml(format(new Date(String(description)), "PPP"));
        } catch {
          descriptionHTML = escapeHtml(String(description));
        }
      } else if (field.type === "datetime") {
        try {
          descriptionHTML = escapeHtml(format(new Date(String(description)), "PPp"));
        } catch {
          descriptionHTML = escapeHtml(String(description));
        }
      } else if (field.type === "video" && typeof description === "string") {
        descriptionHTML = `<a href="${escapeHtml(description)}" style="color:#00D5CC;">View video</a>`;
      } else if (typeof description === 'string') {
        descriptionHTML = formatText(description);
      } else if (typeof description === 'number' || typeof description === 'boolean') {
        descriptionHTML = escapeHtml(String(description));
      } else {
        descriptionHTML = escapeHtml(String(description));
      }
    }

    let rowHTML = `
      <tr>
        <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; color: #00D5CC; font-weight: 500; vertical-align: top; width: 28%; word-break: break-word;">
          ${pdfText(field.label)}
        </td>
        <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; color: #666; white-space: normal; overflow-wrap: anywhere; word-break: break-word;${isSignature ? " width: 72%;" : ""}" ${isSignature ? `colspan="${1 + (sectionHasCondition ? 1 : 0) + (sectionHasCleanliness ? 1 : 0) + 1}"` : ""}>
          ${descriptionHTML}
        </td>
        ${!isSignature && sectionHasCondition ? `
          <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: center; width: 12%;">
            ${field.includeCondition && condition ? formatRating(condition, conditionScore) : '<span style="color: #999;">-</span>'}
          </td>
        ` : ''}
        ${!isSignature && sectionHasCleanliness ? `
          <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: center; width: 12%;">
            ${field.includeCleanliness && cleanliness ? formatRating(cleanliness, cleanlinessScore) : '<span style="color: #999;">-</span>'}
          </td>
        ` : ''}
        ${!isSignature ? `
        <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: center; width: 12%;">
          ${photoCount > 0 ? `<span style="color: #00D5CC; font-weight: 500;">${photoCount} photo${photoCount > 1 ? 's' : ''}</span>` : '<span style="color: #999;">-</span>'}
        </td>
        ` : ''}
      </tr>
    `;

    // Add note row if exists — split into description + maintenance + recommended panels
    if (note) {
      const sections = parseInspectionNote(note);
      const colspan = 2 + (sectionHasCondition ? 1 : 0) + (sectionHasCleanliness ? 1 : 0) + 1;
      const descriptionBlock = sections.description
        ? `<div style="margin-bottom: 8px; padding: 10px 12px; border-radius: 8px; border: 1px solid #e5e7eb; background: #f3f4f6;">
            <div style="font-weight: 700; color: #111827; font-size: 13px; margin-bottom: 4px;">Description</div>
            <div style="color: #374151; font-size: 13px; line-height: 1.5;">${formatText(sections.description)}</div>
          </div>`
        : !(showMaintenanceIssues && sections.maintenanceIssues) &&
            !(showRecommendedActions && sections.recommendedActions)
          ? `<div style="color: #78350f; font-size: 13px;">${formatText(note)}</div>`
          : "";
      const maintenanceBlock =
        showMaintenanceIssues && sections.maintenanceIssues
        ? `<div style="margin-top: 6px; padding: 10px 12px; border-radius: 8px; border: 1px solid #fecaca; background: #fef2f2;">
            <div style="font-weight: 700; color: #991b1b; font-size: 13px; margin-bottom: 4px;">Maintenance Issues</div>
            <div style="color: #7f1d1d; font-size: 13px; line-height: 1.5;">${formatText(sections.maintenanceIssues)}</div>
          </div>`
        : "";
      const recommendedBlock =
        showRecommendedActions && sections.recommendedActions
          ? `<div style="margin-top: 6px; padding: 10px 12px; border-radius: 8px; border: 1px solid #99f6e4; background: #f0fdfa;">
            <div style="font-weight: 700; color: #0f766e; font-size: 13px; margin-bottom: 4px;">Recommended Actions</div>
            <div style="color: #115e59; font-size: 13px; line-height: 1.5;">${formatText(sections.recommendedActions)}</div>
          </div>`
          : "";
      rowHTML += `
        <tr>
          <td colspan="${colspan}" style="padding: 10px 16px; border-bottom: 1px solid #e5e7eb; background: #f9fafb;">
            ${descriptionBlock}
            ${maintenanceBlock}
            ${recommendedBlock}
          </td>
        </tr>
      `;
    }

    // Build photo gallery for this field
    let photoHTML = '';
    if (photoCount > 0) {
      photoHTML = `
        <div style="margin-top: 20px;">
          <div class="keep-with-next" style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px; padding-left: 4px;">
            ${PDF_CAMERA_ICON_SVG}
            <span style="font-weight: 600; color: #333; font-size: 15px;">${pdfPhotoGalleryHeading(field.label)}</span>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 20px;">
            ${photos.map((photo, photoIndex) => `
              <div class="photo-card" style="width: 300px; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; background: white;">
                <div style="height: 200px; background: #f9fafb; position: relative;">
                  <img src="${sanitizeUrl(photo, baseUrl)}" alt="Photo" style="width: 100%; height: 100%; object-fit: cover;" />
                </div>
                <table style="width: 100%; border-collapse: collapse; font-size: 12px; border-top: 1px solid #e5e7eb;">
                  <tr>
                    <td style="padding: 8px 12px; color: #666; width: 60%;">Provided by</td>
                    <td style="padding: 8px 12px; color: #333; font-weight: 500; text-align: right;">${escapeHtml(inspectorName)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 12px; color: #666;">Captured (Certified by inspector)</td>
                    <td style="padding: 8px 12px; color: #333; font-weight: 500; text-align: right;">${escapeHtml(formattedDate)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 12px; color: #666;">Added</td>
                    <td style="padding: 8px 12px; color: #333; font-weight: 500; text-align: right;">${escapeHtml(formattedDate)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 8px 12px; color: #666;">Reference</td>
                    <td style="padding: 8px 12px; color: #333; font-weight: 500; text-align: right;">${fieldRef}.${photoIndex + 1}</td>
                  </tr>
                </table>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    return { rowHTML, photoHTML };
  };

  const appendCipFieldsForSectionRef = (
    section: TemplateSection,
    sectionRef: string,
    fieldCounter: number,
    sectionIndex: number,
    sectionHasCondition: boolean,
    sectionHasCleanliness: boolean,
    aliasRefs: string[] = [],
  ): { rowsHTML: string; photosHTML: string; fieldCounter: number } => {
    let rowsHTML = "";
    let photosHTML = "";
    let counter = fieldCounter;
    const sectionCips = getCipsForSection(templateStructure as any, section as any);
    if (isMetaSection(section) || !sectionCips.length) {
      return { rowsHTML, photosHTML, fieldCounter: counter };
    }

    for (const cip of sectionCips) {
      const countEntry =
        mergeEntriesAcrossRefs(
          entriesRecord,
          cipCountFieldKey(cip.id),
          sectionRef,
          aliasRefs,
        ) || entriesMap.get(`${sectionRef}-${cipCountFieldKey(cip.id)}`);
      const count = resolveCipInstanceCount(cip, countEntry?.valueJson);
      if (count < 1) continue;

      const expanded = expandCipFieldsForCount(cip, count);
      for (const exp of expanded) {
        const parsed = parseCipExpandedFieldKey(exp.id);
        const baseField = (cip.fields || []).find(
          (f) => String(f.id || f.key || "") === parsed?.fieldId,
        );
        const fieldForRow: TemplateField = {
          ...(baseField as TemplateField),
          id: exp.id,
          key: exp.id,
          label: exp.label,
          type: (baseField?.type as string) || "short_text",
        };
        if (!shouldIncludeField(fieldForRow)) {
          continue;
        }
        counter++;
        const { rowHTML, photoHTML } = renderFieldRow(
          fieldForRow,
          sectionRef,
          counter,
          sectionIndex,
          sectionHasCondition,
          sectionHasCleanliness,
          aliasRefs,
        );
        rowsHTML += rowHTML;
        if (photoHTML) photosHTML += photoHTML;
      }
    }

    return { rowsHTML, photosHTML, fieldCounter: counter };
  };

  // Generate sections HTML - Table format matching UI
  let sectionsHTML = "";
  const inspectionTocEntries: Array<{ key: string; label: string }> = [];
  sections.forEach((section, sectionIndex) => {
    if (isMetaSection(section)) {
      return;
    }
    const tocKey = sanitizeTocKey(`insp-${section.id || sectionIndex}`);

    // Inspection PDF tables intentionally omit Condition / Cleanliness columns
    const sectionHasCondition = false;
    const sectionHasCleanliness = false;

    // Expand like Capture/gallery: template.repeatable OR forced Kitchen/Living/etc,
    // or any entries already stored under sectionId/... instance refs.
    const hasInstanceEntries = dedupedEntries.some(
      (e) =>
        typeof e.sectionRef === "string" &&
        e.sectionRef.startsWith(`${section.id}/`),
    );
    const expandAsInstances =
      sectionShouldExpandAsInstances(
        section as any,
        templateStructure as any,
        repeatableCounts,
      ) || hasInstanceEntries;

    if (expandAsInstances) {
      // Extract all instances for this repeatable / forced room-type section
      const instances = getRepeatableInstances(section.id);
      
      if (instances.length === 0) {
        // No instances found, skip this section
        return;
      }
      if (section.title?.trim()) {
        inspectionTocEntries.push({ key: tocKey, label: stripPdfSymbols(section.title) });
      }

      // Render each instance separately with photos inline
      let sectionHTML = '';
      
      instances.forEach((instance, instanceIndex) => {
        const instanceSectionRef = instance.sectionRef;
        const instanceName = instance.title;
        let instanceTableRowsHTML = '';
        let instancePhotosGalleryHTML = '';
        let fieldCounter = 0;

        // Add instance header row
        const instanceHeaderColspan = 2 + (sectionHasCondition ? 1 : 0) + (sectionHasCleanliness ? 1 : 0) + 1;
        instanceTableRowsHTML += `
          <tr>
            <td colspan="${instanceHeaderColspan}" style="padding: 12px 16px; border-bottom: 2px solid #00D5CC; background: #f0fdfa; font-weight: 600; color: #00D5CC;">
              ${escapeHtml(instanceName)}
            </td>
          </tr>
        `;

        // Render fields for this instance
        section.fields.forEach((field) => {
          if (!shouldIncludeField(field)) {
            return;
          }
          fieldCounter++;
          const { rowHTML, photoHTML } = renderFieldRow(
            field,
            instanceSectionRef,
            fieldCounter,
            sectionIndex,
            sectionHasCondition,
            sectionHasCleanliness,
            instance.aliasRefs || [],
          );
          instanceTableRowsHTML += rowHTML;
          if (photoHTML) {
            instancePhotosGalleryHTML += photoHTML;
          }
        });

        const cipRendered = appendCipFieldsForSectionRef(
          section,
          instanceSectionRef,
          fieldCounter,
          sectionIndex,
          sectionHasCondition,
          sectionHasCleanliness,
          instance.aliasRefs || [],
        );
        fieldCounter = cipRendered.fieldCounter;
        instanceTableRowsHTML += cipRendered.rowsHTML;
        instancePhotosGalleryHTML += cipRendered.photosHTML;

        // Build HTML for this instance: table + photos immediately after
        // Allow page breaks inside large sections — avoid only on small units (rows/photos)
        sectionHTML += `
          <div class="report-section-block" style="margin-bottom: 24px;">
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
              <thead>
                <tr style="background: #f9fafb;">
                  <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 42%; white-space: nowrap;">Room/Space</th>
                  <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Description</th>
                  ${sectionHasCondition ? '<th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Condition</th>' : ''}
                  ${sectionHasCleanliness ? '<th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Cleanliness</th>' : ''}
                  <th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Photos</th>
                </tr>
              </thead>
              <tbody>
                ${instanceTableRowsHTML}
              </tbody>
            </table>
            ${instancePhotosGalleryHTML}
          </div>
        `;
      });

      // Build section HTML with all instances (each with inline photos)
      sectionsHTML += `
        <div class="report-section report-section-room" style="position:relative; margin-bottom: 32px;">
          ${tocAnchorHtml(tocKey)}
          <h2 class="report-section-title">
            ${pdfText(section.title)}
          </h2>
          ${section.description ? `<p style="color: #666; margin-bottom: 12px; font-size: 14px;">${pdfText(section.description)}</p>` : ""}
          ${sectionHTML}
        </div>
      `;
    } else {
      // Non-repeatable section - use existing logic
      if (section.title?.trim()) {
        inspectionTocEntries.push({ key: tocKey, label: stripPdfSymbols(section.title) });
      }
      let tableRowsHTML = '';
      let photosGalleryHTML = '';
      let fieldCounter = 0;

      section.fields.forEach((field) => {
        if (!shouldIncludeField(field)) {
          return;
        }
        fieldCounter++;
        const { rowHTML, photoHTML } = renderFieldRow(
          field,
          section.id,
          fieldCounter,
          sectionIndex,
          sectionHasCondition,
          sectionHasCleanliness
        );
        tableRowsHTML += rowHTML;
        if (photoHTML) {
          photosGalleryHTML += photoHTML;
        }
      });

      const cipRendered = appendCipFieldsForSectionRef(
        section,
        section.id,
        fieldCounter,
        sectionIndex,
        sectionHasCondition,
        sectionHasCleanliness,
      );
      fieldCounter = cipRendered.fieldCounter;
      tableRowsHTML += cipRendered.rowsHTML;
      photosGalleryHTML += cipRendered.photosHTML;

      // Build section HTML with table format - always include all sections
      sectionsHTML += `
        <div class="report-section report-section-room" style="position:relative; margin-bottom: 32px;">
          ${tocAnchorHtml(tocKey)}
          <h2 class="report-section-title">
            ${pdfText(section.title)}
          </h2>
          ${section.description ? `<p style="color: #666; margin-bottom: 12px; font-size: 14px;">${pdfText(section.description)}</p>` : ""}
          
          <table style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
            <thead>
              <tr style="background: #f9fafb;">
                <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 42%; white-space: nowrap;">Room/Space</th>
                <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Description</th>
                ${sectionHasCondition ? '<th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Condition</th>' : ''}
                ${sectionHasCleanliness ? '<th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Cleanliness</th>' : ''}
                <th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb; width: 12%;">Photos</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHTML}
            </tbody>
          </table>

          ${photosGalleryHTML}
        </div>
      `;
    }
  });

  // Build cover page HTML conditionally - with custom title/subtitle support
  const coverTitle = config.coverPageTitle || 'Inspection Report';
  const coverSubtitle = config.coverPageSubtitle || '';
  // Trade associations section removed - not shown in report
  const tradeAssociationsPageHTML = '';

  const coverMetaRows: CoverMetaRow[] = [
    { label: assigneeRoleLabel, value: inspectorName },
    { label: "Inspection date", value: formattedDate },
  ];
  if (companyName) {
    coverMetaRows.push({ label: "Presented by", value: companyName });
  }
  coverMetaRows.push({
    label: "Inspection Type",
    value: inspectionTypeLabel,
  });
  const coverPageHTML = config.showCover
    ? buildWhiteCoverHtml({
        logoHtml: logoHtml || `<div class="cover-company-name">${escapeHtml(companyName)}</div>`,
        title: coverTitle,
        subtitle: coverSubtitle || null,
        subjectImageHtml: coverSubjectImageHtml,
        address: propertyAddress || propertyName,
        metaRows: coverMetaRows,
      })
    : "";

  // Build glossary HTML conditionally
  const glossaryHTML = config.showGlossary ? `
    <!-- Glossary of Terms - Landscape optimized 2-column layout -->
    <div class="report-section keep-together" style="position:relative; margin-bottom: 32px;">
      ${tocAnchorHtml("glossary")}
      <h2 class="report-section-title">
        Glossary of Terms
      </h2>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px;">
        <!-- Condition Ratings -->
        <div style="background: #f9fafb; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
          <h3 style="font-size: 14px; font-weight: 600; color: #3B7A8C; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px;">
            Condition Ratings
          </h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tbody>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; width: 40%;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #16a34a;"></span>
                    <strong style="color: #16a34a;">Excellent (5)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  New or like-new condition, no visible wear or damage
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #22c55e;"></span>
                    <strong style="color: #22c55e;">Good (4)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Minor wear consistent with normal use, fully functional
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #f59e0b;"></span>
                    <strong style="color: #f59e0b;">Fair (3)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Moderate wear or minor damage, may need attention soon
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #ef4444;"></span>
                    <strong style="color: #ef4444;">Poor (2)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Significant wear or damage, requires repair or replacement
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #dc2626;"></span>
                    <strong style="color: #dc2626;">Very Poor (1)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; color: #666; font-size: 13px;">
                  Severe damage or unusable, immediate action required
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        
        <!-- Cleanliness Ratings -->
        <div style="background: #f9fafb; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb;">
          <h3 style="font-size: 14px; font-weight: 600; color: #3B7A8C; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px;">
            Cleanliness Ratings
          </h3>
          <table style="width: 100%; border-collapse: collapse;">
            <tbody>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; width: 40%;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #16a34a;"></span>
                    <strong style="color: #16a34a;">Excellent (5)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Professionally cleaned, spotless condition
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #22c55e;"></span>
                    <strong style="color: #22c55e;">Good (4)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Clean with minor dust or marks, easily tidied
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #f59e0b;"></span>
                    <strong style="color: #f59e0b;">Fair (3)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Needs cleaning, visible dirt or stains present
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #ef4444;"></span>
                    <strong style="color: #ef4444;">Poor (2)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; color: #666; font-size: 13px;">
                  Significant cleaning required, heavy soiling
                </td>
              </tr>
              <tr>
                <td style="padding: 8px 0;">
                  <span style="display: inline-flex; align-items: center; gap: 8px;">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #dc2626;"></span>
                    <strong style="color: #dc2626;">Very Poor (1)</strong>
                  </span>
                </td>
                <td style="padding: 8px 0; color: #666; font-size: 13px;">
                  Unsanitary conditions, professional cleaning needed
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  ` : '';

  // Build maintenance log HTML conditionally
  const maintenanceLogHTML = config.showMaintenanceLog && maintenanceRequests && maintenanceRequests.length > 0 ? `
    <!-- Outstanding Maintenance Requests -->
    <div class="report-section" style="position:relative; margin-bottom: 32px;">
      ${tocAnchorHtml("maintenanceLog")}
      <h2 class="report-section-title">
        Outstanding Maintenance Requests
      </h2>
      <table style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
        <thead>
          <tr style="background: #f9fafb;">
            <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Title</th>
            <th style="padding: 12px 16px; text-align: left; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Category</th>
            <th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Priority</th>
            <th style="padding: 12px 16px; text-align: center; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Status</th>
            <th style="padding: 12px 16px; text-align: right; font-weight: 500; color: #666; font-size: 13px; border-bottom: 1px solid #e5e7eb;">Created</th>
          </tr>
        </thead>
        <tbody>
          ${maintenanceRequests.map(req => {
            const priorityColor = req.priority === 'urgent' || req.priority === 'high' ? '#ef4444' : 
                                  req.priority === 'medium' ? '#f59e0b' : '#22c55e';
            const statusColor = req.status === 'open' || req.status === 'pending' ? '#f59e0b' :
                               req.status === 'in_progress' ? '#3b82f6' :
                               req.status === 'completed' ? '#22c55e' : '#666';
            return `
              <tr>
                <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; color: #333; font-weight: 500;">
                  ${escapeHtml(req.title)}
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; color: #666;">
                  ${escapeHtml(req.category || '-')}
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: center;">
                  <span style="display: inline-flex; align-items: center; gap: 6px;">
                    <span style="width: 8px; height: 8px; border-radius: 50%; background: ${priorityColor};"></span>
                    <span style="color: ${priorityColor}; text-transform: capitalize;">${escapeHtml(req.priority || 'Normal')}</span>
                  </span>
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: center;">
                  <span style="color: ${statusColor}; text-transform: capitalize;">${escapeHtml(req.status.replace(/_/g, ' '))}</span>
                </td>
                <td style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; text-align: right; color: #666;">
                  ${format(new Date(req.createdAt), "MMM d, yyyy")}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  // Build Terms and Conditions HTML conditionally
  const termsConditionsHTML = config.showTermsConditions && config.termsConditionsText ? `
    <!-- Terms and Conditions -->
    <div class="report-section" style="position:relative; margin-bottom: 32px;">
      ${tocAnchorHtml("termsConditions")}
      <h2 class="report-section-title">
        Terms and Conditions
      </h2>
      <div style="background: #f9fafb; padding: 20px; border-radius: 8px; border: 1px solid #e5e7eb;">
        <div style="color: #333; font-size: 14px; line-height: 1.7;">${sanitizeRichText(config.termsConditionsText)}</div>
      </div>
    </div>
  ` : '';

  // Build Closing Section HTML conditionally
  const closingSectionHTML = config.showClosingSection && config.closingSectionText ? `
    <!-- Closing Section -->
    <div class="report-section" style="position:relative; margin-bottom: 32px;">
      ${tocAnchorHtml("closing")}
      ${config.closingSectionTitle ? `
        <h2 class="report-section-title">
          ${escapeHtml(config.closingSectionTitle)}
        </h2>
      ` : ""}
      <div style="background: #f0fdfa; padding: 20px; border-radius: 8px; border: 1px solid #00D5CC; border-left: 4px solid #00D5CC;">
        <div style="color: #333; font-size: 14px; line-height: 1.7;">${sanitizeRichText(config.closingSectionText)}</div>
      </div>
    </div>
  ` : '';

  const tradeMarksSectionHTML =
    config.showTradeMarks && trademarkHtml
      ? `
    <!-- Trade Marks -->
    <div class="report-section keep-together" style="position:relative; margin-bottom: 32px;">
      ${tocAnchorHtml("tradeMarks")}
      <h2 class="report-section-title">
        Trade Marks
      </h2>
      <div style="display: flex; justify-content: center; padding: 16px 0;">
        ${trademarkHtml}
      </div>
    </div>
  `
      : "";

  const floorPlanSectionHTML = buildFloorPlanSectionHTML(config, floorPlanData);
  const inspectionBodyHTML = config.showInspection ? sectionsHTML : "";

  const contentsEntries: Array<{ key: string; label: string }> = [];
  for (const id of config.sectionOrder) {
    if (id === "cover" || id === "contents") continue;
    switch (id) {
      case "floorPlan":
        if (floorPlanSectionHTML) {
          contentsEntries.push({ key: "floorPlan", label: REPORT_SECTION_META.floorPlan.label });
        }
        break;
      case "tradeMarks":
        if (tradeMarksSectionHTML) {
          contentsEntries.push({ key: "tradeMarks", label: REPORT_SECTION_META.tradeMarks.label });
        }
        break;
      case "glossary":
        if (glossaryHTML) {
          contentsEntries.push({ key: "glossary", label: REPORT_SECTION_META.glossary.label });
        }
        break;
      case "maintenanceLog":
        if (maintenanceLogHTML) {
          contentsEntries.push({ key: "maintenanceLog", label: REPORT_SECTION_META.maintenanceLog.label });
        }
        break;
      case "inspection":
        // Expand to every room/space section in the inspection (not a single "Inspection" line)
        if (inspectionTocEntries.length > 0) {
          contentsEntries.push(...inspectionTocEntries);
        } else if (inspectionBodyHTML) {
          contentsEntries.push({ key: "inspection", label: REPORT_SECTION_META.inspection.label });
        }
        break;
      case "termsConditions":
        if (termsConditionsHTML) {
          contentsEntries.push({
            key: "termsConditions",
            label: REPORT_SECTION_META.termsConditions.label,
          });
        }
        break;
      case "closing":
        if (closingSectionHTML) {
          contentsEntries.push({
            key: "closing",
            label: config.closingSectionTitle?.trim() || REPORT_SECTION_META.closing.label,
          });
        }
        break;
      default:
        break;
    }
  }

  const contentsPageHTML =
    config.showContentsPage && contentsEntries.length > 0
      ? `
    <!-- Contents Page -->
    <div class="report-section keep-together" style="margin-bottom: 32px; background: transparent;">
      <h2 class="report-section-title">
        Contents
      </h2>
      <ol style="margin: 0; padding-left: 0; list-style: none; color: #333; font-size: 14px; line-height: 1.9; background: transparent;">
        ${contentsEntries
          .map(
            (entry, index) => `
          <li style="display:flex;align-items:baseline;gap:8px;margin:0 0 4px;">
            <span style="flex:0 0 auto;min-width:1.6em;font-variant-numeric:tabular-nums;">${index + 1}.</span>
            <span style="flex:0 1 auto;max-width:70%;">${pdfText(entry.label)}</span>
            <span style="flex:1 1 auto;border-bottom:1px dotted #cbd5e1;margin:0 6px 0.35em;min-width:20px;"></span>
            ${tocPageSlotHtml(entry.key)}
          </li>`,
          )
          .join("")}
      </ol>
    </div>
  `
      : "";

  const sectionHtmlById: Record<ReportSectionId, string> = {
    cover: coverPageHTML,
    contents: contentsPageHTML,
    floorPlan: floorPlanSectionHTML,
    tradeMarks: tradeMarksSectionHTML,
    glossary: glossaryHTML,
    maintenanceLog: maintenanceLogHTML,
    inspection: inspectionBodyHTML,
    inventory: "",
    termsConditions: termsConditionsHTML,
    closing: closingSectionHTML,
  };

  // Cover stays a full-page lead-in when it is first; otherwise it follows the configured order in the body.
  const coverIsFirst =
    config.sectionOrder[0] === "cover" && Boolean(coverPageHTML);
  const leadingCoverHTML = coverIsFirst ? coverPageHTML : "";
  const orderedBodySectionsHTML = config.sectionOrder
    .filter((id) => !(coverIsFirst && id === "cover"))
    .map((id) => sectionHtmlById[id])
    .filter(Boolean)
    .join("\n");

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    
    html, body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.6;
      color: #333;
      background: #ffffff !important;
    }

    .container {
      max-width: 100%;
      padding: 0;
      background: transparent;
    }

    ${whiteCoverCss(themeFromOrgBranding(branding || null))}

    .cover-trademark {
      position: absolute;
      top: 40px;
      right: 40px;
      z-index: 1;
    }

    .cover-trademarks-row {
      position: absolute;
      top: 40px;
      right: 40px;
      z-index: 1;
      display: flex;
      flex-direction: row;
      gap: 16px;
      align-items: center;
    }

    .cover-trademark-img {
      max-height: 80px;
      max-width: 120px;
      width: auto;
      height: auto;
      object-fit: contain;
    }

    /* In-document summary header (not repeating page chrome — logo lives in Puppeteer header) */
    .header {
      background: transparent;
      padding: 4px 0 14px;
      border-bottom: 2px solid ${themeFromOrgBranding(branding || null).primary};
      margin: 0 0 20px 0;
      display: block;
      max-width: calc(100% - 96px);
    }

    .header-title {
      font-size: 22px;
      font-weight: 800;
      color: ${themeFromOrgBranding(branding || null).primary};
      line-height: 1.2;
    }

    .header-subtitle {
      font-size: 15px;
      color: ${themeFromOrgBranding(branding || null).secondary};
      font-weight: 600;
      margin-top: 4px;
    }

    /* Info grid - Landscape optimized for 3 columns */
    .info-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      margin-bottom: 24px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .info-item {
      background: #ffffff;
      padding: 14px 16px;
      border-radius: 8px;
      border: 1px solid #e5e7eb;
      border-left: 4px solid #00D5CC;
    }

    .info-item.full-width {
      grid-column: 1 / -1;
    }

    .info-label {
      font-size: 11px;
      color: #666;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
      font-weight: 600;
    }

    .info-value {
      font-size: 15px;
      color: #1a1a1a;
      font-weight: 500;
    }


    /* Section styles - Landscape optimized.
       Do NOT set page-break-inside:avoid on whole sections — tall rooms/photos
       force Chromium to leave nearly blank pages. Keep titles with content and
       avoid breaks only inside small units (rows, photo cards).
       Major sections (Contents, Glossary, Floor Plan, Inspection rooms, etc.)
       each start on a new page after the summary block. */
    .section,
    .report-section {
      margin-bottom: 28px;
      break-before: page;
      page-break-before: always;
    }

    .report-section-room {
      break-before: page;
      page-break-before: always;
    }

    .report-section-block + .report-section-block {
      break-before: page;
      page-break-before: always;
    }

    .keep-with-next {
      break-after: avoid;
      page-break-after: avoid;
    }

    ${sectionHeadingBannerCss(themeFromOrgBranding(branding || null).primary)}

    .photo-card,
    .keep-together {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    table {
      break-inside: auto;
      page-break-inside: auto;
    }

    thead {
      display: table-header-group;
    }

    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    /* Photo grid - Landscape optimized for more columns */
    .photo-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 12px;
    }

    .photo-item {
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .photo-item img {
      width: 100%;
      height: 140px;
      object-fit: cover;
    }

    @media print {
      .page-break {
        page-break-before: always;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    ${leadingCoverHTML}

    ${tradeAssociationsPageHTML}

    <!-- Main Content -->
    <div style="padding: 0;">
      <div class="header">
        <div class="header-title">Inspection Report</div>
        <div class="header-subtitle">${escapeHtml(propertyName)}</div>
      </div>

      <!-- Location Information - 3 column grid for landscape -->
      <div class="info-grid">
        <div class="info-item">
          <div class="info-label">${escapeHtml(locationAddressLabel)}</div>
          <div class="info-value">${escapeHtml(propertyAddressDisplay)}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Inspection Type</div>
          <div class="info-value">${escapeHtml(inspectionTypeLabel)}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Status</div>
          <div class="info-value">${escapeHtml(inspection.status.charAt(0).toUpperCase() + inspection.status.slice(1))}</div>
        </div>
        <div class="info-item">
          <div class="info-label">${escapeHtml(assigneeRoleLabel)}</div>
          <div class="info-value">${escapeHtml(inspectorName)}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Inspection Date</div>
          <div class="info-value">${escapeHtml(formattedDate)}</div>
        </div>
        <div class="info-item">
          <div class="info-label">Report Generated</div>
          <div class="info-value">${format(new Date(), "PPP")}</div>
        </div>
        ${aiNotesStatement(entries as any[]) ? `
          <div class="info-item full-width">
            <div class="info-label">AI assistance</div>
            <div class="info-value">${escapeHtml(aiNotesStatement(entries as any[]) || "")}</div>
          </div>
        ` : ""}
        ${inspection.notes ? `
          <div class="info-item full-width">
            <div class="info-label">General Notes</div>
            <div class="info-value">${escapeHtml(inspection.notes)}</div>
          </div>
        ` : ""}
      </div>

      ${orderedBodySectionsHTML}
    </div>
  </div>
</body>
</html>
  `;
  return applyBrandThemeToHtml(html, themeFromOrgBranding(branding || null));
}

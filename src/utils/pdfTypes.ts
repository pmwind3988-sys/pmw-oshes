/**
 * pdfTypes.ts — the data every PDF of a submission is drawn from.
 */
import type { CompanyProfile } from "../config/company";
import type { DocumentControlHeader, PdfConfig } from "../types";

export interface PdfFormData {
  surveyJson: {
    title?: string;
    description?: string;
    pages?: { name?: string; elements: Record<string, unknown>[] }[];
  };
  responseData: Record<string, unknown>;
  meta: {
    submittedBy: string;
    submittedAt: string;
    formTitle: string;
    formVersion: string;
    formStatus?: string;
    /** `[PREFIX-]DDMMYY-NNNN`, when the form issues reference numbers. */
    referenceNo?: string;
  };
  /** Layer results: each entry is one layer's data */
  layerResults?: PdfLayerResult[];
  isoStandards?: string;
  logoUrl?: string;
  pdfConfig?: PdfConfig;
  /** Document control header for the specific published profile. */
  documentHeader?: DocumentControlHeader;
  /** Letterhead identity. Defaults to the deployment's configured company. */
  company?: CompanyProfile;
  /**
   * The attached files follow this document in the same file — the "with
   * attachments" download. Each link then says where its file was added.
   */
  attachmentsAppended?: boolean;
  /** QR image (data URL) linking to the live record; printed beside the reference. */
  qrDataUrl?: string;
  /**
   * The picked location's address, printed as a caption under that answer
   * (e.g. "F2" with F2's address beneath it). A label only: it is not an
   * answer and is never stored. `field` is the location question's name.
   */
  locationNote?: { field: string; lines: string[] };
}

export interface PdfLayerResult {
  layerNumber: number;
  type: "approval" | "evaluation";
  status: string;
  email: string;
  signedAt?: string;
  rejection?: string;
  signature?: string;
  /** For evaluation layers: submitted field values */
  evaluationFields?: Record<string, unknown>;
  /** Evaluation SurveyJS elements used to render labels and field-aware values */
  evaluationSurveyElements?: Record<string, unknown>[];
  /** For evaluation layers: confirmer name/email */
  confirmerEmail?: string;
  confirmerName?: string;
  /** Name and post stamped at signing (`L{n}_ActedByName` / `L{n}_ActedByPosition`). */
  signerName?: string;
  signerPosition?: string;
  /** The layer's configured title, printed as the post when none was stamped. */
  layerTitle?: string;
  /**
   * `L{n}_Status` as written, when `status` is a display label. Tells a layer
   * its reviewer rejected from one rejected by an earlier layer's cascade
   * ("Rejected at Layer 2"), which nobody at this layer signed.
   */
  rawStatus?: string;
}

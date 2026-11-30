import type { LayerConfigItem } from "../types";
import { primaryFixedAssigneeEmail, validFixedAssigneeEmails } from "./layerAssignees";

/** email (lowercased) → display name, built from the SharePoint site user list. */
export type PeopleDirectory = Record<string, string>;

export function normalizeEmail(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = String(value).trim().toLowerCase();
  const loginName = trimmed.includes("|") ? trimmed.split("|").pop() ?? trimmed : trimmed;
  return loginName.replace(/^mailto:/, "");
}

/** "nurul.aziz@pmw.gov.my" → "Nurul Aziz". Only used when the directory has no better answer. */
export function nameFromEmail(email: string): string {
  const local = normalizeEmail(email).split("@")[0];
  if (!local) return "";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function displayName(email: string, directory: PeopleDirectory = {}): string {
  const key = normalizeEmail(email);
  if (!key) return "";
  return directory[key] || nameFromEmail(key);
}

/** First name only — the drawer's "Awaiting Nurul". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/**
 * The approval role a layer points at. A layer points at a role, not a person —
 * that is what makes reassignment safe — so prefer the configured role label,
 * then the department-approver role, then the layer title.
 */
export function layerRoleLabel(layer: LayerConfigItem | undefined, fallbackIndex = 0): string {
  if (!layer) return `Layer ${fallbackIndex + 1}`;
  if (layer.roleLabel?.trim()) return layer.roleLabel.trim();
  if (layer.assignee.type === "department-approver" && layer.assignee.roleValue?.trim()) {
    return layer.assignee.roleValue.trim();
  }
  if (layer.title?.trim()) return layer.title.trim();
  if (layer.type === "evaluation") return "Evaluator";
  return `Approver ${layer.layerNumber}`;
}

/** The email a layer is assigned to, when the config names one directly. */
export function layerAssigneeEmail(layer: LayerConfigItem | undefined): string {
  if (!layer) return "";
  return normalizeEmail(primaryFixedAssigneeEmail(layer.assignee));
}

/**
 * Who the first step goes to, as the form builder set it up: every named
 * person on a multi-person layer (any one of them can act), the person a form
 * answer names, or the department approver role. Naming only the first
 * mailbox told everyone else on the layer it was not theirs.
 */
export function layerAudienceLabel(layer: LayerConfigItem | undefined, directory: PeopleDirectory = {}): string {
  if (!layer) return "";
  const emails = validFixedAssigneeEmails(layer.assignee);
  if (emails.length === 1) return displayName(emails[0], directory);
  if (emails.length === 2) return `${displayName(emails[0], directory)} or ${displayName(emails[1], directory)}`;
  if (emails.length > 2) return `any of ${emails.length} named reviewers`;
  if (layer.assignee.type === "field-reference") return "the person named in the form";
  if (layer.assignee.type === "department-approver") {
    return layer.assignee.roleValue?.trim() || "the department approver";
  }
  return layerRoleLabel(layer);
}

/**
 * Two letters from a display name, or one from the email when there is no name
 * yet. Used by every avatar in the portal, so a person looks the same everywhere.
 */
export function initialsOf(name: string, email = ""): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (email.trim()[0] ?? "?").toUpperCase();
}

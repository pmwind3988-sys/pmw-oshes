/**
 * The statements a layer's signer signed under.
 *
 * A signature field's description is what the person read as they signed (the
 * Permit To Work's layer 2 work performer acknowledgement, in Malay and
 * English). The PDF prints it on that layer's card so the paper record carries
 * what was agreed to, not just the ink. Other fields' hints are input help
 * ("dd/mm/yyyy") and stay off the page.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function childElements(element: Record<string, unknown>): Record<string, unknown>[] {
  const children: Record<string, unknown>[] = [];
  for (const key of ["elements", "templateElements", "questions"]) {
    const value = element[key];
    if (Array.isArray(value)) children.push(...value.filter(isRecord));
  }
  return children;
}

export function signStatementsFor(elements: readonly unknown[] | undefined): string[] {
  const statements: string[] = [];
  const visit = (element: Record<string, unknown>): void => {
    const type = typeof element.type === "string" ? element.type.toLowerCase() : "";
    const description = typeof element.description === "string" ? element.description.trim() : "";
    if (type === "signaturepad" && description && !statements.includes(description)) statements.push(description);
    for (const child of childElements(element)) visit(child);
  };
  for (const element of elements ?? []) if (isRecord(element)) visit(element);
  return statements;
}

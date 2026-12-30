export type Operator = ">" | ">=" | "<" | "<=" | "==" | "!=" | "empty" | "not_empty";

export interface Branch { from?: string; field: string; op: Operator; value: unknown; target: string }

export interface FieldRule {
  /** Donnée et champ que la saisie remplit à l'envoi. */
  entity: string | null;
  field: string | null;
  required: boolean;
  format: "text" | "long_text" | "number" | "date" | "email" | "phone" | "select";
  options?: string[];
  message: string;
  min?: number;
  max?: number;
  min_length?: number;
  max_length?: number;
}

export interface Entity { name: string; label: string; fields: { name: string; label: string; type: string; options?: string[]; unit?: string; decimals?: number | boolean }[] }

export type DataRecord = Record<string, unknown> & { id: string };

export interface Overlay {
  align: string;
  justify: string;
  background: string;
  closeOutside: boolean;
  /** Se ferme seul après ce nombre de millisecondes. */
  autoClose?: number;
}

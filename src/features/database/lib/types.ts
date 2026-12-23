export interface DatabaseColumn {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  primaryKey: boolean;
  /** "users(id)" for a foreign key. */
  references: string | null;
}

export interface DatabaseTable {
  schema: string;
  name: string;
  isView: boolean;
  /** Row level security is on. */
  rowSecurity: boolean;
  estimatedRows: number;
  columns: DatabaseColumn[];
}

export interface TableRows {
  /** Every value as text, in the order of the table's columns. */
  rows: (string | null)[][];
  hasMore: boolean;
}

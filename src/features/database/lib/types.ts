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

export const keyOf = ({ schema, name }: DatabaseTable) => `${schema}.${name}`;

export const titleOf = (table: DatabaseTable) =>
  table.schema === "public" ? table.name : keyOf(table);

export interface TableRows {
  /** Every value as text, in the order of the table's columns. */
  rows: (string | null)[][];
  hasMore: boolean;
}

/** Which rows of a table to show, and in what order. */
export interface TableQuery {
  sort: { column: string; descending: boolean } | null;
  /** Text one of the row's values has in it; empty for every row. */
  filter: string;
}

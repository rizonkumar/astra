import { describe, expect, it } from "vitest";

import { deletions, privateReference, transactionStatement } from "./sql";

describe("deletions", () => {
  it.each([
    ["alter table a drop  column b; DELETE from c", "DROP COLUMN,DELETE FROM"],
    ["alter table a drop b", "DROP COLUMN"],
    ['alter table a add c int, drop if exists "b c"', "DROP COLUMN"],
    ["do $$ begin execute 'drop table a'; end $$", "DROP TABLE"],
    ["insert into a values ('it''s -- '); truncate a", "TRUNCATE"],
    ["select '--'; drop table a", "DROP TABLE"],
    ["select E'\\''; drop table a; --'", "DROP TABLE"],
    ['select 1 as "--"; drop table a', "DROP TABLE"],
    ["/* /* */ */ drop schema a", "DROP SCHEMA"],
  ])("finds %s", (sql, found) => {
    expect(deletions(sql).join()).toBe(found);
  });

  it.each([
    "create table a (id int) -- drop table x",
    "insert into d values ('truncate')",
    "/* /* */ drop table a */ select 1",
    "alter table a alter column b drop default, alter c drop not null",
    "alter table a drop constraint b",
    "create function f() returns void language sql as $f$ delete from a $f$",
    'select 1 as "drop table a"',
  ])("finds nothing in %s", (sql) => {
    expect(deletions(sql)).toEqual([]);
  });
});

describe("transactionStatement", () => {
  it.each([
    ["create table a (id int); COMMIT; drop table b", "COMMIT"],
    ["/* x */ begin; select 1; end", "BEGIN"],
    ["select 1;\n rollback", "ROLLBACK"],
    ["start  transaction", "START TRANSACTION"],
    ["select ';'; end", "END"],
  ])("finds the one in %s", (sql, found) => {
    expect(transactionStatement(sql)).toBe(found);
  });

  it.each([
    "do $$ begin perform 1; commit; end $$",
    "create function f() returns int language sql begin atomic select case when true then 1 end; select 2; end; select 1",
    "select 'x'; -- commit;",
    "savepoint a; rollback to a",
  ])("allows %s", (sql) => {
    expect(transactionStatement(sql)).toBeNull();
  });
});

describe("privateReference", () => {
  it.each([
    "select * from auth.users",
    'select * from "auth" . "users"',
    "select * from postgres.auth.users",
    "select * from vault/**/.decrypted_secrets",
    "select rolpassword from pg_catalog.pg_authid",
    "select query_to_xml('select * from au'||'th.users', true, true, '')",
    "select * from dblink('host=x', 'select 1') as t(a int)",
    'select * from u&"\\0061uth".users',
  ])("refuses %s", (sql) => {
    expect(privateReference(sql)).not.toBeNull();
  });

  it.each([
    "select * from todos where note = 'auth.users'",
    "select auth, vault from accounts",
    "select author.id from author",
    "select http from links",
  ])("allows %s", (sql) => {
    expect(privateReference(sql)).toBeNull();
  });
});

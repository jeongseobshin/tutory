#!/usr/bin/env python3
"""Emit src/lib/supabase/database.types.ts from a live database.

Introspects the schema created by supabase/migrations, so the TypeScript types
can never drift from the SQL. Run it against the throwaway local database:

    ./supabase/local/apply.sh tutory_test
    python3 scripts/gen-db-types.py > src/lib/supabase/database.types.ts

Only functions defined by the migrations are included; anything owned by an
extension (pgcrypto, btree_gist) is skipped.
"""
import os
import subprocess

PSQL = [
    "psql",
    "-h", os.environ.get("PGHOST", "/tmp"),
    "-p", os.environ.get("PGPORT", "55432"),
    "-U", os.environ.get("PGUSER", "postgres"),
    "-d", os.environ.get("PGDATABASE", "tutory_test"),
    "-tAF", "\x1f", "-c",
]

def q(sql):
    out = subprocess.run(PSQL + [sql], capture_output=True, text=True, check=True).stdout.strip()
    return [line.split("\x1f") for line in out.splitlines() if line]

enums = {}
for name, label in q("""
  select t.typname, e.enumlabel
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public'
  order by t.typname, e.enumsortorder"""):
    enums.setdefault(name, []).append(label)

SCALAR = {
    "uuid": "string", "text": "string", "character varying": "string", "date": "string",
    "timestamp with time zone": "string", "timestamp without time zone": "string",
    "integer": "number", "bigint": "number", "smallint": "number", "numeric": "number",
    "double precision": "number", "real": "number", "boolean": "boolean",
    "jsonb": "Json", "json": "Json",
}
ARRAY_INNER = {"text": "string", "varchar": "string", "uuid": "string", "int4": "number"}


def enum_ref(name):
    return 'Database["public"]["Enums"]["%s"]' % name


def ts_type(data_type, udt):
    if data_type == "ARRAY":
        inner = udt.lstrip("_")
        if inner in enums:
            return enum_ref(inner) + "[]"
        return ARRAY_INNER.get(inner, "string") + "[]"
    if data_type == "USER-DEFINED" and udt in enums:
        return enum_ref(udt)
    return SCALAR.get(data_type, "unknown")


tables = [r[0] for r in q("""
  select table_name from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'
  order by table_name""")]

cols = {}
for t, name, dt, udt, nullable, default, ident in q("""
  select table_name, column_name, data_type, udt_name, is_nullable,
         coalesce(column_default, ''), is_identity
  from information_schema.columns
  where table_schema = 'public'
  order by table_name, ordinal_position"""):
    cols.setdefault(t, []).append((name, ts_type(dt, udt), nullable == "YES", default != "" or ident == "YES"))

rels = {}
for tbl, fk, col, ref_tbl, ref_col, one_to_one in q("""
  select
    c.conrelid::regclass::text,
    c.conname,
    a.attname,
    c.confrelid::regclass::text,
    af.attname,
    (exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid and i.indisunique
        and i.indnatts = array_length(c.conkey, 1)
        and i.indkey::int2[] @> c.conkey and c.conkey @> i.indkey::int2[]
    ))::text
  from pg_constraint c
  join pg_namespace n on n.oid = c.connamespace
  join unnest(c.conkey) with ordinality as k(attnum, ord) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  join unnest(c.confkey) with ordinality as fk_(attnum, ord) on fk_.ord = k.ord
  join pg_attribute af on af.attrelid = c.confrelid and af.attnum = fk_.attnum
  where c.contype = 'f' and n.nspname = 'public'
  order by 1, 2, k.ord"""):
    entry = rels.setdefault((tbl, fk), {
        "referencedRelation": ref_tbl, "columns": [], "referencedColumns": [],
        "isOneToOne": one_to_one == "true",
    })
    entry["columns"].append(col)
    entry["referencedColumns"].append(ref_col)

by_table = {}
for (tbl, fk), entry in rels.items():
    by_table.setdefault(tbl, []).append((fk, entry))

# Maintained by a trigger, so callers never supply it.
TRIGGER_MAINTAINED = {("lessons", "ends_at")}

L = []
add = L.append
add("/**")
add(" * Database types for the Tutory Supabase schema.")
add(" *")
add(" * Generated from supabase/migrations by scripts/gen-db-types.py — regenerate")
add(" * with `npm run db:types` after changing a migration; do not edit by hand.")
add(" */")
add("")
add("export type Json =")
add("  | string")
add("  | number")
add("  | boolean")
add("  | null")
add("  | { [key: string]: Json | undefined }")
add("  | Json[];")
add("")
add("export interface Database {")
add("  public: {")
add("    Tables: {")
for t in tables:
    add("      %s: {" % t)
    for kind in ("Row", "Insert", "Update"):
        add("        %s: {" % kind)
        for name, ty, nullable, has_default in cols[t]:
            if kind == "Update":
                opt = "?"
            elif kind == "Insert" and (has_default or nullable or (t, name) in TRIGGER_MAINTAINED):
                opt = "?"
            else:
                opt = ""
            add("          %s%s: %s%s;" % (name, opt, ty, " | null" if nullable else ""))
        add("        };")
    add("        Relationships: [")
    for fk, entry in sorted(by_table.get(t, [])):
        add("          {")
        add('            foreignKeyName: "%s";' % fk)
        add("            columns: [%s];" % ", ".join('"%s"' % c for c in entry["columns"]))
        add("            isOneToOne: %s;" % ("true" if entry["isOneToOne"] else "false"))
        add('            referencedRelation: "%s";' % entry["referencedRelation"])
        add("            referencedColumns: [%s];" % ", ".join('"%s"' % c for c in entry["referencedColumns"]))
        add("          },")
    add("        ];")
    add("      };")
add("    };")
add("    Views: { [_ in never]: never };")

add("    Functions: {")
ARG = {"integer": "number", "int": "number", "text": "string", "uuid": "string",
       "date": "string", "jsonb": "Json", "boolean": "boolean", "numeric": "number",
       "bigint": "number"}


def arg_ts(t):
    t = t.strip()
    if t in ARG:
        return ARG[t]
    if t in enums:
        return enum_ref(t)
    return "unknown"


def ret_ts(r):
    r = r.strip()
    setof = r.startswith("SETOF ")
    base = r[6:].strip() if setof else r
    if base.startswith("TABLE("):
        fields = base[len("TABLE("):-1].split(",")
        parts = []
        for f in fields:
            bits = f.strip().split(None, 1)
            parts.append("%s: %s" % (bits[0], SCALAR.get(bits[1].strip(), "unknown")))
        return "{ %s }[]" % "; ".join(parts)
    if base in tables:
        ts = 'Database["public"]["Tables"]["%s"]["Row"]' % base
    elif base in enums:
        ts = enum_ref(base)
    elif base in ARG:
        ts = ARG[base]
    elif base == "void":
        ts = "undefined"
    else:
        ts = "unknown"
    return ts + "[]" if setof else ts


for name, args, ret in q("""
  select p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prokind = 'f'
    -- Trigger functions are never callable over RPC.
    and p.prorettype <> 'trigger'::regtype
    and (
      has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute')
    )
    -- Skip anything an extension brought along.
    and not exists (
      select 1 from pg_depend d
      where d.objid = p.oid and d.deptype = 'e'
    )
  order by p.proname"""):
    parts = []
    for a in [x for x in args.split(",") if x.strip()]:
        a = a.strip()
        optional = ""
        if " DEFAULT " in a:
            a = a.split(" DEFAULT ")[0].strip()
            optional = "?"  # PostgREST lets a defaulted argument be omitted.
        bits = a.split()
        parts.append("%s%s: %s" % (bits[0], optional, arg_ts(" ".join(bits[1:]))))
    add("      %s: { Args: %s; Returns: %s };" % (name, ("{ %s }" % "; ".join(parts)) if parts else "Record<string, never>", ret_ts(ret)))
add("    };")

add("    Enums: {")
for name, labels in sorted(enums.items()):
    add("      %s: %s;" % (name, " | ".join('"%s"' % x for x in labels)))
add("    };")
add("    CompositeTypes: { [_ in never]: never };")
add("  };")
add("}")
add("")
add('export type Tables<T extends keyof Database["public"]["Tables"]> =')
add('  Database["public"]["Tables"][T]["Row"];')
add('export type Inserts<T extends keyof Database["public"]["Tables"]> =')
add('  Database["public"]["Tables"][T]["Insert"];')
add('export type Enums<T extends keyof Database["public"]["Enums"]> =')
add('  Database["public"]["Enums"][T];')
add("")
print("\n".join(L))

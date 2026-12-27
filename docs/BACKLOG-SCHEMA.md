# FlowCraft Schema — backlog

Organised around a thesis, not a feature list: **the round trip is the product.**
`SQL → diagram → SQL → diff → migration` is the thing no other free
client-side tool does. Everything below either makes that lap survivable, makes
what it carries real, or connects it to something.

Read `SCHEMA-AUDIT.md` first — the two defects in Wave 1 are measured and
proven, not suspected.

## Wave 1 — Make the round trip survive a lap *(the thesis)* — **DONE, S2/S3**

1. **The type-capture defect.** Line 739's trailing `(?:\s+\w+)?` swallows the
   `NOT` of `NOT NULL`, so an imported column's type becomes `VARCHAR(255) NOT`
   and `genSQL` then appends `NOT NULL` to it. Every non-null column in every
   imported schema is corrupted. Proven by executing the second pass in SQLite:
   `near "NOT": syntax error`.
2. **One type vocabulary.** `parseSQLSchema` returns types uppercase, `genSQL`
   compares against lowercase `"serial"`, so the serial guard misses after an
   import. Cosmetic on Postgres, but the real finding is that the two halves of
   the round trip share no vocabulary at all. Normalise once, in one place, and
   have both READ it (rule 121).
3. **Dependency-ordered `CREATE TABLE`.** Topological sort over the FK graph,
   with a stated fallback when there is a cycle — self-references and mutual
   FKs are legal and need `ALTER TABLE ... ADD CONSTRAINT` after the creates.
   Say which strategy was chosen and what it costs.
4. **A suite that reads `FC_SCHEMA`, and a sweep.** `schema-migrations.test.mjs`
   hardcodes its source path, so nothing in Schema can be swept today.
5. **Execute the DDL as a manual gate.** Python's built-in `sqlite3` needs no
   dependency. `tools/verify-codegen.mjs` is the model. Both Wave 1 defects
   survived because generated code was read and never run (rule 133).

## Wave 2 — Make the schema real

Each item is five call sites — document model, field panel, `genSQL`,
`parseSQLSchema`, `diffSchemas` — moved together or the feature is a silent
no-op (rule 112).

1. `DEFAULT` values. 2. `ON DELETE` / `ON UPDATE` referential actions.
3. Indexes, including unique and multi-column. 4. `CHECK` constraints.
5. Composite primary and foreign keys. 6. Column and table comments.

## Wave 3 — Migration safety

A diff that names the **data loss**: a dropped column, a narrowed type, a
`NOT NULL` added to a table that may hold nulls, a dropped table. This is what
makes the migration generator worth more than `pg_dump | diff`, and it is the
same shape as Data's drift report — findings, not a diff, each one something a
person would act on.

## Wave 4 — Class models *(the useful slice of UML)*

An ERD is very nearly a class diagram. Emit ORM models from the same document:
SQLAlchemy, Django, Prisma, TypeORM. Codegen, reusing Data's discipline
exactly — resolve names ONCE, carry them on the model, every consumer reads
them (rule 121), and verify by EXECUTING the output where the language allows.

This is the answer to "make it UML" that does not become a second product.

## Wave 5 — Data ↔ Schema

1. **Infer a schema from a dataset.** `datasetProfile` (Data D8) already carries
   column names, the app's types, null rates and distinct counts. Propose a
   table with types and nullability filled in.
2. **Validate a dataset against a schema.** The reverse: does this CSV satisfy
   these constraints, and which rows do not?

Mostly wiring, and the shortest path out of "useless on its own".

## Product invariants — not features, constraints

* **Generated DDL must execute.** If it cannot be made to, say so in the output
  rather than emitting something that looks right (rule 57).
* **The picture is not the proof.** Every defect found in S1 was invisible on
  the canvas. Aim tests at what the app SAYS is true, not at what it draws.
* **Client-side, single file, no server.** The DDL and the migration are the
  product; running them is the user's.
* **One document model.** Anything `genSQL` can write, `parseSQLSchema` must
  read and `diffSchemas` must compare, or the round trip loses it silently.

## Deliberately not doing

**Full UML.** Sequence, activity, state, use-case, component and deployment
diagrams share no data model with the ERD. Nine of the fourteen types would be
a second app inside the first, competing with PlantUML and draw.io on nothing.
Wave 4 takes the one type that IS isomorphic and turns it into code, which
those tools cannot do.

**A live database connection.** Out of scope by architecture.

**Reverse-engineering from a live DB.** Same reason. Importing a `pg_dump`
schema file is in scope and is what `parseSQLSchema` is for — Wave 1 is what
makes that trustworthy.

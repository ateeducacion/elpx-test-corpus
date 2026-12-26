# Expected results

`corpus/index.json` is the contract between the corpus and the tools that use it. It is generated, never
edited by hand, and `bun run check:corpus` fails in CI if it or any file drifts from `src/cases.ts`.

```jsonc
{
  "schemaVersion": 1,
  "generator": "elpx-test-corpus",
  "cases": [
    {
      "id": "edge/missing-resource", // <category>/<name>; stable, safe to hard-code in tests
      "file": "edge/missing-resource.elpx", // path under corpus/
      "category": "edge", // valid | edge | invalid
      "seed": 1003, // the seed it was built from
      "description": "References a resource that is not in the package.",
      "tags": ["v4", "resources"], // filter cases by feature
      "sha256": "…", // of the file, to detect corruption or stale copies
      "size": 2654,
      "expected": {
        "opens": true, // eXeLearning 4 imports it
        "valid": true, // no errors
        "variant": "v4", // v4 | v3 | legacy | null (not a readable package)
        "pages": 1,
        "blocks": 1,
        "idevices": 1,
        "ideviceTypes": { "text": 1 },
        "resources": {
          "present": ["content/resources/present.png"],
          "referenced": ["content/resources/ghost.png", "content/resources/present.png"],
          "missing": ["content/resources/ghost.png"],
          "unused": [],
        },
        "errors": [],
        "warnings": ["MISSING_RESOURCE"],
        "fingerprint": "73914285…", // sha256 of the semantic summary, or null
      },
    },
  ],
}
```

## Categories

| Category  | Meaning                                                                                | Guaranteed by the tests                                                             |
| --------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `valid`   | What eXeLearning 4 writes. A tool must accept it without diagnostics.                  | `opens`, no errors, no warnings; eXeLearning re-saves it with the same fingerprint. |
| `edge`    | Opens, but stresses readers and writers. A tool must accept it; warnings are expected. | `opens`, no errors.                                                                 |
| `invalid` | A validator must report at least one error. Some still open in eXeLearning.            | At least one error, and the stated defect is really there.                          |

## Fields

- **`tags`** — `curriculum-drift` marks a case that declares competencias, criterios or saberes with the wording of
  eXeLearning 4.0.6’s `lomloe-ES-CN.json`, where it differs from the official text
  (`curriculo_lomloe_canarias` v1.1.5). It is what a resource made with eXeLearning 4.0.6 has, so a `valid`
  case can carry it: a tool that compares the text with the official one must expect a difference there.
  `theme:<name>` is the style of eXeLearning the case applies. `remote` marks a case with content of other
  sites: check that a tool keeps the addresses, and never make a test depend on the site answering.
- **`opens`** — whether eXeLearning 4's importer accepts the file. Verified against eXeLearning
  v4.0.6 by `test/upstream.test.ts`. A package can open and still be invalid
  (`invalid/duplicate-ids`, `invalid/zip-slip`).
- **`variant`** — `v4`: `content.xml` with namespace and CDATA. `v3`: the 3.0-era bare `<ode>`,
  entity-escaped. `legacy`: eXe 2.x `contentv3.xml`. `null`: not a ZIP, no `content.xml`, one whose root
  is not `<ode>`, or not safely readable.
- **`resources`** — paths inside the package. `referenced` lists every reference in `htmlView` and
  `jsonProperties`, percent-decoded, in both forms eXeLearning resolves: the long
  `{{context_path}}/content/resources/<path>` and the short `{{context_path}}/<path>`. References that live only inside
  XOR-obfuscated DataGame payloads are not listed: the sibling link anchors carry them, as in eXeLearning.
  Literal spaces are kept in URL-valued HTML attributes and recognized URL/path properties in JSON.
  In text and in `srcset` candidate lists they delimit references; use percent-encoding for spaces in
  those contexts. JSON-escaped HTML is scanned without changing its other escapes or formatting.
  `resourcesOf(bytes)` computes the same four lists for any package, for example a tool's output.
  Only the project's own HTML and JSON are read. The files an embedded page loads (`edge/embedded-web-app`) are
  listed in `unused` although it needs them: `UNUSED_RESOURCE` is a hint, not permission to delete.
- **`errors` / `warnings`** — diagnostic codes, below. A tool may use its own codes; map them to these in
  its tests. `MISSING_RESOURCE` and `UNUSED_RESOURCE` are derived from `resources`.
- **`fingerprint`** — see [Semantic fingerprint](#semantic-fingerprint). `null` when the package does
  not open, cannot be read safely or is `legacy`.

### Legacy packages

A `legacy` case (`edge/legacy-elp`) is a project of eXeLearning 2.x, whose iDevices and page tree are not
those of eXeLearning 4. Its expected results say what eXeLearning 4 has after importing it:

- **`pages`, `blocks`, `idevices`, `ideviceTypes`** — counted after the import: one block for each old
  iDevice, with its new type (a `ClozeIdevice` is a `form`). The children of the first page move up to its
  level, so the tree loses one level but no page.
- **`resources`** — names at the root of the ZIP, where 2.x keeps them, without `content*` files.
  `referenced` lists the files its iDevices use, which the XML writes as `resources/<name>`.
- **`fingerprint`** — `null`: there is no `content.xml` to summarize, and every import creates new ids.
  `test/upstream.test.ts` compares the imported project with the case's model instead.

The package has no `content.data` (a Python pickle of the same project) and no `content.xsd`, which a file
saved by eXeLearning 2.x does have. eXeLearning 4 reads neither.

## Diagnostic codes

Codes in **bold** are the ones eXeLearning's own `ode-xml-validator.ts` uses; keep the same names.

| Code                                                                                                      | Severity | Meaning                                                                                         |
| --------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `ZIP_INVALID`                                                                                             | error    | Not a ZIP, or a damaged one.                                                                    |
| `ZIP_ENCRYPTED`                                                                                           | error    | The entries are protected with a password.                                                      |
| `DUPLICATE_ENTRY`                                                                                         | error    | Two entries have the same path.                                                                 |
| `RESOURCE_CORRUPTED`                                                                                      | error    | The bytes of a resource do not match their CRC in the ZIP. The rest of the package can be read. |
| `UNSAFE_PATH`                                                                                             | error    | An entry path is absolute or climbs out with `..`.                                              |
| `NESTED_PACKAGE_AMBIGUOUS`                                                                                | error    | A ZIP with several `.elp`/`.elpx` and no `content.xml`.                                         |
| `CONTENT_XML_MISSING`                                                                                     | error    | No `content.xml`, `contentv3.xml` or single nested package.                                     |
| `XML_MALFORMED`                                                                                           | error    | `content.xml` is not well-formed.                                                               |
| `EXTERNAL_ENTITY`                                                                                         | error    | `content.xml` declares an entity that names a file or address outside it.                       |
| `ENCODING_MISMATCH`                                                                                       | error    | `content.xml` is not in the encoding it declares. It opens with some letters lost.              |
| **`MISSING_ROOT`**                                                                                        | error    | The root of `content.xml` is not `<ode>`.                                                       |
| **`MISSING_NAV_STRUCTURES`**                                                                              | error    | No `<odeNavStructures>`.                                                                        |
| **`MISSING_PAGE_ID`**, **`MISSING_BLOCK_PAGE_ID`**, **`MISSING_COMP_PAGE_ID`**                            | error    | Required ids missing.                                                                           |
| **`MISSING_BLOCK_ID`**, **`MISSING_COMP_BLOCK_ID`**, **`MISSING_IDEVICE_ID`**, **`MISSING_IDEVICE_TYPE`** | error    | Required ids or type missing in a block or an iDevice.                                          |
| `PAGE_CYCLE`                                                                                              | error    | A page is its own ancestor.                                                                     |
| `DUPLICATE_ID`                                                                                            | error    | Two pages, blocks or iDevices share an id.                                                      |
| `MISSING_RESOURCE`                                                                                        | warning  | A reference points at a file that is not in the package.                                        |
| `UNUSED_RESOURCE`                                                                                         | warning  | A file under `content/resources/` nothing references.                                           |
| `DUPLICATE_RESOURCE`                                                                                      | warning  | Two resources with identical bytes.                                                             |
| `EMPTY_RESOURCE`                                                                                          | warning  | A referenced resource has zero bytes.                                                           |
| `RESOURCE_TYPE_MISMATCH`                                                                                  | warning  | The bytes of a resource are not of the type its extension says.                                 |
| `LOCAL_FILE_REFERENCE`                                                                                    | warning  | An address (`file:///`) that only works on the computer of the author.                          |
| `INSECURE_REMOTE`                                                                                         | warning  | Embedded content with an `http://` address, blocked in a page served over HTTPS.                |
| `BROKEN_INTERNAL_LINK`                                                                                    | warning  | An `exe-node:` link to a page that does not exist.                                              |
| `CASE_COLLISION`                                                                                          | warning  | Two paths that differ only in case.                                                             |
| `MALFORMED_JSON_PROPERTIES`                                                                               | warning  | `jsonProperties` is not valid JSON (eXeLearning keeps it verbatim).                             |
| `ORPHAN_PAGE`                                                                                             | warning  | `odeParentPageId` points at no page.                                                            |
| `NO_PAGES`                                                                                                | warning  | The project has no pages.                                                                       |

## Hostile packages

`index.json` also has `hostile`: packages that a platform which extracts and serves them (an LMS, a CMS, a
repository) must refuse, although eXeLearning may open them. They are not in `cases` because the answer depends
on what the tool does: one that only reads the project may accept them.

`opens` says what eXeLearning 4 does today, not that it should: refusing these packages in the editor too would be
better for most of them. A platform must check them anyway, because a ZIP can be made without the editor.

```jsonc
{
  "id": "hostile/server-script",
  "file": "hostile/server-script.elpx",
  "seed": 3001,
  "description": "…",
  "tags": ["security", "names"],
  "sha256": "…",
  "size": 2655,
  "expected": {
    "opens": true, // eXeLearning 4 imports it
    "refuse": "SERVER_SCRIPT", // why a platform must refuse it
  },
}
```

| Reason             | Meaning                                                                         |
| ------------------ | ------------------------------------------------------------------------------- |
| `SERVER_SCRIPT`    | A file that a web server can run: PHP, CGI, ASP, JSP.                           |
| `SERVER_CONFIG`    | A file that configures a web server or PHP: `.htaccess`, `web.config`.          |
| `PATH_TOO_DEEP`    | More than 20 folders. Real courses nest up to 6.                                |
| `SYMLINK`          | An entry that is a symbolic link.                                               |
| `COMPRESSION_BOMB` | It is hundreds of times larger once extracted.                                  |
| `FALSE_SIZE`       | An entry with more bytes than its header says: count them while extracting.     |
| `UNSAFE_PATH`      | A name that is absolute, climbs out or is not portable. See `invalid/zip-slip`. |

A platform should also refuse the `invalid` cases with the tag `security`. A path that climbs out is an error for
every tool, so it is there and not here.

**`entry-names.json`** has `{ "name", "refuse", "why" }` for names of files in a ZIP: `refuse` is a reason of the
table, or `null` when the name must be accepted. It tests the function that decides without making a ZIP. A tool
may be stricter with names that are not in it.

## Semantic fingerprint

`summarize()` in `src/summary.ts` reduces a package to what learners and teachers see:

- `metadata`: every `odeProperties` key, except `pp_modified` and `pp_screenshot`, which change on every save;
- each page: id, parent, position among its siblings, title, properties (visibility, highlight…);
- each block: id, name, properties (teacher-only, minimized…), in order;
- each iDevice: id, type, properties, and `htmlView` and `jsonProperties` as text, in order. Questions,
  answers, feedback and game data live there, including XOR-obfuscated DataGame payloads.

It ignores ZIP order, compression, timestamps, XML formatting, CDATA versus entity escaping, and the stored
order numbers. `fingerprint()` is the SHA-256 of its canonical JSON.

It does not look inside resources: `pairs/subtitle-changed` rewords the subtitles of a video and keeps the
fingerprint. `filesChanged` tells it.

The expected fingerprint is computed from the case's model, not from the written file, and the tests check
that parsing the file gives the same one. The writer and the reader check each other.

`stripResourcePaths(summary)` replaces every resource reference with a placeholder. Two packages that are
equal after it differ at most in where their files live.

### The interoperability rule

A tool that transforms a package (optimizing media, converting, re-saving) must keep the fingerprint,
unless changing content is its job. When it legitimately rewrites references (renaming or converting a
file), compare with `elpx-corpus compare` and allow only those changes.

```ts
// elpx-optimizer, in its own test suite
for (const c of index.cases.filter((c) => c.expected.fingerprint)) {
  const out = await optimize(read(c.file));
  expect(fingerprint(summarize(out))).toBe(c.expected.fingerprint);
}
```

## Pairs

`index.json` also has `pairs`: a case and a variant of it with one known change. They tell a diff tool
what it must report, and a transforming tool what it may and may not change.

```jsonc
{
  "id": "pairs/answer-changed",
  "file": "pairs/answer-changed.elpx", // the variant
  "base": "valid/quiz-trueorfalse-instructions.elpx", // the case it was made from
  "description": "The correct answer of the first question flipped from true to false: one number in jsonProperties.",
  "tags": ["assessment", "json"],
  "sha256": "…",
  "size": 2876,
  "expected": {
    "equal": false, // same fingerprint as the base?
    "equalIgnoringResourcePaths": false, // same once stripResourcePaths is applied?
    "changes": ["changed pages[…].blocks[…].idevices[…].json"], // `compare` paths, without values
    "filesChanged": [], // files added, removed or with other bytes (content.xml aside)
  },
}
```

| `equal` | `equalIgnoringResourcePaths` | Meaning                                                                       | A diff tool                 | An optimizer may produce it           |
| ------- | ---------------------------- | ----------------------------------------------------------------------------- | --------------------------- | ------------------------------------- |
| true    | true                         | Nothing a learner or teacher sees changed (`repacked`, `image-recompressed`). | reports no content change   | yes                                   |
| false   | true                         | Only where files live changed (`resource-renamed`).                           | may report the renamed file | yes, when it renames, moves or merges |
| false   | false                        | Content, settings, navigation or metadata changed.                            | must report it              | never                                 |

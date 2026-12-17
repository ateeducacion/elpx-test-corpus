// Every case in the corpus. Each one is built from its own seed, so adding, removing or reordering
// cases never changes the bytes of another.
import { readFileSync } from 'node:fs';

import { unzipSync } from 'fflate';

import {
  type Block,
  contentXml,
  escapeXml,
  type Idevice,
  int,
  newId,
  newOdeId,
  type Page,
  pick,
  type Project,
  type Props,
  type Rng,
  zip,
} from './elpx.ts';
import * as legacy from './legacy.ts';
import { pdf, png, svg, wav } from './media.ts';
import { resourceReferences } from './summary.ts';

export type Category = 'valid' | 'edge' | 'invalid';

export interface Case {
  /** `<category>/<name>`; also the path of the file under corpus/, without extension. */
  id: string;
  seed: number;
  description: string;
  tags: string[];
  /** Defaults to `.elpx`. */
  ext?: string;
  /** Would eXeLearning 4's importer open it? */
  opens: boolean;
  /** Diagnostic codes a validator should report (docs/expected-results.md). Resource codes are added automatically. */
  errors?: string[];
  warnings?: string[];
  /** `project` is the model of the content; for a legacy .elp, what eXeLearning 4 makes of it. */
  build(r: Rng): { bytes: Uint8Array; project?: Project };
}

export const category = (c: Case): Category => c.id.split('/')[0] as Category;

// ---------- model helpers ----------

const R = '{{context_path}}/content/resources/';
// Read when a case is built, not when the library is imported.
const DTD = (): string => readFileSync(new URL('../content.dtd', import.meta.url), 'utf8');
/** See assets/README.md. */
const CLIP = (): Uint8Array => new Uint8Array(readFileSync(new URL('../assets/clip.mp4', import.meta.url)));

/** What eXeLearning's exporter adds to a case, for platforms that play the HTML and not content.xml. See assets/README.md. */
const player = (name: string): Record<string, Uint8Array> =>
  unzipSync(readFileSync(new URL(`../assets/${name}-player.zip`, import.meta.url)));

const project = (r: Rng, meta: Props, pages: Page[] | null, format: Project['format'] = 'v4'): Project => ({
  format,
  odeId: newOdeId(r),
  theme: 'base',
  // The defaults eXeLearning 4.0.6 writes on save, so a round trip through eXeLearning keeps the summary.
  meta: {
    pp_title: 'Untitled',
    pp_lang: 'en',
    pp_theme: 'base',
    pp_globalFont: 'default',
    pp_addExeLink: 'true',
    pp_addPagination: 'false',
    pp_addSearchBox: 'false',
    pp_addAccessibilityToolbar: 'false',
    pp_addMathJax: 'false',
    exportSource: 'true',
    pp_passScore: '5',
    pp_passScoreEveryActivity: 'false',
    ...meta,
  },
  pages,
});

const page = (
  r: Rng,
  title: string,
  blocks: Block[],
  o: { parent?: string; props?: Props; id?: string } = {},
): Page => ({
  id: o.id ?? newId(r, 'page'),
  parent: o.parent ?? '',
  title,
  props: {
    titlePage: title,
    visibility: 'true',
    highlight: 'false',
    hidePageTitle: 'false',
    editableInPage: 'false',
    titleNode: '',
    ...o.props,
  },
  blocks,
});

const block = (r: Rng, name: string, idevices: Idevice[], props: Props = {}): Block => ({
  id: newId(r, 'block'),
  name,
  props: { visibility: 'true', teacherOnly: 'false', allowToggle: 'true', minimized: 'false', cssClass: '', ...props },
  idevices,
});

const idevice = (id: string, type: string, html: string, json: string, props: Props = {}): Idevice => ({
  id,
  type,
  html,
  json,
  props: { visibility: 'true', teacherOnly: 'false', cssClass: '', ...props },
});

/** Pattern 1: the HTML in htmlView, mirrored as a JSON string in jsonProperties. */
const text = (r: Rng, html: string, props?: Props): Idevice => {
  const id = newId(r, 'idevice');
  return idevice(id, 'text', html, JSON.stringify({ ideviceId: id, textTextarea: html }), props);
};

/** Pattern 1 game: questions in jsonProperties, a scaffold in htmlView. */
const trueOrFalse = (r: Rng, questions: [string, 0 | 1, string][], instructions?: string): Idevice => {
  const id = newId(r, 'idevice');
  const questionsGame = questions.map(([question, solution, feedback]) => ({
    question,
    feedback,
    suggestion: '',
    solution,
  }));
  return idevice(
    id,
    'trueorfalse',
    instructions === undefined
      ? `<div class="trueorfalse-Container" data-game="trueorfalse" id="${id}-container">\n  <div class="trueorfalse-Game" id="${id}-game"></div>\n</div>`
      : // The scaffold the editor saves: the instructions are the only text in htmlView.
        [
          '<div class="exe-trueorfalse-container">',
          `  <div class="game-evaluation-ids js-hidden" data-id="${id}" data-evaluationb="false" data-evaluationid=""></div>`,
          `  <div class="TOFP-instructions">${instructions}</div>`,
          `  <div class="TOFP-MainContainer" data-instance="${id}" id="tofPMainContainer-${id}">`,
          `    <div class="TOFP-GameContainer" id="tofPGameContainer-${id}"></div>`,
          '  </div>',
          '  <div class="TOFP-After"></div>',
          '</div>',
        ].join('\n'),
    JSON.stringify({
      id,
      typeGame: 'TrueOrFalse',
      ...(instructions === undefined ? {} : { eXeGameInstructions: instructions }),
      questionsRandom: false,
      percentageQuestions: 100,
      isTest: false,
      questionsGame,
      isScorm: 0,
      ideviceId: id,
    }),
  );
};

/** Pattern 2, plain JSON: the game in a hidden DataGame div, images also in sibling link anchors. */
const flipcards = (r: Rng, cards: [string, string, string?][]): Idevice => {
  const id = newId(r, 'idevice');
  const data = {
    typeGame: 'FlipCards',
    id,
    cardsGame: cards.map(([front, back, image]) => ({
      id: '',
      type: 2,
      url: image ? R + image : '',
      eText: front,
      eTextBk: back,
      urlBk: '',
    })),
  };
  const json = JSON.stringify(data).replace(/&/g, '\\u0026').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const links = cards
    .map(([, , image], i) => (image ? `<a href="${R}${image}" class="js-hidden flipcards-LinkImages">${i}</a>` : ''))
    .join('');
  return idevice(
    id,
    'flipcards',
    `<div class="flipcards-IDevice"><div class="flipcards-DataGame js-hidden">${json}</div>${links}</div>`,
    '',
  );
};

/** eXeLearning's `helpers.encrypt`: XOR 146 per UTF-16 code unit, then legacy `escape()`. */
export const xor146 = (s: string): string => {
  // Per code unit, not per code point: an emoji's two surrogates are both XORed.
  let out = '';
  for (let i = 0; i < s.length; i++) out += String.fromCharCode(s.charCodeAt(i) ^ 146);
  return out;
};
const encrypt = (s: string): string => escape(xor146(s));

/** Pattern 2, XOR-obfuscated (quick questions): answers invisible to a plain-text scan. */
const quext = (r: Rng, questions: [string, string[], number][]): Idevice => {
  const id = newId(r, 'idevice');
  const data = {
    typeGame: 'QuExt',
    id,
    questionsGame: questions.map(([quextion, options, solution]) => ({
      type: 0,
      quextion,
      options,
      solution,
      url: '',
      audio: '',
    })),
  };
  return idevice(
    id,
    'quick-questions',
    `<div class="quext-IDevice"><div class="quext-version js-hidden">2</div><div class="quext-DataGame js-hidden">${encrypt(JSON.stringify(data))}</div></div>`,
    '',
  );
};

/** Pattern 3: interactive video, its slides as JSON inside the HTML, one image slide pointing at a resource. */
const interactiveVideo = (r: Rng, image: string): Idevice => {
  const id = newId(r, 'idevice');
  const contents = {
    slides: [
      { type: 'image', url: 0, startTime: 12 },
      { type: 'text', text: '<p>Pause and think.</p>', startTime: 30 },
    ],
    ideviceID: id,
  };
  return idevice(
    id,
    'interactive-video',
    [
      '<div class="exe-interactive-video">',
      '<p id="exe-interactive-video-file" class="js-hidden"><a href="https://www.youtube.com/watch?v=aqz-KE-bpKQ">youtube</a></p>',
      `<div id="exe-interactive-video-contents" style="display: none">${JSON.stringify(contents)}</div>`,
      '</div>',
      `<p class="exe-interactive-video-img sr-av"><img src="${R}${image}" id="exe-interactive-video-img-0" alt="" /></p>`,
    ].join('\n'),
    '',
  );
};

// ---------- LOMLOE curriculum declaration ----------

/** One curriculum element as the lomloe editor stores it in `lomloeSelections`. */
type LomloeSelection = Record<string, unknown> & { type: string };
interface LomloeArea {
  etapa: string;
  nivel: string;
  codArea: string;
  denominacion: string;
}
// Real codes and texts from eXeLearning's lomloe-ES-CN.json (curriculum text from the BOC: free to use, LPI art. 13).
const BIG: LomloeArea = { etapa: 'ESO', nivel: '1º ESO', codArea: 'BIG', denominacion: 'Biología y Geología' };
const MAT: LomloeArea = { etapa: 'ESO', nivel: '1º ESO', codArea: 'MAT', denominacion: 'Matemáticas' };
const SEP = '\x1f';

/** A criterio, with the competencia and descriptors the editor copies into the selection (Canarias: per criterio). */
const criterio = (
  a: LomloeArea,
  codigoComp: string,
  descripcionComp: string,
  codigoCriterio: string,
  descripcionCriterio: string,
  competenciasClave: string[],
  partial = false,
): LomloeSelection => ({
  id: ['criterio', a.etapa, a.nivel, a.codArea, codigoComp, codigoCriterio].join(SEP),
  type: 'criterio',
  dataset: 'ES-CN',
  ...a,
  codigoComp,
  descripcionComp,
  codigoCriterio,
  descripcionCriterio,
  competenciasClave,
  partial,
});

const saber = (
  a: LomloeArea,
  bloque: string,
  nombre: string,
  subtitulo1: string,
  subtitulo2 = '',
): LomloeSelection => ({
  id: ['saber', a.etapa, a.nivel, a.codArea, bloque, nombre].join(SEP),
  type: 'saber',
  dataset: 'ES-CN',
  ...a,
  bloque,
  nombre,
  subtitulo1,
  subtitulo2,
});

const SBIG01CE1_1 = criterio(
  BIG,
  'SBIGC1',
  'Interpretar y transmitir información y datos científicos, argumentando sobre ellos y utilizando diferentes formatos, para analizar conceptos y procesos de las ciencias biológicas y geológicas.',
  'SBIG01CE1.1',
  'Explicar conceptos y procesos biológicos y geológicos interpretando información en diferentes formatos, con el fin de elaborar conclusiones y compartir conocimiento con actitud cooperativa y respetuosa.',
  ['CCL1', 'CCL2', 'STEM4'],
);
const SBIG01SBI_1 = saber(
  BIG,
  'I. Proyecto científico',
  'SBIG01SBI.1',
  '1. Aproximación a los pasos del método científico (hipótesis, preguntas y conjeturas) a través de ejemplos de la vida cotidiana.',
);
const SBIG01SBI_2 = saber(
  BIG,
  'I. Proyecto científico',
  'SBIG01SBI.2',
  '2. Utilización de estrategias para la búsqueda de información, la colaboración y la comunicación de procesos, resultados o ideas científicas.',
);
const SMAT01CE1_1 = criterio(
  MAT,
  'SMATC1',
  'Interpretar, modelizar y resolver problemas de la vida cotidiana y propios de las matemáticas, aplicando diferentes estrategias y formas de razonamiento, para explorar distintas maneras de proceder y obtener posibles soluciones.',
  'SMAT01CE1.1',
  'Interpretar problemas matemáticos, identificando los datos y el objetivo, definiendo la relación que existe entre ellos y representando la información mediante herramientas manuales o digitales, compartiendo ideas y escuchando las de las demás personas y los diferentes enfoques del mismo problema con el fin de comprender el enunciado y explorar distintas maneras de proceder.',
  ['CCL1', 'CCL2', 'STEM1', 'CD2', 'CC2', 'CE3'],
);
/** The official text, as curriculo_lomloe_canarias v1.1.5 has it; the dataset dropped its first word. */
export const B6RO01CE3_3_OFFICIAL =
  'Identificar oportunidades de desarrollo personal, social, académico o profesional relacionadas con el ámbito artístico, comprendiendo su valor añadido y expresando la opinión personal de forma crítica y respetuosa.';

const esc = (s: unknown): string => (s ? escapeXml(String(s)) : '');
const tip = (s: unknown): string => (s ? ` data-lomloe-tip="${esc(s)}"` : '');

/** `generateSummaryHtml()` of the lomloe editor (lomloe/edition/lomloe.js), with its English UI strings. */
export function lomloeSummary(sels: LomloeSelection[]): string {
  if (!sels.length) return '<p>No curriculum elements selected.</p>';
  const crits = sels.filter((s) => s.type === 'criterio');
  const sabs = sels.filter((s) => s.type === 'saber');
  const sabBadge = (s: LomloeSelection): string =>
    `<span class="lomloe-saber-link-badge"${tip(`${s.subtitulo1 || ''}${s.subtitulo2 ? ` — ${s.subtitulo2}` : ''}`)}>${esc(s.nombre)}</span>`;
  let h = '<h3 class="lomloe-export-title">LOMLOE Curriculum Foundations</h3><p class="lomloe-export-meta">';
  h += `Foundations: <strong>LOMLOE — Islas Canarias</strong> &nbsp;|&nbsp; Selected elements: <strong>${sels.length}</strong>`;
  if (crits.length) h += ` (${crits.length} criteria`;
  if (sabs.length && crits.length) h += `, ${sabs.length} knowledge)`;
  else if (crits.length) h += ')';
  else if (sabs.length) h += ` (${sabs.length} knowledge)`;
  h += '</p>';
  if (crits.length) {
    // ponytail: Primaria/ESO/Bachillerato column order only; Infantil swaps two columns.
    const groups = new Map<unknown, LomloeSelection[]>();
    for (const c of crits) groups.set(c.codigoComp ?? '', [...(groups.get(c.codigoComp ?? '') ?? []), c]);
    h += '<table class="lomloe-export-table"><thead><tr>';
    h += `<th${tip('Specific Competencies')}>Spec. Comp.</th><th${tip('Assessment criteria')}>Eval. Criteria</th>`;
    h += `<th${tip('Operational descriptors')}>Operational descriptors</th>`;
    if (sabs.length) h += '<th>Basic knowledge</th>';
    h += '</tr></thead><tbody>';
    let first = true;
    for (const items of groups.values()) {
      items.forEach((c, i) => {
        h += '<tr>';
        if (i === 0) {
          const where = [c.etapa, c.nivel, c.denominacion].filter(Boolean).join(' · ');
          const compTip = c.descripcionComp ? `${where}\n\n${c.descripcionComp}` : where;
          h += `<td rowspan="${items.length}"><strong${tip(compTip)}>${esc(c.codigoComp)}</strong></td>`;
        }
        h += `<td><span class="lomloe-criterio-code-badge"${tip(c.descripcionCriterio)}>${esc(c.codigoCriterio)}</span>`;
        if (c.partial) h += ' <span class="lomloe-partial-indicator">(partial)</span>';
        h += '</td><td>';
        for (const cc of (c.competenciasClave as string[] | undefined) ?? [])
          h += `<span class="lomloe-cc-badge"${tip(cc)}>${esc(cc)}</span>`;
        h += '</td>';
        if (sabs.length && first) {
          h += `<td rowspan="${crits.length}" class="lomloe-saberes-cell">${sabs.map(sabBadge).join('')}</td>`;
          first = false;
        }
        h += '</tr>';
      });
    }
    h += '</tbody></table>';
  }
  if (sabs.length && !crits.length) {
    h += '<table class="lomloe-export-table"><thead><tr><th>Basic knowledge</th></tr></thead><tbody>';
    for (const s of sabs) h += `<tr><td>${sabBadge(s)}</td></tr>`;
    h += '</tbody></table>';
  }
  return h;
}

/**
 * The lomloe iDevice ("LOMLOE: Fundamentación Curricular"), a json component: the editor's `save()` object in
 * jsonProperties, the export template around the summary table in htmlView. `summary` overrides the table.
 */
const lomloe = (r: Rng, selections: LomloeSelection[], o: { summary?: string; props?: Props } = {}): Idevice => {
  const id = newId(r, 'idevice');
  const last = selections.at(-1);
  const summary = o.summary ?? lomloeSummary(selections);
  return idevice(
    id,
    'lomloe',
    `<div class="lomloeIdeviceContent">\n${summary}\n</div>`,
    JSON.stringify({
      ideviceId: id,
      lomloeDataset: 'ES-CN',
      lomloeActiveTab: last?.type === 'saber' ? 'saberes' : 'competencias',
      lomloeSelectedEtapa: last?.etapa ?? null,
      lomloeSelectedNivel: last?.nivel ?? null,
      lomloeSelectedMateria: last ? { codArea: last.codArea, denominacion: last.denominacion } : null,
      lomloeSelections: selections,
      // Only datasets with a `descriptors` catalogue (ES-VC, ES-PV) fill it; ES-CN has none.
      lomloeDescriptors: {},
      lomloeSummaryHtml: summary,
    }),
    o.props,
  );
};

/** A complete v4 package: content.xml, content.dtd, a stub index.html and the given files. */
/** An iDevice as the editor saved it: `{{id}}` is its id and `{{data}}` the game data, which eXeLearning encrypts. */
interface SavedIdevice {
  type: string;
  title: string;
  html: string;
  json?: unknown;
  data?: unknown;
}
const saved = (r: Rng, s: SavedIdevice): Idevice => {
  const id = newId(r, 'idevice');
  const fill = (v: unknown): string => JSON.stringify(v).replaceAll('{{id}}', id);
  const html = s.html.replaceAll('{{id}}', id).replace('{{data}}', () => encrypt(fill(s.data)));
  return idevice(id, s.type, html, s.json ? fill(s.json) : '');
};

const pkg = (p: Project, files: Record<string, string | Uint8Array> = {}, xml = contentXml(p)) => ({
  bytes: zip({
    'content.xml': xml,
    'content.dtd': DTD(),
    'index.html': `<!doctype html><title>${p.meta.pp_title}</title>\n`,
    ...files,
  }),
  project: p,
});

// ---------- seeded projects ----------

const WORDS = [
  'water',
  'cycle',
  'energy',
  'plant',
  'cell',
  'island',
  'volcano',
  'fraction',
  'poem',
  'map',
  'river',
  'atom',
  'history',
  'canary',
  'ocean',
  'rhythm',
];
const sentence = (r: Rng): string => {
  const s = Array.from({ length: int(r, 4, 10) }, () => pick(r, WORDS)).join(' ');
  return `${s[0]?.toUpperCase()}${s.slice(1)}.`;
};

/** A random but reproducible course: page tree, mixed iDevice types, some images. */
function seeded(r: Rng, pageCount: number, maxDepth: number): { bytes: Uint8Array; project: Project } {
  const pages: Page[] = [];
  const files: Record<string, Uint8Array> = {};
  const depth = new Map<string, number>();
  for (let i = 0; i < pageCount; i++) {
    const candidates = pages.filter((p) => (depth.get(p.id) ?? 0) < maxDepth - 1);
    const parent = i === 0 || r() < 0.3 || candidates.length === 0 ? '' : pick(r, candidates).id;
    const blocks = Array.from({ length: int(r, 1, 3) }, (_, b) =>
      block(
        r,
        `Section ${b + 1}`,
        Array.from({ length: int(r, 1, 3) }, () => {
          const kind = int(r, 0, 9);
          if (kind < 5) return text(r, `<p>${sentence(r)}</p><p>${sentence(r)}</p>`);
          if (kind < 7) return trueOrFalse(r, [[`<p>${sentence(r)}</p>`, int(r, 0, 1) as 0 | 1, '']]);
          if (kind < 8)
            return quext(r, [[sentence(r), [pick(r, WORDS), pick(r, WORDS), pick(r, WORDS)], int(r, 0, 2)]]);
          const name = `img-${Object.keys(files).length + 1}.png`;
          files[`content/resources/${name}`] = png([int(r, 0, 255), int(r, 0, 255), int(r, 0, 255)]);
          return text(r, `<p><img src="${R}${name}" alt="${pick(r, WORDS)}" /></p>`);
        }),
      ),
    );
    const p = page(r, `${i + 1}. ${sentence(r).slice(0, 40)}`, blocks, { parent });
    depth.set(p.id, parent ? (depth.get(parent) ?? 0) + 1 : 0);
    pages.push(p);
  }
  return pkg(
    project(r, { pp_title: `Seeded course (${pageCount} pages)`, pp_author: 'elpx-test-corpus' }, pages),
    files,
  );
}

// ---------- the corpus ----------

const one = (r: Rng, title: string, idevices: Idevice[], meta: Props = {}): Project =>
  project(r, { pp_title: title, ...meta }, [page(r, 'Home', [block(r, 'Content', idevices)])]);

export const CASES: Case[] = [
  // ----- valid: open cleanly, no diagnostics -----
  {
    id: 'valid/minimal',
    seed: 1,
    description: 'One page, one block, one text iDevice. The smallest package eXeLearning 4 writes.',
    tags: ['v4', 'text'],
    opens: true,
    build: (r) => pkg(one(r, 'Minimal project', [text(r, '<p>Hello, eXeLearning.</p>')])),
  },
  {
    id: 'valid/navigation-tree',
    seed: 2,
    description:
      'Seven pages three levels deep (two units with lessons and an activity), as a flat list linked by odeParentPageId.',
    tags: ['v4', 'navigation'],
    opens: true,
    build: (r) => {
      const u1 = page(r, 'Unit 1', [block(r, 'Intro', [text(r, '<p>Unit 1</p>')])]);
      const u2 = page(r, 'Unit 2', [block(r, 'Intro', [text(r, '<p>Unit 2</p>')])]);
      const l11 = page(r, 'Lesson 1.1', [], { parent: u1.id });
      const l12 = page(r, 'Lesson 1.2', [], { parent: u1.id });
      const a = page(r, 'Activity 1.1.a', [block(r, 'Task', [text(r, '<p>Deepest page</p>')])], { parent: l11.id });
      const l21 = page(r, 'Lesson 2.1', [], { parent: u2.id });
      const cover = page(r, 'Cover', [block(r, 'Welcome', [text(r, '<p>Start here</p>')])]);
      return pkg(project(r, { pp_title: 'Navigation tree' }, [cover, u1, l11, a, l12, u2, l21]));
    },
  },
  {
    id: 'valid/metadata-full',
    seed: 3,
    description:
      'Every standard odeProperties key, the legacy unprefixed ones, and non-ASCII values (Spanish, Greek, Arabic, emoji).',
    tags: ['v4', 'metadata', 'unicode'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Ciencias Naturales — 1.º ESO', [text(r, '<p>Ἀρχιμήδης · العربية · 🌋</p>')], {
          pp_subtitle: 'Unidad 3: El ciclo del agua',
          pp_author: 'Área de Tecnología Educativa',
          pp_description: 'Recurso educativo abierto con actividades interactivas & evaluación.',
          pp_lang: 'es',
          pp_license: 'creative commons: attribution - share alike 4.0',
          pp_licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
          pp_keywords: 'agua, ciclo, ciencias',
          pp_category: 'Natural sciences',
          pp_theme: 'base',
          pp_exelearning_version: '4.0.6',
          pp_addExeLink: 'true',
          pp_addPagination: 'true',
          pp_addSearchBox: 'false',
          pp_addAccessibilityToolbar: 'true',
          pp_addMathJax: 'false',
          pp_globalFont: 'default',
          pp_extraHeadContent: '<meta name="robots" content="noindex">',
          exportSource: 'true',
          footer: '<p>© 2026 <a href="https://example.org">Example</a></p>',
        }),
      ),
  },
  {
    id: 'valid/quiz-trueorfalse',
    seed: 4,
    description: 'A true/false game: questions, solutions and feedback live in jsonProperties (pattern 1).',
    tags: ['v4', 'idevice:trueorfalse', 'assessment'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'True or false', [
          trueOrFalse(r, [
            ['<p>Water boils at 100 °C at sea level.</p>', 1, '<p>Correct: at 1 atm.</p>'],
            ['<p>The Sun orbits the Earth.</p>', 0, '<p>It is the other way round.</p>'],
            ['<p>Teide is the highest peak in Spain.</p>', 1, ''],
            ['<p>2 &lt; 1</p>', 0, ''],
          ]),
        ]),
      ),
  },
  {
    id: 'valid/game-flipcards',
    seed: 5,
    description: 'Flip cards stored as plain JSON in a hidden DataGame div, with image link anchors (pattern 2).',
    tags: ['v4', 'idevice:flipcards', 'datagame', 'resources'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Flip cards', [
          flipcards(r, [
            ['H<sub>2</sub>O', 'Water', 'water.png'],
            ['NaCl', 'Salt'],
            ['CO<sub>2</sub>', 'Carbon dioxide', 'co2.png'],
          ]),
        ]),
        { 'content/resources/water.png': png([30, 120, 220]), 'content/resources/co2.png': png([90, 90, 90]) },
      ),
  },
  {
    id: 'valid/game-quext-encrypted',
    seed: 6,
    description:
      'Quick questions whose questions and answers are XOR-obfuscated in the DataGame div; a plain-text scan cannot see them.',
    tags: ['v4', 'idevice:quick-questions', 'datagame', 'encrypted', 'assessment'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Quick questions', [
          quext(r, [
            ['Which planet is known as the red planet?', ['Venus', 'Mars', 'Jupiter', 'Mercury'], 1],
            ['¿Cuántos lados tiene un hexágono?', ['5', '6', '8', '10'], 1],
          ]),
        ]),
      ),
  },
  {
    id: 'valid/interactive-video',
    seed: 7,
    description:
      'Interactive video: slides as JSON embedded in htmlView, an image slide that references a resource (pattern 3).',
    tags: ['v4', 'idevice:interactive-video', 'resources'],
    opens: true,
    build: (r) =>
      pkg(one(r, 'Interactive video', [interactiveVideo(r, 'slide-0.png')]), {
        'content/resources/slide-0.png': png([250, 200, 0], 32, 18),
      }),
  },
  {
    id: 'valid/resources-mixed',
    seed: 8,
    description:
      'PNG, SVG, PDF and WAV resources referenced from img, a, audio and from JSON-escaped HTML in jsonProperties, in subfolders.',
    tags: ['v4', 'resources', 'media'],
    opens: true,
    build: (r) => {
      const html = [
        `<p><img src="${R}images/photo.png" alt="Photo" width="16" height="16" /></p>`,
        `<p><img src="${R}images/diagram.svg" alt="Diagram" /></p>`,
        `<p><a href="${R}docs/worksheet.pdf">Worksheet (PDF)</a></p>`,
        `<p><audio controls="controls" src="${R}audio/tone.wav"></audio></p>`,
      ].join('\n');
      return pkg(one(r, 'Mixed resources', [text(r, html)]), {
        'content/resources/images/photo.png': png([200, 60, 60]),
        'content/resources/images/diagram.svg': svg('Diagram'),
        'content/resources/docs/worksheet.pdf': pdf('Worksheet: the water cycle'),
        'content/resources/audio/tone.wav': wav(0.25, 440),
      });
    },
  },
  {
    id: 'valid/visibility',
    seed: 9,
    description:
      'A hidden page, a teacher-only block, a minimized block and an invisible iDevice: properties a transformation must keep.',
    tags: ['v4', 'properties'],
    opens: true,
    build: (r) =>
      pkg(
        project(r, { pp_title: 'Visibility' }, [
          page(r, 'Visible page', [
            block(r, 'Teacher notes', [text(r, '<p>Answers: 1b, 2a.</p>')], { teacherOnly: 'true' }),
            block(r, 'Collapsed', [text(r, '<p>Open me</p>')], { minimized: 'true' }),
            block(r, 'Mixed', [text(r, '<p>Shown</p>'), text(r, '<p>Hidden</p>', { visibility: 'false' })]),
          ]),
          page(r, 'Hidden page', [block(r, 'Draft', [text(r, '<p>Work in progress</p>')])], {
            props: { visibility: 'false' },
          }),
        ]),
      ),
  },
  {
    id: 'valid/v3-entity-escaped',
    seed: 10,
    description:
      'An eXeLearning 3.0-era package: bare <ode> on one line, htmlView and jsonProperties entity-escaped instead of CDATA.',
    tags: ['v3', 'text'],
    opens: true,
    build: (r) => {
      const p = project(
        r,
        { pp_title: 'Legacy 3.0 project', pp_lang: 'es' },
        [
          page(r, 'Inicio', [
            block(r, 'Texto', [text(r, '<p>Un «texto» con <strong>marcas</strong> y símbolos.</p>')]),
          ]),
        ],
        'v3',
      );
      return {
        bytes: zip({ 'content.xml': contentXml(p), 'index.html': '<!doctype html><title>Legacy</title>\n' }),
        project: p,
      };
    },
  },
  {
    id: 'valid/quiz-trueorfalse-instructions',
    seed: 11,
    description:
      'A true/false game as the editor saves it: the instructions are the only text in htmlView; questions and solutions are only in jsonProperties.',
    tags: ['v4', 'idevice:trueorfalse', 'assessment'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'True or false with instructions', [
          trueOrFalse(
            r,
            [
              ['<p>The Earth is the third planet from the Sun.</p>', 1, '<p>After Mercury and Venus.</p>'],
              ['<p>Sound travels faster than light.</p>', 0, ''],
            ],
            '<p>Decide whether each sentence is true or false.</p>',
          ),
        ]),
      ),
  },
  {
    id: 'valid/video',
    seed: 12,
    description: 'A local MP4 (H.264 and AAC, encoded wastefully on purpose) with a poster image, in a text iDevice.',
    tags: ['v4', 'resources', 'media', 'video'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Video', [
          text(
            r,
            `<p><video width="426" height="240" controls="controls" poster="${R}poster.png"><source src="${R}clip.mp4" type="video/mp4" /></video></p>`,
          ),
        ]),
        { 'content/resources/clip.mp4': CLIP(), 'content/resources/poster.png': png([20, 30, 70], 426, 240) },
      ),
  },
  {
    id: 'valid/preview-isolation',
    seed: 17,
    description: 'Signal Studio, three graded lessons with theme and text scripts, local video and audio, and YouTube.',
    tags: [
      'v4',
      'idevice:text',
      'idevice:form',
      'idevice:trueorfalse',
      'idevice:scrambled-list',
      'grading',
      'resources',
      'video',
      'audio',
      'youtube',
      'theme',
      'scripts',
    ],
    opens: true,
    build: (r) => {
      const theme = 'corpus-preview';
      const scoring = { isScorm: 1, weighted: 100, repeatActivity: true, textButtonScorm: 'Check answers', time: 0 };
      const msgs = {
        msgYouScore: 'Your score',
        msgYouLastScore: 'Last score',
        msgScoreScorm: 'Practice mode. Scores are saved in a graded activity.',
        msgSaveAuto: 'Scores are saved automatically.',
        msgPlaySeveralTimes: 'You can try again.',
      };
      const form = newId(r, 'idevice');
      const frames = idevice(
        form,
        'form',
        '',
        JSON.stringify({
          ...scoring,
          id: form,
          ideviceId: form,
          passRate: 5,
          addBtnAnswers: true,
          msgs,
          eXeFormInstructions: '<p>Choose one answer.</p>',
          questionsData: [
            {
              activityType: 'selection',
              selectionType: 'single',
              baseText: '<p>How many frames make up the entire two-second clip?</p>',
              answers: [
                [false, '25 frames'],
                [true, '50 frames'],
                [false, '100 frames'],
              ],
            },
          ],
        }),
      );
      const pitch = trueOrFalse(
        r,
        [
          ['The 880 Hz tone vibrates twice as fast as the 440 Hz tone.', 1, '880 is twice 440.'],
          [
            'Doubling the frequency doubles the volume.',
            0,
            'Frequency changes pitch. The volume control changes level.',
          ],
        ],
        '<p>Decide whether each statement is true or false.</p>',
      );
      pitch.json = JSON.stringify({
        ...JSON.parse(pitch.json),
        ...scoring,
        isTest: true,
        eXeIdeviceTextAfter: '',
        // True or false replaces its default labels when the package supplies score messages.
        msgs: {
          ...msgs,
          msgTrue: 'True',
          msgFalse: 'False',
          msgOk: 'Correct',
          msgKO: 'Incorrect',
          msgSuggestion: 'Hint',
          msgCheck: 'Check',
          msgStartGame: 'Start',
          msgReboot: 'Try again',
          msgTime: 'Time per question',
          msgShow: 'Show',
          msgHide: 'Hide',
          msgNext: 'Next',
          msgPrevious: 'Previous',
        },
      });

      const list = newId(r, 'idevice');
      const instructions = '<p>Put the steps in order, from a blank project to an offline screening.</p>';
      const options = [
        'Record a clip',
        'Import the recording into the project',
        'Export the project with its media',
        'Disconnect and play the exported copy',
      ];
      const buttonText = 'Check order';
      const rightText = 'Ready for the screening!';
      const wrongText = 'Compare your sequence with the correct order.';
      const screening = idevice(
        list,
        'scrambled-list',
        `<div class="exe-sortableList" id="sl${list}" scorm="false">
          <div class="game-evaluation-ids js-hidden" data-id="${list}" data-evaluationid=""></div>
          <div class="exe-sortableList-instructions">${instructions}</div>
          <ul class="exe-sortableList-list">${options.map((s, i) => `<li data-orig-index="${i}">${s}</li>`).join('')}</ul>
          <div style="display:none"><p class="exe-sortableList-buttonText">${buttonText}</p>
          <p class="exe-sortableList-rightText">${rightText}</p><p class="exe-sortableList-wrongText">${wrongText}</p></div>
          <div class="exe-scorm-message"></div></div>`,
        JSON.stringify({
          ...scoring,
          msgs,
          id: list,
          ideviceId: list,
          typeGame: 'ScrambledList',
          instructions,
          options,
          buttonText,
          rightText,
          wrongText,
          attemptsNumber: 1,
          showSolutions: true,
        }),
      );

      const status =
        '<div class="studio-status"><span id="text-status">Text script inactive</span> <span id="theme-status">Theme script inactive</span></div>' +
        '<script>{const t = document.getElementById("text-status"); t.textContent = "Text script active"; t.classList.add("running");}</script>';
      const lesson = (
        title: string,
        label: string,
        headline: string,
        intro: string,
        media: string,
        task: string,
        activity: Idevice,
      ) =>
        page(r, title, [
          block(
            r,
            '',
            [
              text(
                r,
                `<section class="studio">
            <div class="studio-copy"><p class="studio-label">${label}</p><h2>${headline}</h2><p>${intro}</p></div>
            <figure>${media}</figure></section>${status}`,
              ),
            ],
            { allowToggle: 'false' },
          ),
          block(r, task, [activity], { allowToggle: 'false' }),
        ]);

      const tone = (hz: number, wave: string) => `<div class="studio-tone"><strong>${hz} Hz</strong>
        <svg aria-hidden="true" width="240" height="44" viewBox="0 0 240 44"><path d="M0 22${wave}" fill="none" stroke="currentColor" stroke-width="3"/></svg>
        <audio controls="controls" aria-label="${hz} Hz tone" src="${R}${hz}.wav"></audio></div>`;
      const p = project(r, { pp_title: 'Signal Studio', pp_theme: theme, pp_addPagination: 'true' }, [
        lesson(
          'Motion',
          '01 / 03 &nbsp; • &nbsp; Motion',
          'Frame by frame',
          'Play the test pattern, then pause it. Each still image is a <strong>frame</strong>. This clip runs at <strong>25 frames per second</strong> for exactly two seconds.',
          `<video controls="controls" playsinline="playsinline" width="426" height="240" poster="${R}studio.svg" aria-label="Moving colour bars and a steady tone" src="${R}clip.mp4"></video>
          <figcaption>Local MP4 &nbsp; / &nbsp; 00:02 &nbsp; / &nbsp; 25 fps</figcaption>`,
          'Count the frames',
          frames,
        ),
        lesson(
          'Sound',
          '02 / 03 &nbsp; • &nbsp; Sound',
          'Hear the difference',
          'Start at low volume. Play the tones in turn. Frequency counts vibrations per second in <strong>hertz (Hz)</strong>. More vibrations give a higher pitch, even at the same volume.',
          tone(440, 'q30 -40 60 0t60 0t60 0t60 0') +
            tone(880, 'q15 -40 30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0') +
            '<figcaption>Local WAV &nbsp; / &nbsp; Low and high pitch</figcaption>',
          'Test your ear',
          pitch,
        ),
        lesson(
          'Streaming',
          '03 / 03 &nbsp; • &nbsp; Streaming',
          'Take it offline',
          'The test pattern travels with this project. The film on this page streams from <strong>YouTube</strong>. For an offline screening, include your own recording in the export and test it without a connection.',
          '<iframe title="Big Buck Bunny" loading="lazy" width="426" height="240" src="https://www.youtube.com/embed/aqz-KE-bpKQ" allowfullscreen="allowfullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>' +
            '<figcaption><a href="https://www.youtube.com/watch?v=aqz-KE-bpKQ" target="_blank" rel="noopener">Big Buck Bunny</a> &nbsp; / &nbsp; Blender Foundation &nbsp; / &nbsp; Online</figcaption>',
          'Plan a screening',
          screening,
        ),
      ]);
      p.theme = theme;
      return pkg(p, {
        ...player('studio'),
        'content/resources/clip.mp4': CLIP(),
        'content/resources/studio.svg': readFileSync(new URL('../assets/studio-poster.svg', import.meta.url), 'utf8'),
        'content/resources/440.wav': wav(1.5, 440),
        'content/resources/880.wav': wav(1.5, 880),
        'theme/config.xml': `<theme><name>${theme}</name><title>Signal Studio</title><version>1.0</version></theme>`,
        'theme/style.css': readFileSync(new URL('../assets/studio.css', import.meta.url), 'utf8'),
        'theme/style.js':
          'document.addEventListener("DOMContentLoaded", () => { const marker = document.getElementById("theme-status"); if (marker) { marker.textContent = "Theme script active"; marker.classList.add("running"); } });',
      });
    },
  },
  {
    id: 'valid/script-isolation',
    seed: 22,
    description:
      'A read-only probe of what a package can reach on the platform that shows it, and six ways a package can run a script.',
    tags: ['v4', 'idevice:text', 'resources', 'scripts', 'isolation'],
    opens: true,
    build: (r) => {
      const checks: [string, string][] = [
        ['origin', 'An origin of its own (not an opaque one)'],
        ['parent', 'The page that embeds it'],
        ['top', 'The outermost page'],
        ['cookies', 'Cookies'],
        ['storage', 'Local storage'],
        ['scorm', 'A SCORM API'],
      ];
      const ways: [string, string][] = [
        ['inline', 'A script inside a Text iDevice'],
        ['file', 'A script file of the package'],
        ['handler', 'An event handler attribute'],
        ['head', 'The custom code of the project (head)'],
        ['svg', 'An SVG file with a script'],
        ['html', 'An HTML file of the package in a frame'],
      ];
      const rows = (attribute: string, items: [string, string][], initial: string): string =>
        items
          .map(([id, label]) => `<tr><th scope="row">${label}</th><td ${attribute}="${id}">${initial}</td></tr>`)
          .join('');
      // Files loaded in their own document may have another origin, so every way reports with a message.
      const ran = (way: string): string => `parent.postMessage({ scriptWay: "${way}" }, "*");`;
      const listen =
        'addEventListener("message", (e) => { const cell = document.querySelector(`[data-way="${CSS.escape(e.data?.scriptWay ?? "")}"]`); if (cell) cell.textContent = "ran"; });';
      const here = (way: string): string => `postMessage({ scriptWay: "${way}" }, "*");`;
      const probe = readFileSync(new URL('../assets/isolation-probe.js', import.meta.url), 'utf8');
      return pkg(
        project(
          r,
          {
            pp_title: 'Isolation probe',
            pp_addPagination: 'true',
            pp_extraHeadContent: `<script>${listen} addEventListener("DOMContentLoaded", () => { ${here('head')} });</script>`,
          },
          [
            page(r, 'What this content can reach', [
              block(r, 'Result', [
                text(
                  r,
                  [
                    '<p>Open this package from the platform you want to test. The probe only looks: it shows no values, sends nothing and changes nothing.</p>',
                    '<p><strong id="isolation-verdict">The probe did not run.</strong></p>',
                    `<table id="isolation-probe" class="exe-table" data-verdict="not run"><tbody>${rows('data-check', checks, 'not checked')}</tbody></table>`,
                    '<p>A platform that isolates packages blocks all six. A SCORM player has to share its API, so there the last one is expected to be reachable, and usually the others too.</p>',
                    `<script>${probe}</script>`,
                  ].join('\n'),
                ),
              ]),
            ]),
            page(r, 'Ways to run a script', [
              block(r, 'Six ways in', [
                text(
                  r,
                  [
                    '<p>Each row changes to “ran” when its script runs. An editor should run none of them. A preview or a published page may run them all, as long as the first page says “Isolated”.</p>',
                    `<table class="exe-table"><tbody>${rows('data-way', ways, 'did not run')}</tbody></table>`,
                    `<script>${here('inline')}</script>`,
                    `<script src="${R}way-file.js"></script>`,
                    `<p><img src="data:," alt="" width="1" height="1" onerror='${here('handler')}' /></p>`,
                    `<p><object type="image/svg+xml" data="${R}way.svg" width="240" height="40">SVG file</object></p>`,
                    `<p><iframe title="HTML file of the package" src="${R}way.html" width="240" height="60"></iframe></p>`,
                  ].join('\n'),
                ),
              ]),
            ]),
          ],
        ),
        {
          ...player('script-isolation'),
          'content/resources/way-file.js': here('file'),
          'content/resources/way.svg': `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="40"><text x="8" y="26">SVG file</text><script>${ran('svg')}</script></svg>`,
          'content/resources/way.html': `<!doctype html><html lang="en"><title>HTML file</title><p>HTML file</p><script>${ran('html')}</script></html>`,
        },
      );
    },
  },
  {
    id: 'valid/all-idevices',
    seed: 23,
    description:
      'Every iDevice of eXeLearning 4.0.6 (51 types), one per page, as its editor saved it. The 35 that can be graded report to SCORM with the same weight and count in the progress report.',
    tags: ['v4', 'all-idevices', 'resources', 'assessment', 'json', 'scorm', 'video', 'audio'],
    opens: true,
    build: (r) => {
      const asset = (name: string): Buffer => readFileSync(new URL(`../assets/${name}`, import.meta.url));
      const groups = JSON.parse(asset('all-idevices.json').toString()) as Record<string, SavedIdevice[]>;
      const intro: Record<string, string> = {
        'Information and presentation': 'Pages to read, watch and look at from every side. Only the map gives a score.',
        'Assessment and tracking':
          'Questions of every kind. The checklist and the progress report show how you are doing; the rest give a score.',
        'Interactive activities': 'Sort, match, drag and complete. Every page gives a score.',
        Games: 'The same weather words, now as games. Every page gives a score.',
        Science: 'Molecules, circuits and numbers behind the weather. Every page gives a score.',
      };
      const pages = [
        page(r, 'Weather lab', [
          block(r, 'Welcome', [
            text(
              r,
              '<p>This package has one page for each iDevice of eXeLearning, all about the weather. Export it to SCORM, or open it in a learning platform, to see which activities report a score.</p>',
            ),
          ]),
        ]),
      ];
      for (const [name, idevices] of Object.entries(groups)) {
        const group = page(r, name, [block(r, 'In this section', [text(r, `<p>${intro[name]}</p>`)])]);
        pages.push(group);
        for (const s of idevices)
          pages.push(page(r, s.title, [block(r, s.title, [saved(r, s)])], { parent: group.id }));
      }
      const weather = ['cloud', 'day', 'fog', 'night', 'panorama', 'rain', 'rainbow', 'snow', 'storm', 'sun', 'wind'];
      return pkg(
        project(
          r,
          {
            pp_title: 'Weather lab',
            pp_author: 'elpx-test-corpus',
            pp_description: 'One page for each iDevice of eXeLearning 4.0.6.',
            pp_license: 'creative commons: attribution - share alike 4.0',
            pp_licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
            pp_addPagination: 'true',
          },
          pages,
        ),
        {
          ...player('all-idevices'),
          ...Object.fromEntries(weather.map((n) => [`content/resources/${n}.svg`, asset(`weather/${n}.svg`)])),
          'content/resources/raindrop.glb': asset('weather/raindrop.glb'),
          'content/resources/clip.mp4': CLIP(),
          'content/resources/tone.wav': wav(0.5, 440),
          'content/resources/weather.pdf': pdf('Weather lab: worksheet'),
        },
      );
    },
  },
  {
    id: 'valid/lomloe-es-cn',
    seed: 13,
    description:
      'A curriculum declaration with the lomloe iDevice (Canary Islands dataset, 1.º ESO Biología y Geología): one criterio and two saberes, beside the activity they describe.',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) =>
      pkg(
        one(
          r,
          'El método científico',
          [
            lomloe(r, [SBIG01CE1_1, SBIG01SBI_1, SBIG01SBI_2]),
            text(r, '<p>Formula una pregunta sobre las plantas de tu barrio y diseña cómo comprobarla.</p>'),
          ],
          { pp_lang: 'es' },
        ),
      ),
  },
  {
    id: 'valid/lomloe-interdisciplinary',
    seed: 14,
    description:
      'An interdisciplinary declaration: criterios of two materias of 1.º ESO (Biología y Geología, Matemáticas) in one lomloe iDevice, one of them marked partial.',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Datos de un ecosistema', [lomloe(r, [SBIG01CE1_1, { ...SMAT01CE1_1, partial: true }])], {
          pp_lang: 'es',
        }),
      ),
  },
  {
    id: 'valid/lomloe-teacher-only',
    seed: 15,
    description: 'The curriculum declaration in a teacher-only block: learners do not see it, tools must keep it.',
    tags: ['v4', 'idevice:lomloe', 'curriculum', 'properties'],
    opens: true,
    build: (r) =>
      pkg(
        project(r, { pp_title: 'Fundamentación para el docente', pp_lang: 'es' }, [
          page(r, 'Inicio', [
            block(r, 'Actividad', [text(r, '<p>Busca información sobre un volcán de Canarias.</p>')]),
            block(r, 'Fundamentación curricular', [lomloe(r, [SBIG01CE1_1, SBIG01SBI_2])], { teacherOnly: 'true' }),
          ]),
        ]),
      ),
  },
  {
    id: 'valid/lomloe-with-quiz',
    seed: 16,
    description:
      'A small learning situation: the curriculum declaration on its own "Fundamentación curricular" page, sibling of the pages with the task and with a visible true/false quiz.',
    tags: ['v4', 'idevice:lomloe', 'idevice:trueorfalse', 'curriculum', 'assessment'],
    opens: true,
    build: (r) =>
      pkg(
        project(r, { pp_title: 'Volcanes de Canarias', pp_lang: 'es' }, [
          page(r, 'Situación de aprendizaje', [
            block(r, 'Reto', [
              text(r, '<p>¿Por qué hay volcanes en Canarias? Busca datos y explícalo a tu grupo.</p>'),
            ]),
          ]),
          page(r, 'Comprueba lo aprendido', [
            block(r, 'Cuestionario', [
              trueOrFalse(r, [
                ['<p>El Teide es un volcán.</p>', 1, ''],
                [
                  '<p>Todas las islas Canarias tienen la misma edad.</p>',
                  0,
                  '<p>Las occidentales son más jóvenes.</p>',
                ],
              ]),
            ]),
          ]),
          page(r, 'Fundamentación curricular', [block(r, 'Fundamentación curricular', [lomloe(r, [SBIG01CE1_1])])]),
        ]),
      ),
  },
  {
    id: 'valid/seeded-small',
    seed: 101,
    description: 'Seeded random course: 8 pages, depth ≤ 2.',
    tags: ['v4', 'seeded', 'resources'],
    opens: true,
    build: (r) => seeded(r, 8, 2),
  },
  {
    id: 'valid/seeded-medium',
    seed: 202,
    description: 'Seeded random course: 40 pages, depth ≤ 4.',
    tags: ['v4', 'seeded', 'resources'],
    opens: true,
    build: (r) => seeded(r, 40, 4),
  },
  {
    id: 'valid/seeded-large',
    seed: 303,
    description: 'Seeded random course: 200 pages, depth ≤ 6. For performance and scale.',
    tags: ['v4', 'seeded', 'resources', 'large'],
    opens: true,
    build: (r) => seeded(r, 200, 6),
  },

  {
    id: 'valid/resources-with-spaces',
    seed: 24,
    description:
      'Resource names and folders with literal spaces in htmlView and JSON-escaped HTML, as eXeLearning exports them.',
    tags: ['v4', 'resources', 'filenames', 'references'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Resources with spaces', [
          text(r, `<p><img src="${R}google drive/open with.png" alt="Open with" width="16" height="16" /></p>`),
        ]),
        { 'content/resources/google drive/open with.png': png([100, 160, 220]) },
      ),
  },

  // ----- edge: open, but stress readers and writers -----
  {
    id: 'edge/cdata-terminator',
    seed: 1001,
    description: 'Content containing "]]>", which the writer must split across CDATA sections.',
    tags: ['v4', 'xml', 'escaping'],
    opens: true,
    build: (r) => pkg(one(r, 'CDATA terminator', [text(r, '<pre><code>if (a[b[0]]>1) { /* ]]> */ }</code></pre>')])),
  },
  {
    id: 'edge/malformed-json-properties',
    seed: 1002,
    description:
      'A trueorfalse iDevice whose jsonProperties is not valid JSON; eXeLearning keeps it verbatim and the text iDevice beside it must still load.',
    tags: ['v4', 'json', 'idevice:trueorfalse'],
    opens: true,
    warnings: ['MALFORMED_JSON_PROPERTIES'],
    build: (r) => {
      const broken = trueOrFalse(r, [['<p>Broken</p>', 1, '']]);
      broken.json = broken.json.slice(0, -10);
      return pkg(one(r, 'Malformed JSON', [broken, text(r, '<p>Still here</p>')]));
    },
  },
  {
    id: 'edge/missing-resource',
    seed: 1003,
    description: 'References a resource that is not in the package.',
    tags: ['v4', 'resources'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Missing resource', [
          text(r, `<p><img src="${R}ghost.png" alt="" /></p><p><img src="${R}present.png" alt="" /></p>`),
        ]),
        { 'content/resources/present.png': png([0, 160, 0]) },
      ),
  },
  {
    id: 'edge/unused-resource',
    seed: 1004,
    description: 'Contains a resource nothing references.',
    tags: ['v4', 'resources'],
    opens: true,
    build: (r) =>
      pkg(one(r, 'Unused resource', [text(r, `<p><img src="${R}used.png" alt="" /></p>`)]), {
        'content/resources/used.png': png([0, 0, 200]),
        'content/resources/orphan.png': png([200, 0, 200]),
      }),
  },
  {
    id: 'edge/duplicate-resources',
    seed: 1005,
    description: 'Two resources with identical bytes under different names, both referenced.',
    tags: ['v4', 'resources'],
    opens: true,
    warnings: ['DUPLICATE_RESOURCE'],
    build: (r) => {
      const same = png([10, 20, 30]);
      return pkg(
        one(r, 'Duplicate resources', [
          text(r, `<p><img src="${R}a.png" alt="" /><img src="${R}copy/a-copy.png" alt="" /></p>`),
        ]),
        { 'content/resources/a.png': same, 'content/resources/copy/a-copy.png': same },
      );
    },
  },
  {
    id: 'edge/case-collision',
    seed: 1006,
    description: 'Photo.png and photo.png, both referenced: distinct on Linux, the same file on macOS and Windows.',
    tags: ['v4', 'resources', 'filenames'],
    opens: true,
    warnings: ['CASE_COLLISION'],
    build: (r) =>
      pkg(
        one(r, 'Case collision', [
          text(r, `<p><img src="${R}Photo.png" alt="upper" /><img src="${R}photo.png" alt="lower" /></p>`),
        ]),
        { 'content/resources/Photo.png': png([255, 0, 0]), 'content/resources/photo.png': png([0, 0, 255]) },
      ),
  },
  {
    id: 'edge/unicode-filenames',
    seed: 1007,
    description: 'Resource names with spaces, accents and non-Latin script, referenced percent-encoded.',
    tags: ['v4', 'resources', 'filenames', 'unicode'],
    opens: true,
    build: (r) => {
      const names = ['mapa de España.png', 'niño año.png', 'κύτταρο.png'];
      const html = names.map((n) => `<img src="${R}${encodeURIComponent(n)}" alt="" />`).join('');
      return pkg(
        one(r, 'Unicode file names', [text(r, `<p>${html}</p>`)]),
        Object.fromEntries(names.map((n, i) => [`content/resources/${n}`, png([i * 80, 100, 100])])),
      );
    },
  },
  {
    id: 'edge/orphan-parent',
    seed: 1008,
    description: 'A page whose odeParentPageId points at no page. eXeLearning drops it silently on import.',
    tags: ['v4', 'navigation'],
    opens: true,
    warnings: ['ORPHAN_PAGE'],
    build: (r) =>
      pkg(
        project(r, { pp_title: 'Orphan page' }, [
          page(r, 'Home', [block(r, 'Text', [text(r, '<p>Home</p>')])]),
          page(r, 'Lost', [block(r, 'Text', [text(r, '<p>Unreachable</p>')])], { parent: 'page-does-not-exist' }),
        ]),
      ),
  },
  {
    id: 'edge/empty-project',
    seed: 1009,
    description:
      'An empty <odeNavStructures/>: valid per the DTD and imported, but eXeLearning 4.0.6 cannot save it again.',
    tags: ['v4', 'navigation'],
    opens: true,
    warnings: ['NO_PAGES'],
    build: (r) => pkg(project(r, { pp_title: 'Empty project' }, [])),
  },
  {
    id: 'edge/unknown-idevice-type',
    seed: 1010,
    description: 'An iDevice type no eXeLearning version ships; tools must carry it through unchanged.',
    tags: ['v4', 'idevice:unknown'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Unknown iDevice', [
          idevice(newId(r, 'idevice'), 'future-widget', '<div class="future-widget">?</div>', '{"answer":42}'),
        ]),
      ),
  },
  {
    id: 'edge/wrapped-in-folder',
    seed: 1011,
    description:
      'Every entry under one top-level folder, as GitHub "Download ZIP" produces. The importer strips the prefix.',
    tags: ['v4', 'zip'],
    opens: true,
    build: (r) => {
      const p = one(r, 'Wrapped', [text(r, `<p><img src="${R}pic.png" alt="" /></p>`)]);
      const inner = unzipSync(pkg(p, { 'content/resources/pic.png': png([1, 2, 3]) }).bytes);
      return {
        bytes: zip(Object.fromEntries(Object.entries(inner).map(([n, b]) => [`my-course-main/${n}`, b]))),
        project: p,
      };
    },
  },
  {
    id: 'edge/nested-package',
    seed: 1012,
    ext: '.zip',
    description: 'A ZIP whose only content is an .elpx. The importer opens the inner package.',
    tags: ['v4', 'zip'],
    opens: true,
    build: (r) => {
      const inner = pkg(one(r, 'Nested', [text(r, '<p>Inside a zip</p>')]));
      return { bytes: zip({ 'course.elpx': inner.bytes, 'README.txt': 'Open course.elpx\n' }), project: inner.project };
    },
  },
  {
    id: 'edge/references-short-form',
    seed: 1013,
    description:
      'References written as {{context_path}}/<path>, without content/resources/: the form of eXeLearning 4.0.0-4.0.2 packages and of some converters. eXeLearning resolves both forms.',
    tags: ['v4', 'resources', 'references'],
    opens: true,
    build: (r) =>
      pkg(
        one(r, 'Short-form references', [
          text(
            r,
            '<p><img src="{{context_path}}/pic.png" alt="" /><img src="{{context_path}}/img/deep.png" alt="" /></p>',
          ),
        ]),
        { 'content/resources/pic.png': png([120, 0, 120]), 'content/resources/img/deep.png': png([0, 120, 120]) },
      ),
  },
  {
    id: 'edge/lomloe-unknown-code',
    seed: 1014,
    description:
      'A saber whose code is malformed in the dataset itself ("BLAM02SBII.1." with a trailing dot, shared by five saberes): no curriculum element has that code.',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) =>
      pkg(
        one(
          r,
          'Dioses y diosas',
          [
            lomloe(r, [
              saber(
                {
                  etapa: 'Bachillerato',
                  nivel: '2º Bachillerato',
                  codArea: 'LAM',
                  denominacion: 'La Mitología y las Artes',
                },
                'II. Personajes de la mitología clásica',
                'BLAM02SBII.1.',
                '1  Dioses y diosas:',
                '1.1  Reconocimiento de los dioses y las diosas preolímpicos, analizando el mito de la sucesión y la Titanomaquia.',
              ),
            ]),
          ],
          { pp_lang: 'es' },
        ),
      ),
  },
  {
    id: 'edge/lomloe-stale-text',
    seed: 1015,
    description:
      'A criterio whose copied description differs from the official one: B6RO01CE3.3 as the dataset has it, without its first word ("Identificar").',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) =>
      pkg(
        one(
          r,
          'Proyectos artísticos',
          [
            lomloe(r, [
              criterio(
                {
                  etapa: 'Bachillerato',
                  nivel: '1º Bachillerato',
                  codArea: '6RO',
                  denominacion: 'Proyectos Artísticos',
                },
                'B6ROC3',
                'Realizar proyectos artísticos, individuales o colectivos, asumiendo diferentes funciones, seleccionando espacios, técnicas, medios y soportes, e identificando oportunidades de desarrollo personal, social, académico y profesional, para expresar una intención expresiva o funcional y provocar un determinado efecto en el entorno.',
                'B6RO01CE3.3',
                B6RO01CE3_3_OFFICIAL.replace(/^Identificar /, ''),
                ['CCL5', 'CPSAA1.2', 'CPSAA3.1', 'CC3', 'CE1', 'CCEC3.1'],
              ),
            ]),
          ],
          { pp_lang: 'es' },
        ),
      ),
  },
  {
    id: 'edge/lomloe-summary-mismatch',
    seed: 1016,
    description:
      'lomloeSummaryHtml (what the export shows) lists a criterio that lomloeSelections (what the editor reloads) does not have.',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) =>
      pkg(
        one(
          r,
          'Resumen desfasado',
          [lomloe(r, [SBIG01SBI_1], { summary: lomloeSummary([SBIG01CE1_1, SBIG01SBI_1]) })],
          {
            pp_lang: 'es',
          },
        ),
      ),
  },
  {
    id: 'edge/lomloe-malformed-selections',
    seed: 1017,
    description:
      'lomloeSelections with a criterio missing its codigoCriterio and an element of an unknown type; the summary was rendered from them.',
    tags: ['v4', 'idevice:lomloe', 'curriculum', 'json'],
    opens: true,
    build: (r) => {
      const { codigoCriterio: _, ...noCode } = SBIG01CE1_1;
      return pkg(
        one(
          r,
          'Selecciones dañadas',
          [lomloe(r, [noCode as LomloeSelection, { id: 'x', type: 'objetivo', dataset: 'ES-CN' }])],
          {
            pp_lang: 'es',
          },
        ),
      );
    },
  },
  {
    id: 'edge/lomloe-empty',
    seed: 1018,
    description: 'A lomloe iDevice added and saved with nothing selected: no curriculum declared.',
    tags: ['v4', 'idevice:lomloe', 'curriculum'],
    opens: true,
    build: (r) => pkg(one(r, 'Sin fundamentación', [lomloe(r, [])], { pp_lang: 'es' })),
  },
  {
    id: 'edge/legacy-elp',
    seed: 1021,
    ext: '.elp',
    description:
      'A project of eXeLearning 2.9 (contentv3.xml, resources at the root of the ZIP): a four-level page tree and the iDevices its teachers used, an encrypted game included. No content.data or content.xsd, which eXeLearning 4 does not read.',
    tags: ['legacy', 'resources', 'assessment', 'json'],
    opens: true,
    build: (r) => {
      const course = 'La farera de Punta Cigüeña';
      const quiz = 'Comprueba lo aprendido';
      const word = (solution: string, definition: string) => ({
        word: solution,
        definition,
        type: 0,
        time: 1,
        x: 0,
        y: 0,
        author: '',
        alt: '',
        url: '',
        audio: '',
        msgHit: '',
        msgError: '',
        soundVideo: 1,
        imageVideo: 1,
        iVideo: 0,
        fVideo: 0,
        silentVideo: 0,
        tSilentVideo: 0,
        eText: '',
        percentageShow: 35,
      });
      const instructions = '<p>Lee la definición y completa la palabra del mar que falta.</p>';
      const game = {
        typeGame: 'Adivina',
        instructions,
        showMinimize: false,
        optionsRamdon: false,
        showSolution: true,
        timeShowSolution: 3,
        useLives: false,
        numberLives: 3,
        timeQuestion: 30,
        percentageShow: 30,
        itinerary: {
          showClue: false,
          clueGame: '',
          percentageClue: 40,
          showCodeAccess: false,
          codeAccess: '',
          messageCodeAccess: '',
        },
        wordsGame: [
          word('Señal', 'Serie de destellos que distingue a un faro de los demás'),
          word('Bajío', 'Fondo de arena o roca donde puede encallar un barco'),
          word('Linterna', 'Parte alta de la torre, acristalada, donde está la lámpara'),
        ],
        isScorm: 0,
        textButtonScorm: 'Guardar la puntuación',
        repeatActivity: false,
        textFeedBack: '',
        textAfter: '',
        caseSensitive: false,
        gameMode: 1,
        feedBack: false,
        percentajeFB: 100,
        version: 2,
        customMessages: false,
        percentajeQuestions: 100,
        modeBoard: false,
        activateTranslate: false,
        evaluation: false,
        evaluationID: '',
        id: '',
        // The labels the player shows.
        msgs: {
          msgPlayStart: 'Pulse aquí para jugar',
          msgReply: 'Responder',
          msgMoveOne: 'Pasar',
          msgIndicateWord: 'Proporcione una palabra o expresión',
          msgWrote: 'Escriba la palabra correcta y pulse en Responder. Si duda, pulse en Seguir.',
          msgHits: 'Aciertos',
          msgErrors: 'Errores',
          msgScore: 'Puntuación',
          msgYouScore: 'Su puntuación',
          msgPoints: 'puntos',
          msgQuestion: 'Pregunta',
          msgAnswer: 'Responder',
          msgNumQuestions: 'Número de preguntas',
          msgNoImage: 'Pregunta sin imágenes',
          msgTime: 'Límite de tiempo (mm:ss)',
          msgLive: 'Vida',
          msgCool: '¡Bien!',
          msgCorrect: 'Correcto',
          msgIncorrect: 'Incorrecto',
          msgSuccesses: '¡Correcto! | ¡Excelente! | ¡Muy bien!',
          msgFailures: '¡No era eso! | ¡Incorrecto! | ¡Error!',
          mgsAllQuestions: '¡Completadas las preguntas!',
          msgClue: '¡Genial! La pista es:',
          msgInformation: 'Información',
          msgAuthor: 'Autoría',
          msgAudio: 'Audio',
          msgClose: 'Cerrar',
          msgMinimize: 'Minimizar',
          msgMaximize: 'Maximizar',
          msgFullScreen: 'Pantalla completa',
          msgExitFullScreen: 'Salir del modo pantalla completa',
          msgTypeGame: 'Adivina',
        },
      };
      return legacy.legacyPackage(
        {
          title: course,
          author: 'Colegio Público Punta Cigüeña',
          description: 'Unidad breve sobre un faro, su farera y el lenguaje de la luz.',
          lang: 'es',
          name: 'farera',
        },
        {
          title: course,
          idevices: [
            legacy.freeText(
              r,
              'Texto libre',
              `<p><img src="resources/faro.png" alt="El faro de Punta Cigüeña" width="160" height="90" /></p><p>Aurelia Núñez encendió el faro de Punta Cigüeña durante treinta años. Aquí conocerás su torre, leerás su cuaderno y sabrás cómo avisa la luz a los barcos.</p><p>Cuando termines, ve a <a href="${legacy.nodeLink(course, quiz)}#auto_top">${quiz}</a>.</p>`,
            ),
          ],
          children: [
            {
              title: 'El faro por dentro',
              idevices: [
                legacy.jsIdevice(
                  r,
                  'Una luz con firma',
                  'text',
                  '<div class="exe-text"><p>Cada faro tiene su señal: el de Punta Cigüeña da <strong>tres destellos cada quince segundos</strong>.</p><p><img src="resources/destellos.svg" alt="Esquema de la señal" width="120" height="40" /></p><p>Con niebla, la luz no basta y suena la sirena:</p><p><audio controls="controls" src="resources/sirena.wav" class="mediaelement"><a href="resources/sirena.wav">sirena.wav</a></audio></p></div>',
                ),
                legacy.gallery(r, 'Los colores del faro', [
                  {
                    file: 'torre.png',
                    thumbnail: 'torreThumbnail.png',
                    caption: 'La torre, blanca para que se vea de día',
                    size: [64, 96],
                  },
                  {
                    file: 'linterna.png',
                    thumbnail: 'linternaThumbnail.png',
                    caption: 'La linterna, teñida de rojo al anochecer',
                    size: [96, 64],
                  },
                ]),
              ],
              children: [
                {
                  title: 'Una noche de niebla',
                  idevices: [
                    legacy.caseStudy(
                      r,
                      'El barco sin radio',
                      '<p>Son las tres de la madrugada. Un pesquero sin radio se acerca a los bajíos y la niebla tapa la luz. Aurelia está sola en la torre.</p>',
                      [
                        [
                          '<p>¿Cómo puede avisar Aurelia al pesquero?</p>',
                          'Ver qué hizo',
                          '<p>Puso en marcha la sirena y no la paró hasta que el barco viró.</p>',
                        ],
                        [
                          '<p>¿Qué debería anotar después en el cuaderno?</p>',
                          'Ver el parte',
                          '<p>La hora, el estado del mar y la maniobra del pesquero.</p>',
                        ],
                      ],
                    ),
                    legacy.reflection(
                      r,
                      '¿Y tú qué harías?',
                      '<p>Piensa en un trabajo que nadie ve, pero del que dependen otras personas. ¿Cómo lo harías más fácil?</p>',
                      'Una idea para empezar',
                      '<p>Aurelia pedía a los pescadores que le contaran cada mañana cómo se había visto la luz.</p>',
                    ),
                  ],
                  children: [
                    {
                      title: 'El cuaderno de Aurelia',
                      idevices: [
                        legacy.freeText(
                          r,
                          '12 de enero',
                          '<p>«Niebla cerrada desde las once. Sirena cada minuto. A las tres y diez, un pesquero vira al sur. Mañana, limpiar la lente y pedir más café.»</p>',
                        ),
                      ],
                    },
                  ],
                },
              ],
            },
            {
              title: quiz,
              idevices: [
                legacy.trueFalse(r, '¿Verdadero o falso?', '<p>Decide si cada frase es verdadera o falsa.</p>', [
                  {
                    text: '<p>Dos faros vecinos pueden tener la misma señal.</p>',
                    correct: false,
                    feedback: '<p>Si la compartieran, un barco no sabría cuál está viendo.</p>',
                    hint: '<p>Recuerda qué es la firma de un faro.</p>',
                  },
                  {
                    text: '<p>La sirena avisa cuando la niebla tapa la luz.</p>',
                    correct: true,
                    feedback: '<p>El sonido llega donde la luz no puede.</p>',
                    hint: '<p>Vuelve a «Una noche de niebla».</p>',
                  },
                ]),
                legacy.multiChoice(
                  r,
                  'La señal',
                  '<p>¿Cuántos destellos da el faro de Punta Cigüeña cada quince segundos?</p>',
                  '<p>Mira el esquema de «Una luz con firma».</p>',
                  [
                    ['<p>Uno</p>', false, '<p>Uno solo se confundiría con otra luz.</p>'],
                    ['<p>Tres</p>', true, '<p>Eso es: tres destellos y una pausa.</p>'],
                    ['<p>Quince</p>', false, '<p>Quince son los segundos.</p>'],
                  ],
                ),
                legacy.multiSelect(
                  r,
                  'Las tareas de la farera',
                  '<p>¿Qué tareas aparecen en el cuaderno de Aurelia?</p>',
                  [
                    ['<p>Hacer sonar la sirena</p>', true],
                    ['<p>Limpiar la lente</p>', true],
                    ['<p>Pintar la torre</p>', false],
                  ],
                  '<p>La pintura era cosa del verano: en enero no se menciona.</p>',
                ),
                legacy.cloze(
                  r,
                  'Completa el parte',
                  '<p>Escribe las palabras que faltan en el parte de la noche.</p>',
                  '<p>A las tres, un <u>pesquero</u> se acercó a los bajíos. La <u>niebla</u> tapaba la luz y la <u>sirena</u> lo hizo virar al sur.</p>',
                  '<p>Si te falta alguna, relee el caso «El barco sin radio».</p>',
                ),
                legacy.jsIdevice(
                  r,
                  'Palabras del mar',
                  'guess',
                  `<div class="adivina-IDevice"><div class="adivina-version js-hidden">2</div><div class="adivina-feedback-game"></div><div class="adivina-instructions gameQP-instructions">${instructions}</div><div class="adivina-DataGame js-hidden">${encrypt(JSON.stringify(game))}</div><div class="adivina-bns js-hidden">Su navegador no es compatible con esta herramienta.</div></div>`,
                ),
              ],
            },
            {
              title: 'Para saber más',
              idevices: [
                legacy.fileAttachment(
                  r,
                  'Ficha para imprimir',
                  '<p>Descarga la ficha y dibuja la señal de tu propio faro.</p>',
                  'ficha-del-faro.pdf',
                  'Ficha: diseña tu señal',
                ),
                legacy.externalUrl('Los faros en la enciclopedia', 'https://es.wikipedia.org/wiki/Faro', 500),
              ],
            },
          ],
        },
        {
          'destellos.svg': svg('*  *  *  (15 s)'),
          'faro.png': png([70, 130, 180], 160, 90),
          'ficha-del-faro.pdf': pdf('Ficha: la señal de mi faro'),
          'linterna.png': png([178, 34, 34], 96, 64),
          'linternaThumbnail.png': png([178, 34, 34], 24, 16),
          'sirena.wav': wav(1, 220),
          'torre.png': png([245, 245, 245], 64, 96),
          'torreThumbnail.png': png([245, 245, 245], 16, 24),
        },
      );
    },
  },

  // ----- invalid: a validator must report an error -----
  {
    id: 'invalid/not-a-zip',
    seed: 2001,
    description: 'Random bytes with an .elpx extension.',
    tags: ['zip'],
    opens: false,
    errors: ['ZIP_INVALID'],
    build: (r) => ({ bytes: Uint8Array.from({ length: 512 }, () => int(r, 0, 255)) }),
  },
  {
    id: 'invalid/truncated-zip',
    seed: 2002,
    description: 'A valid package cut in half: no central directory.',
    tags: ['zip'],
    opens: false,
    errors: ['ZIP_INVALID'],
    build: (r) => {
      const { bytes } = pkg(one(r, 'Truncated', [text(r, '<p>Cut</p>')]));
      return { bytes: bytes.slice(0, Math.floor(bytes.length / 2)) };
    },
  },
  {
    id: 'invalid/missing-content-xml',
    seed: 2003,
    description: 'A ZIP with a web export but no content.xml.',
    tags: ['zip', 'structure'],
    opens: false,
    errors: ['CONTENT_XML_MISSING'],
    build: () => ({
      bytes: zip({ 'index.html': '<!doctype html><title>Only HTML</title>\n', 'content/css/base.css': 'body{}\n' }),
    }),
  },
  {
    id: 'invalid/malformed-xml',
    seed: 2004,
    description: 'content.xml that is not well-formed (an unclosed element).',
    tags: ['xml'],
    opens: false,
    errors: ['XML_MALFORMED'],
    build: (r) => {
      const p = one(r, 'Malformed', [text(r, '<p>Broken XML</p>')]);
      return { bytes: pkg(p, {}, contentXml(p).replace('</pageName>', '')).bytes };
    },
  },
  {
    id: 'invalid/missing-nav-structures',
    seed: 2005,
    description:
      'No <odeNavStructures> element, required by the DTD. eXeLearning imports it as 0 pages with a warning.',
    tags: ['xml', 'structure'],
    opens: true,
    errors: ['MISSING_NAV_STRUCTURES'],
    build: (r) => pkg(project(r, { pp_title: 'No navigation' }, null)),
  },
  {
    id: 'invalid/missing-page-id',
    seed: 2006,
    description:
      'A page (and its block and iDevice) without <odePageId>. eXeLearning 4.0.6 fails to import it (stack overflow, exelearning#2865).',
    tags: ['xml', 'structure'],
    opens: false,
    errors: ['MISSING_PAGE_ID', 'MISSING_BLOCK_PAGE_ID', 'MISSING_COMP_PAGE_ID'],
    build: (r) =>
      pkg(
        project(r, { pp_title: 'No page id' }, [
          page(r, 'Anonymous', [block(r, 'Text', [text(r, '<p>Who am I?</p>')])], { id: '' }),
        ]),
      ),
  },
  {
    id: 'invalid/duplicate-ids',
    seed: 2007,
    description: 'Two pages and two iDevices sharing ids; navigation and links become ambiguous.',
    tags: ['xml', 'structure', 'ids'],
    opens: true,
    errors: ['DUPLICATE_ID'],
    build: (r) => {
      const a = text(r, '<p>First</p>');
      const b = { ...text(r, '<p>Second</p>'), id: a.id };
      return pkg(
        project(r, { pp_title: 'Duplicate ids' }, [
          page(r, 'One', [block(r, 'Text', [a])], { id: 'page-dup' }),
          page(r, 'Two', [block(r, 'Text', [b])], { id: 'page-dup' }),
        ]),
      );
    },
  },
  {
    id: 'invalid/zip-slip',
    seed: 2008,
    description:
      'An entry whose path climbs out of the extraction folder ("../"). eXeLearning ignores it; a tool must never write it to disk.',
    tags: ['zip', 'security'],
    opens: true,
    errors: ['UNSAFE_PATH'],
    build: (r) => {
      const p = one(r, 'Zip slip', [text(r, '<p>Innocent</p>')]);
      return { bytes: zip({ 'content.xml': contentXml(p), '../../evil.txt': 'pwned\n' }) };
    },
  },
  {
    id: 'invalid/multiple-nested-packages',
    seed: 2009,
    ext: '.zip',
    description: 'A ZIP holding two .elpx and no content.xml; the importer refuses to guess.',
    tags: ['zip'],
    opens: false,
    errors: ['NESTED_PACKAGE_AMBIGUOUS'],
    build: (r) => ({
      bytes: zip({
        'a.elpx': pkg(one(r, 'A', [text(r, '<p>A</p>')])).bytes,
        'b.elpx': pkg(one(r, 'B', [text(r, '<p>B</p>')])).bytes,
      }),
    }),
  },
];

/**
 * Resources a project's HTML and JSON reference, as package paths, decoded. Both forms count:
 * `{{context_path}}/content/resources/<path>` and the short `{{context_path}}/<path>`.
 */
export function referencedResources(p: Project): string[] {
  const refs = new Set<string>();
  for (const page of p.pages ?? [])
    for (const b of page.blocks)
      for (const d of b.idevices) for (const path of resourceReferences(d.html, d.json)) refs.add(path);
  return [...refs].sort();
}

// ---------- pairs ----------

/** A variant of a case with one known change, for tools that compare or transform packages. */
export interface Pair {
  /** `pairs/<name>`; the variant is written to corpus/<id>.elpx. */
  id: string;
  /** Id of the case it is a variant of. */
  base: string;
  description: string;
  tags: string[];
  /** Changes the project model; content.xml is rewritten from it. */
  mutate?(p: Project): void;
  /** Changes the package files, after content.xml is rewritten. */
  repack?(files: Record<string, Uint8Array>): Record<string, Uint8Array>;
}

const firstIdevice = (p: Project): Idevice => p.pages?.[0]?.blocks[0]?.idevices[0] as Idevice;
const pageTitled = (p: Project, title: string): Page => p.pages?.find((x) => x.title === title) as Page;
interface Game {
  questionsGame: [{ question: string; solution: number }, ...unknown[]];
}
const editJson = (d: Idevice, edit: (game: Game) => void): void => {
  const game = JSON.parse(d.json) as Game;
  edit(game);
  d.json = JSON.stringify(game);
};

/** Changes the selections of a lomloe iDevice and renders its summary again, as the editor does on save. */
const editLomloe = (d: Idevice, edit: (sels: LomloeSelection[]) => LomloeSelection[]): void => {
  const data = JSON.parse(d.json) as { lomloeSelections: LomloeSelection[]; lomloeSummaryHtml: string };
  data.lomloeSelections = edit(data.lomloeSelections);
  data.lomloeSummaryHtml = lomloeSummary(data.lomloeSelections);
  d.json = JSON.stringify(data);
  d.html = `<div class="lomloeIdeviceContent">\n${data.lomloeSummaryHtml}\n</div>`;
};

export const PAIRS: Pair[] = [
  // ----- nothing a learner or teacher sees changes -----
  {
    id: 'pairs/repacked',
    base: 'valid/resources-mixed',
    description: 'The same project with its ZIP entries and its odeProperties in reverse order.',
    tags: ['equal', 'zip', 'xml'],
    mutate: (p) => {
      p.meta = Object.fromEntries(Object.entries(p.meta).reverse());
    },
    repack: (files) => Object.fromEntries(Object.entries(files).reverse()),
  },
  {
    id: 'pairs/image-recompressed',
    base: 'valid/resources-mixed',
    description: 'One PNG encoded again: the same pixels in different bytes, as an optimizer leaves it.',
    tags: ['equal', 'resources'],
    repack: (files) => ({ ...files, 'content/resources/images/photo.png': png([200, 60, 60], 16, 16, 0) }),
  },
  {
    id: 'pairs/resource-renamed',
    base: 'valid/resources-mixed',
    description: 'A resource renamed and every reference to it rewritten. Equal once resource paths are ignored.',
    tags: ['resources', 'references'],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replaceAll('images/photo.png', 'images/foto.png');
      d.json = d.json.replaceAll('images/photo.png', 'images/foto.png');
    },
    repack: (files) =>
      Object.fromEntries(Object.entries(files).map(([n, b]) => [n.replace('images/photo.png', 'images/foto.png'), b])),
  },

  {
    id: 'pairs/resource-with-spaces-renamed',
    base: 'valid/resources-with-spaces',
    description:
      'A resource with literal spaces renamed to a different file and folder name, without changing content.',
    tags: ['resources', 'references', 'filenames'],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replaceAll('google drive/open with.png', 'new folder/new image.png');
      d.json = d.json.replaceAll('google drive/open with.png', 'new folder/new image.png');
    },
    repack: (files) =>
      Object.fromEntries(
        Object.entries(files).map(([n, b]) => [n.replace('google drive/open with.png', 'new folder/new image.png'), b]),
      ),
  },

  // ----- content changes -----
  {
    id: 'pairs/answer-changed',
    base: 'valid/quiz-trueorfalse-instructions',
    description: 'The correct answer of the first question flipped from true to false: one number in jsonProperties.',
    tags: ['assessment', 'json'],
    mutate: (p) =>
      editJson(firstIdevice(p), (j) => {
        j.questionsGame[0].solution = 0;
      }),
  },
  {
    id: 'pairs/question-text-changed',
    base: 'valid/quiz-trueorfalse-instructions',
    description: 'The statement of the first question reworded; htmlView is untouched.',
    tags: ['assessment', 'json'],
    mutate: (p) =>
      editJson(firstIdevice(p), (j) => {
        j.questionsGame[0].question = '<p>The Earth is the fourth planet from the Sun.</p>';
      }),
  },
  {
    id: 'pairs/encrypted-answer-changed',
    base: 'valid/game-quext-encrypted',
    description: 'The right option of the first question changed inside the XOR-obfuscated DataGame payload.',
    tags: ['assessment', 'datagame', 'encrypted'],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replace(/(quext-DataGame js-hidden">)([^<]+)/, (_, open: string, payload: string) => {
        const game = JSON.parse(xor146(unescape(payload))) as Game;
        game.questionsGame[0].solution = 0;
        return open + encrypt(JSON.stringify(game));
      });
    },
  },

  // ----- settings, navigation and metadata change -----
  {
    id: 'pairs/teacher-only-exposed',
    base: 'valid/visibility',
    description: 'The teacher-only block (the answers) made visible to learners.',
    tags: ['properties'],
    mutate: (p) => {
      const block = p.pages?.flatMap((x) => x.blocks).find((b) => b.props.teacherOnly === 'true') as Block;
      block.props.teacherOnly = 'false';
    },
  },
  {
    id: 'pairs/page-moved',
    base: 'valid/navigation-tree',
    description: 'Lesson 1.2 moved from Unit 1 to Unit 2.',
    tags: ['navigation'],
    mutate: (p) => {
      pageTitled(p, 'Lesson 1.2').parent = pageTitled(p, 'Unit 2').id;
    },
  },
  {
    id: 'pairs/pages-reordered',
    base: 'valid/navigation-tree',
    description: 'Unit 1 and Unit 2 swapped; their lessons follow them.',
    tags: ['navigation'],
    mutate: (p) => {
      const pages = p.pages as Page[];
      const [a, b] = [pages.indexOf(pageTitled(p, 'Unit 1')), pages.indexOf(pageTitled(p, 'Unit 2'))] as [
        number,
        number,
      ];
      [pages[a], pages[b]] = [pages[b] as Page, pages[a] as Page];
    },
  },
  {
    id: 'pairs/lomloe-partial-changed',
    base: 'valid/lomloe-es-cn',
    description:
      'The declared criterio marked as only partially addressed, as the editor saves it: selection and summary.',
    tags: ['curriculum', 'json'],
    mutate: (p) =>
      editLomloe(firstIdevice(p), (sels) => sels.map((s) => (s.type === 'criterio' ? { ...s, partial: true } : s))),
  },
  {
    id: 'pairs/lomloe-criterion-removed',
    base: 'valid/lomloe-es-cn',
    description: 'The declared criterio removed; only the two saberes remain.',
    tags: ['curriculum', 'json'],
    mutate: (p) => editLomloe(firstIdevice(p), (sels) => sels.filter((s) => s.type !== 'criterio')),
  },
  {
    id: 'pairs/license-changed',
    base: 'valid/metadata-full',
    description: 'The license (and its URL) changed from share-alike to non-commercial.',
    tags: ['metadata'],
    mutate: (p) => {
      p.meta.pp_license = 'creative commons: attribution - non commercial 4.0';
      p.meta.pp_licenseUrl = 'https://creativecommons.org/licenses/by-nc/4.0/';
    },
  },
];

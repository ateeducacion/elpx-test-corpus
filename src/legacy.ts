// Packages of eXeLearning 2.x (.elp): contentv3.xml is the graph of Python objects of the open project, as
// Twisted's XML jelly writes it. Classes, keys, key order and persistence versions are those of eXe 2.9.
// Left out, because eXeLearning 4 does not read them: content.data (a pickle of the same graph), content.xsd,
// the LOM metadata and eXe's own help texts, which are empty here.
import { createHash } from 'node:crypto';

import { escapeXml, int, type Page, type Project, type Rng, zip } from './elpx.ts';

// ---------- Python objects ----------

/** A byte string. A JS string is a `unicode`, an array a list and a plain object a dictionary. */
class Str {
  constructor(readonly value: string) {}
}
/** The `unicode` with the HTML of a field, which eXe marks with content="true". */
class Html {
  constructor(readonly value: string) {}
}
class Tuple {
  constructor(readonly items: Value[]) {}
}
class Instance {
  constructor(
    readonly cls: string,
    public dict: Fields,
  ) {}
}
type Fields = { [key: string]: Value };
type Value = string | number | boolean | null | Value[] | Fields | Str | Html | Tuple | Instance;

const str = (s: string): Str => new Str(s);
const instance = (cls: string, version: number, fields: Fields = {}): Instance =>
  new Instance(`exe.engine.${cls}`, { ...fields, [`exe.engine.${cls}.persistenceVersion`]: version });

// ---------- contentv3.xml ----------

/** Keys are sorted, but eXe writes these before the others and `children` after them. */
const FIRST = ['_title', 'idevices', 'instructionsForLearners', 'questionTextArea'];
const rank = (key: string): number => (FIRST.includes(key) ? 0 : key === 'children' ? 2 : 1);
const byKey = (a: string, b: string): number => rank(a) - rank(b) || (a < b ? -1 : 1);

function contentv3Xml(root: Instance): string {
  const out = ['<?xml version="1.0" encoding="utf-8"?>', ''];
  const seen = new Map<Instance, { line: number; key: number }>();
  let keys = 0;
  const leaf = (pad: string, tag: string, attributes = ''): number => out.push(`${pad}<${tag}${attributes}></${tag}>`);
  const value = (s: string): string => ` value="${escapeXml(s)}"`;
  const group = (pad: string, tag: string, size: number, body: () => void): void => {
    if (!size) return void leaf(pad, tag);
    out.push(`${pad}<${tag}>`);
    body();
    out.push(`${pad}</${tag}>`);
  };
  const write = (v: Value, pad: string): void => {
    const inner = `${pad} `;
    if (v === null) leaf(pad, 'none');
    else if (typeof v === 'string') leaf(pad, 'unicode', value(v));
    else if (typeof v === 'number') leaf(pad, 'int', value(String(v)));
    else if (typeof v === 'boolean') leaf(pad, 'bool', value(v ? '1' : '0'));
    else if (v instanceof Str) leaf(pad, 'string', value(v.value));
    else if (v instanceof Html) leaf(pad, 'unicode', ` content="true"${value(v.value)}`);
    else if (v instanceof Tuple) group(pad, 'tuple', v.items.length, () => v.items.forEach((x) => write(x, inner)));
    else if (Array.isArray(v)) group(pad, 'list', v.length, () => v.forEach((x) => write(x, inner)));
    else if (v instanceof Instance) {
      // An object is written where it is first met. It gets its number the second time, when something points at it.
      const first = seen.get(v);
      if (first) {
        if (!first.key) {
          first.key = ++keys;
          out[first.line] = (out[first.line] as string).replace(/>$/, ` reference="${first.key}">`);
        }
        return void leaf(pad, 'reference', ` key="${first.key}"`);
      }
      seen.set(v, { line: out.push(`${pad}<instance class="${v.cls}">`) - 1, key: 0 });
      write(v.dict, inner);
      out.push(`${pad}</instance>`);
    } else {
      const names = Object.keys(v).sort(byKey);
      group(pad, 'dictionary', names.length, () => {
        for (const k of names) {
          leaf(inner, /^\d+$/.test(k) ? 'unicode' : 'string', ` role="key"${value(k)}`);
          write(v[k] as Value, inner);
        }
      });
    }
  };
  write(root, '');
  out[2] = (out[2] as string).replace(
    /class=(\S+) (reference=\S+)>$/,
    'xmlns="http://www.exelearning.org/content/v0.3" $2 version="0.3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemalocation="http://www.exelearning.org/content/v0.3 content.xsd" class=$1>',
  );
  return out.join('\n');
}

// ---------- fields ----------

const fieldId = (r: Rng): number => int(r, 1, 2_500_000);

/** A file of the package, owned by an iDevice. The package and the checksum are set when it is assembled. */
const resource = (owner: Instance, name: string): Instance => {
  const file = instance('resource.Resource', 2, {
    _idevice: owner,
    _storageName: str(name),
    _userName: str(`/tmp/${name}`),
    'exe.engine.resource._Resource.persistenceVersion': 2,
    warningMsg: str(''),
  });
  (owner.dict.userResources as Value[]).push(file);
  return file;
};

const textField = (r: Rng, content: string, owner: Instance | null = null): Instance =>
  new Instance('exe.engine.field.TextField', {
    _id: fieldId(r),
    _idevice: owner,
    _instruc: str(''),
    _name: str(''),
    content,
    'exe.engine.field.Field.persistenceVersion': 4,
  });

const galleryImage = (r: Rng, owner: Instance, parent: Instance, id: string, file: string, o: Fields): Instance =>
  instance('galleryidevice.GalleryImage', 3, {
    _caption: textField(r, ''),
    _id: id,
    _imageResource: resource(owner, file),
    _parent: parent,
    _thumbnailResource: null,
    makeThumbnail: false,
    ...o,
  });

const galleryImages = (parent: Instance, items: Value[]): Instance =>
  new Instance('exe.engine.galleryidevice.GalleryImages', { '.listitems': items, idevice: parent });

/** A rich text field. Every file its HTML refers to, whatever its kind, is listed in it as an image. */
const textArea = (r: Rng, owner: Instance, html: string, o: Fields = {}, cls = 'TextAreaField', version = 3) => {
  const field = instance(`field.${cls}`, version);
  const files = [...new Set([...html.matchAll(/="resources\/([^"]+)"/g)].map((m) => m[1] as string))];
  const id = fieldId(r);
  Object.assign(field.dict, {
    _id: id,
    _idevice: owner,
    _instruc: '',
    _name: '',
    anchor_names: [],
    anchors_linked_from_fields: {},
    content_w_resourcePaths: new Html(html),
    'exe.engine.field.Field.persistenceVersion': 4,
    'exe.engine.field.FieldWithResources.persistenceVersion': 2,
    ...(cls === 'ClozeField' ? {} : { htmlTag: str('div') }),
    images: galleryImages(
      field,
      files.map((f, i) => galleryImage(r, owner, field, `${id}.${i}`, f, {})),
    ),
    intlinks_to_anchors: {},
    nextImageId: files.length,
    parentNode: null,
    ...o,
  });
  return field;
};

// ---------- iDevices ----------

export interface LegacyIdevice {
  object: Instance;
  /** The iDevice type eXeLearning 4 turns it into, and the HTML (texts and files) that has to survive. */
  type: string;
  html: string;
}

const idevice = (
  cls: string,
  version: number,
  title: string,
  type: string,
  html: string[],
  fields: (self: Instance) => Fields,
): LegacyIdevice => {
  const object = instance(cls, version, {
    _title: title,
    _author: '',
    _purpose: '',
    _tip: '',
    edit: false,
    emphasis: 1,
    icon: str(''),
    lastIdevice: false,
    originalicon: str(''),
    systemResources: [],
    undo: true,
    userResources: [],
    version: 0,
  });
  Object.assign(object.dict, fields(object));
  return { object, type, html: html.join('\n') };
};

export const freeText = (r: Rng, title: string, html: string): LegacyIdevice =>
  idevice('freetextidevice.FreeTextIdevice', 7, title, 'text', [html], (d) => ({
    childs: [],
    content: textArea(r, d, html),
    emphasis: 0,
    parent: null,
    type: null,
  }));

export const reflection = (r: Rng, title: string, question: string, button: string, answer: string): LegacyIdevice =>
  idevice('reflectionidevice.ReflectionIdevice', 9, title, 'text', [question, button, answer], (d) => ({
    _activityInstruc: '',
    _answerInstruc: '',
    activityTextArea: textArea(r, d, question, { buttonCaption: str('') }),
    answerTextArea: textArea(r, d, answer, { buttonCaption: button, feedback: answer }),
    icon: 'reflection',
    originalicon: 'reflection',
  }));

/** `activities`: the task, the caption of its feedback button, the feedback. */
export const caseStudy = (
  r: Rng,
  title: string,
  story: string,
  activities: [string, string, string][],
): LegacyIdevice =>
  idevice('casestudyidevice.CasestudyIdevice', 9, title, 'casestudy', [story, ...activities.flat()], (d) => ({
    _feedbackInstruc: '',
    _questionInstruc: '',
    _storyInstruc: '',
    _typeName: 'Case Study',
    icon: 'casestudy',
    originalicon: 'casestudy',
    questions: activities.map(([task, button, feedback]) =>
      instance('casestudyidevice.Question', 2, {
        questionTextArea: textArea(r, d, task, { htmlTag: str('section') }),
        feedbackTextArea: textArea(r, d, feedback, { buttonCaption: button, feedback }, 'Feedback2Field', 1),
      }),
    ),
    storyTextArea: textArea(r, d, story, { htmlTag: str('section') }),
  }));

const question = { icon: 'question', originalicon: 'question', systemResources: [str('common.js')] };

export interface LegacyStatement {
  text: string;
  correct: boolean;
  feedback: string;
  hint: string;
}

export const trueFalse = (r: Rng, title: string, instructions: string, statements: LegacyStatement[]): LegacyIdevice =>
  idevice(
    'truefalseidevice.TrueFalseIdevice',
    11,
    title,
    'trueorfalse',
    [instructions, ...statements.flatMap((s) => [s.text, s.feedback, s.hint])],
    (d) => ({
      ...question,
      instructionsForLearners: textArea(r, d, instructions),
      _feedbackInstruc: '',
      _hintInstruc: '',
      _keyInstruc: str(''),
      _questionInstruc: '',
      _typeName: 'True-False Question',
      // The only one of these objects without a persistence version.
      questions: statements.map(
        (s) =>
          new Instance('exe.engine.truefalseidevice.TrueFalseQuestion', {
            questionTextArea: textArea(r, d, s.text),
            feedbackTextArea: textArea(r, d, s.feedback),
            hintTextArea: textArea(r, d, s.hint),
            idevice: d,
            isCorrect: s.correct,
          }),
      ),
    }),
  );

const questionField = (
  r: Rng,
  d: Instance,
  kind: 'Quiz' | 'Select',
  text: string,
  options: [string, boolean, string?][],
  o: Fields,
): Instance => {
  const base = { _idevice: d, _instruc: str(''), 'exe.engine.field.Field.persistenceVersion': 4 };
  const self = instance(`field.${kind}QuestionField`, 1, {
    ...base,
    _id: fieldId(r),
    _name: 'Question',
    questionTextArea: textArea(r, d, text, { class_: str('block question') }),
    ...o,
  });
  self.dict.options = options.map(([answer, isCorrect, feedback]) =>
    instance(`field.${kind}OptionField`, 1, {
      ...base,
      _id: fieldId(r),
      _name: str(''),
      answerTextArea: textArea(r, d, answer),
      ...(feedback === undefined ? {} : { feedbackTextArea: textArea(r, d, feedback) }),
      isCorrect,
      question: self,
    }),
  );
  return self;
};

/** One right answer; every option has its own feedback. */
export const multiChoice = (
  r: Rng,
  title: string,
  text: string,
  hint: string,
  options: [string, boolean, string][],
): LegacyIdevice =>
  idevice(
    'multichoiceidevice.MultichoiceIdevice',
    9,
    title,
    'form',
    [text, hint, ...options.flatMap(([answer, , feedback]) => [answer, feedback])],
    (d) => ({
      ...question,
      _answerInstruc: '',
      _feedbackInstruc: '',
      _hintInstruc: '',
      _keyInstruc: '',
      _questionInstruc: '',
      _typeName: 'Multi-choice',
      hint: str(''),
      message: str(''),
      options: [],
      question: str(''),
      questions: [questionField(r, d, 'Quiz', text, options, { hintTextArea: textArea(r, d, hint) })],
    }),
  );

/** Several right answers; the feedback belongs to the question. */
export const multiSelect = (
  r: Rng,
  title: string,
  text: string,
  options: [string, boolean][],
  feedback: string,
): LegacyIdevice =>
  idevice(
    'multiselectidevice.MultiSelectIdevice',
    1,
    title,
    'form',
    [text, ...options.map(([answer]) => answer), feedback],
    (d) => ({
      ...question,
      _typeName: 'Multi-select',
      questions: [
        questionField(r, d, 'Select', text, options, {
          _correctAnswerInstruc: '',
          _optionInstruc: '',
          _questionInstruc: '',
          feedbackInstruc: '',
          feedbackTextArea: textArea(r, d, feedback),
        }),
      ],
    }),
  );

/** Fill in the gaps: the words to guess are the underlined ones. */
export const cloze = (r: Rng, title: string, instructions: string, html: string, feedback: string): LegacyIdevice =>
  idevice('clozeidevice.ClozeIdevice', 7, title, 'form', [instructions, html, feedback], (d) => ({
    ...question,
    instructionsForLearners: textArea(r, d, instructions, { class_: str('block instructions') }),
    _content: textArea(
      r,
      d,
      html,
      {
        _checkCapsInstruc: '',
        _encodedContent: html,
        _instantMarkingInstruc: '',
        _strictMarkingInstruc: '',
        checkCaps: false,
        instantMarking: false,
        parts: html.split('</u>').map((part) => {
          const [before = '', gap] = part.split('<u>');
          return new Tuple([before, gap ?? str('')]);
        }),
        rawContent: str(''),
        strictMarking: false,
      },
      'ClozeField',
    ),
    _typeName: 'Cloze Activity',
    feedback: textArea(r, d, feedback),
    isCloze: true,
  }));

/** `images`: the file, its thumbnail, the caption and the size in pixels. */
export const gallery = (
  r: Rng,
  title: string,
  images: { file: string; thumbnail: string; caption: string; size: [number, number] }[],
): LegacyIdevice =>
  idevice(
    'galleryidevice.GalleryIdevice',
    8,
    title,
    'image-gallery',
    images.map((i) => `<img src="resources/${i.file}" /><img src="resources/${i.thumbnail}" />${i.caption}`),
    (d) => ({
      _addImageInstr: '',
      _titleInstruc: '',
      _typeName: 'Image Gallery',
      currentImageIndex: 0,
      icon: str('gallery'),
      images: galleryImages(
        d,
        images.map((i, n) =>
          galleryImage(r, d, d, `${n}`, i.file, {
            _caption: textField(r, i.caption),
            _thumbnailResource: resource(d, i.thumbnail),
            makeThumbnail: true,
            size: new Tuple(i.size),
          }),
        ),
      ),
      nextImageId: images.length,
      originalicon: str('gallery'),
    }),
  );

export const fileAttachment = (
  r: Rng,
  title: string,
  intro: string,
  file: string,
  description: string,
): LegacyIdevice =>
  idevice(
    'fileattachidevice.FileAttachIdeviceInc',
    2,
    title,
    'file-attachment',
    [intro, `<a href="resources/${encodeURIComponent(file)}">${description}</a>`],
    (d) => {
      const base = { _idevice: d, _instruc: str(''), 'exe.engine.field.Field.persistenceVersion': 4 };
      const field = instance('extendedfieldengine.FileField', 5, {
        ...base,
        _id: fieldId(r),
        _name: str('File Field'),
        alwaysNameTo: null,
        fileInstruc: '',
        fileResource: resource(d, file),
      });
      field.dict.fileDescription = textField(r, description, field);
      const [yes, no] = [
        [str('yes'), str('Yes')],
        [str('no'), str('No')],
      ];
      return {
        _typeName: 'File Attachments',
        fileAttachmentFields: [field],
        fileAttachmentsDesc: [],
        icon: str('assignment'),
        introHTML: textArea(r, d, intro),
        message: str(''),
        showDesc: instance('extendedfieldengine.ChoiceField', 3, {
          ...base,
          _id: fieldId(r),
          _name: str('Show description and link'),
          content: 'yes',
          options: [yes, no],
        }),
        undo: false,
      };
    },
  );

export const externalUrl = (title: string, url: string, height: 200 | 300 | 500 | 800): LegacyIdevice =>
  idevice(
    'externalurlidevice.ExternalUrlIdevice',
    3,
    title,
    'external-website',
    [`<iframe src="${url}"></iframe>`],
    () => ({ _typeName: 'External Web Site', _urlInstruc: '', emphasis: 0, height: String(height), url }),
  );

/** iDevices eXe 2.9 loads from a folder: they keep everything in the HTML of one field. */
const JS = {
  text: { dir: 'text', name: 'Text', class: 'text', category: 'Text and Tasks' },
  guess: { dir: 'adivina-activity', name: 'Word Guessing', class: 'Adivina', category: 'Games' },
};

/** `type` is the one eXeLearning 4 gives it. */
export const jsIdevice = (r: Rng, title: string, type: keyof typeof JS, html: string): LegacyIdevice =>
  idevice('jsidevice.JsIdevice', 1, title, type, [html], (d) => ({
    _attributes: ['title', 'category', 'css-class', 'icon'].map((name, i) => new Tuple([str(name), [str(name), 0, i]])),
    _iDeviceDir: str(JS[type].dir),
    _typeName: JS[type].name,
    _valid: true,
    class_: JS[type].class,
    fields: [textArea(r, d, html, { _id: `${fieldId(r)}_2` })],
    icon: '',
    ideviceCategory: JS[type].category,
    nextFieldId: 3,
  }));

// ---------- the package ----------

export interface LegacyPage {
  title: string;
  idevices: LegacyIdevice[];
  children?: LegacyPage[];
}

/** Titles eXe gives to a text iDevice by itself; eXeLearning 4 drops them. */
const DEFAULT_TITLES = ['Texto libre'];

/**
 * A .elp with its resources at the root of the ZIP, and the project eXeLearning 4 makes of it: one block for
 * each iDevice, and the children of the first page moved up to its level. Its ids are placeholders, because
 * eXeLearning creates new ones every time it imports the file.
 */
export function legacyPackage(
  meta: { title: string; author: string; description: string; lang: string; name: string },
  root: LegacyPage,
  files: Record<string, string | Uint8Array>,
): { bytes: Uint8Array; project: Project } {
  const pkg = instance('package.Package', 16);
  const nodes: Fields = {};
  const resources: Record<string, Value[]> = {};
  const pages: Page[] = [];
  let idevices = 0;

  const add = (page: LegacyPage, parent: Instance | null, trail: string[]): Instance => {
    const id = String(pages.length);
    const node = instance('node.Node', 2);
    nodes[id] = node;
    const path = [...trail, page.title];
    pages.push({
      id,
      parent: path.length > 2 ? ((parent as Instance).dict._id as string) : '',
      title: page.title,
      props: {},
      blocks: page.idevices.map(({ object, type, html }) => {
        const title = object.dict._title as string;
        const n = String(idevices++);
        object.dict.id = n;
        object.dict.parentNode = node;
        for (const file of object.dict.userResources as Instance[]) {
          const name = (file.dict._storageName as Str).value;
          const checksum = createHash('md5')
            .update(files[name] ?? '')
            .digest('hex');
          Object.assign(file.dict, { _package: pkg, checksum: str(checksum) });
          (resources[checksum] ??= []).push(file);
        }
        return {
          id: n,
          name: DEFAULT_TITLES.includes(title) ? '' : title,
          props: {},
          idevices: [
            {
              id: n,
              type,
              html: html.replaceAll('="resources/', '="{{context_path}}/content/resources/'),
              json: '',
              props: {},
            },
          ],
        };
      }),
    });
    Object.assign(node.dict, {
      _id: id,
      _package: pkg,
      _title: page.title,
      anchor_fields: [],
      exportType: str('scorm'),
      idevices: page.idevices.map((d) => d.object),
      last_full_node_path: str(nodeLink(...path)),
      parent,
      top_anchors_linked_from_fields: [],
    });
    node.dict.children = (page.children ?? []).map((child) => add(child, node, path));
    return node;
  };

  const first = add(root, null, []);
  const empty = (names: string, value: Value): Fields => Object.fromEntries(names.split(' ').map((k) => [k, value]));
  Object.assign(pkg.dict, {
    ...empty('_backgroundImg _contextMode _contextPlace _extraHeadContent _intendedEndUserRoleType', ''),
    ...empty('_learningResourceType _objectives _preknowledge', ''),
    ...empty('_exportElp _intendedEndUserRoleGroup _intendedEndUserRoleTutor _isChanged _isTemplate', false),
    ...empty(
      '_addAccessibilityToolbar _addSearchBox backgroundImgTile isLoading mxmlforcemediaonly scowsinglepage scowwebsite',
      false,
    ),
    ...empty('footer mxmlheight mxmlprofilelist mxmlwidth sugaractivityname sugarservicename', str('')),
    _addPagination: true,
    _author: meta.author,
    _description: meta.description,
    _docType: 'HTML5',
    _lang: meta.lang,
    _levelNames: ['Tema', 'Sección', 'Unidad'],
    _name: meta.name,
    _nextIdeviceId: idevices,
    _nextNodeId: pages.length,
    _nodeIdDict: nodes,
    _templateFile: str('Base'),
    _title: meta.title,
    currentNode: first,
    dublinCore: new Instance('exe.engine.package.DublinCore', {
      ...empty('contributors coverage date format identifier publisher relation rights source subject type', ''),
      creator: meta.author,
      description: meta.description,
      language: meta.lang,
      title: meta.title,
    }),
    exportMetadataType: str('DC'),
    exportSource: true,
    idevices: [],
    license: 'creative commons: attribution - share alike 4.0',
    release: str('2.9'),
    resources,
    root: first,
    scolinks: false,
    style: 'INTEF',
    tempFile: false,
  });

  return {
    bytes: zip({ ...files, 'contentv3.xml': contentv3Xml(pkg) }),
    project: {
      format: 'v4',
      odeId: '',
      theme: 'base',
      meta: {
        pp_title: meta.title,
        pp_author: meta.author,
        pp_description: meta.description,
        pp_lang: meta.lang,
        pp_addPagination: 'true',
        exportSource: 'true',
      },
      pages,
    },
  };
}

/** A link to a page: 2.x points at its titles from the root down, not at its id. */
export const nodeLink = (...titles: string[]): string => `exe-node:${titles.map(encodeURIComponent).join(':')}`;

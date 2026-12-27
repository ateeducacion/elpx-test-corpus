// src/index.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// src/cases.ts
import { readFileSync } from "node:fs";
import { unzipSync as unzipSync2 } from "fflate";

// src/elpx.ts
import { strToU8, zipSync } from "fflate";
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const int = (r, min, max) => min + Math.floor(r() * (max - min + 1));
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];
const chars = (r, n, alphabet) => Array.from({ length: n }, () => pick(r, alphabet)).join("");
const newId = (r, prefix) => `${prefix}-${chars(r, 8, "0123456789abcdefghijklmnopqrstuvwxyz")}-${chars(r, 9, "0123456789abcdefghijklmnopqrstuvwxyz")}`;
const newOdeId = (r) => `20260101000000${chars(r, 6, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}`;
const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${s.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
function contentXml(p) {
  const v3 = p.format === "v3";
  const nl = v3 ? "" : `
`;
  const text = (s) => v3 ? escapeXml(s) : cdata(s);
  const tag = (name, value) => value === "" && name.endsWith("Id") && name !== "odeParentPageId" ? "" : `<${name}>${escapeXml(value)}</${name}>`;
  const kv = (outer, inner, o) => `<${outer}>${Object.entries(o).map(([k, v]) => `<${inner}><key>${escapeXml(k)}</key><value>${escapeXml(v)}</value></${inner}>`).join(nl)}</${outer}>`;
  const pages = (p.pages ?? []).map((page, i) => [
    "<odeNavStructure>",
    tag("odePageId", page.id),
    tag("odeParentPageId", page.parent),
    tag("pageName", page.title),
    tag("odeNavStructureOrder", String(i)),
    kv("odeNavStructureProperties", "odeNavStructureProperty", page.props),
    `<odePagStructures>${page.blocks.map((b, j) => [
      "<odePagStructure>",
      tag("odePageId", page.id),
      tag("odeBlockId", b.id),
      tag("blockName", b.name),
      "<iconName></iconName>",
      tag("odePagStructureOrder", String(j)),
      kv("odePagStructureProperties", "odePagStructureProperty", b.props),
      `<odeComponents>${b.idevices.map((d, k) => [
        "<odeComponent>",
        tag("odePageId", page.id),
        tag("odeBlockId", b.id),
        tag("odeIdeviceId", d.id),
        tag("odeIdeviceTypeName", d.type),
        `<htmlView>${text(d.html)}</htmlView>`,
        d.json === "" ? "<jsonProperties></jsonProperties>" : `<jsonProperties>${text(d.json)}</jsonProperties>`,
        tag("odeComponentsOrder", String(k)),
        kv("odeComponentsProperties", "odeComponentsProperty", d.props),
        "</odeComponent>"
      ].join(nl)).join(nl)}</odeComponents>`,
      "</odePagStructure>"
    ].join(nl)).join(nl)}</odePagStructures>`,
    "</odeNavStructure>"
  ].join(nl));
  return [
    v3 ? '<?xml version="1.0" encoding="UTF-8"?>' : `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE ode SYSTEM "content.dtd">`,
    v3 ? "<ode>" : '<ode xmlns="http://www.intef.es/xsd/ode" version="2.0">',
    v3 ? "" : kv("userPreferences", "userPreference", { theme: p.theme }),
    kv("odeResources", "odeResource", v3 ? { odeId: p.odeId, odeVersionName: "1", isDownload: "false", eXeVersion: "v3.0.2" } : { odeId: p.odeId, odeVersionId: p.odeId, exe_version: "4.0.6" }),
    kv("odeProperties", "odeProperty", p.meta),
    p.pages === null ? "" : `<odeNavStructures>${nl}${pages.join(nl)}${nl}</odeNavStructures>`,
    "</ode>",
    ""
  ].filter((s, i, a) => s !== "" || i === a.length - 1).join(nl);
}
const DEFLATED = /\.(css|csv|dtd|htm|html|js|json|map|mjs|ncx|opf|svg|txt|xhtml|xlf|xml|xsl)$/i;
const MTIME = new Date(2026, 0, 1);
function zip(files, options = {}) {
  const entries = {};
  for (const [name, body] of Object.entries(files)) {
    entries[name] = [
      typeof body === "string" ? strToU8(body) : body,
      { level: DEFLATED.test(name) ? 6 : 0, ...options[name] }
    ];
  }
  return zipSync(entries, { mtime: MTIME });
}

// src/legacy.ts
import { createHash } from "node:crypto";
class Str {
  value;
  constructor(value) {
    this.value = value;
  }
}

class Html {
  value;
  constructor(value) {
    this.value = value;
  }
}

class Tuple {
  items;
  constructor(items) {
    this.items = items;
  }
}

class Instance {
  cls;
  dict;
  constructor(cls, dict) {
    this.cls = cls;
    this.dict = dict;
  }
}
const str = (s) => new Str(s);
const instance = (cls, version, fields = {}) => new Instance(`exe.engine.${cls}`, { ...fields, [`exe.engine.${cls}.persistenceVersion`]: version });
const FIRST = ["_title", "idevices", "instructionsForLearners", "questionTextArea"];
const rank = (key) => FIRST.includes(key) ? 0 : key === "children" ? 2 : 1;
const byKey = (a, b) => rank(a) - rank(b) || (a < b ? -1 : 1);
function contentv3Xml(root) {
  const out = ['<?xml version="1.0" encoding="utf-8"?>', ""];
  const seen = new Map;
  let keys = 0;
  const leaf = (pad, tag, attributes = "") => out.push(`${pad}<${tag}${attributes}></${tag}>`);
  const value = (s) => ` value="${escapeXml(s)}"`;
  const group = (pad, tag, size, body) => {
    if (!size)
      return void leaf(pad, tag);
    out.push(`${pad}<${tag}>`);
    body();
    out.push(`${pad}</${tag}>`);
  };
  const write = (v, pad) => {
    const inner = `${pad} `;
    if (v === null)
      leaf(pad, "none");
    else if (typeof v === "string")
      leaf(pad, "unicode", value(v));
    else if (typeof v === "number")
      leaf(pad, "int", value(String(v)));
    else if (typeof v === "boolean")
      leaf(pad, "bool", value(v ? "1" : "0"));
    else if (v instanceof Str)
      leaf(pad, "string", value(v.value));
    else if (v instanceof Html)
      leaf(pad, "unicode", ` content="true"${value(v.value)}`);
    else if (v instanceof Tuple)
      group(pad, "tuple", v.items.length, () => v.items.forEach((x) => write(x, inner)));
    else if (Array.isArray(v))
      group(pad, "list", v.length, () => v.forEach((x) => write(x, inner)));
    else if (v instanceof Instance) {
      const first = seen.get(v);
      if (first) {
        if (!first.key) {
          first.key = ++keys;
          out[first.line] = out[first.line].replace(/>$/, ` reference="${first.key}">`);
        }
        return void leaf(pad, "reference", ` key="${first.key}"`);
      }
      seen.set(v, { line: out.push(`${pad}<instance class="${v.cls}">`) - 1, key: 0 });
      write(v.dict, inner);
      out.push(`${pad}</instance>`);
    } else {
      const names = Object.keys(v).sort(byKey);
      group(pad, "dictionary", names.length, () => {
        for (const k of names) {
          leaf(inner, /^\d+$/.test(k) ? "unicode" : "string", ` role="key"${value(k)}`);
          write(v[k], inner);
        }
      });
    }
  };
  write(root, "");
  out[2] = out[2].replace(/class=(\S+) (reference=\S+)>$/, 'xmlns="http://www.exelearning.org/content/v0.3" $2 version="0.3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemalocation="http://www.exelearning.org/content/v0.3 content.xsd" class=$1>');
  return out.join(`
`);
}
const fieldId = (r) => int(r, 1, 2500000);
const resource = (owner, name) => {
  const file = instance("resource.Resource", 2, {
    _idevice: owner,
    _storageName: str(name),
    _userName: str(`/tmp/${name}`),
    "exe.engine.resource._Resource.persistenceVersion": 2,
    warningMsg: str("")
  });
  owner.dict.userResources.push(file);
  return file;
};
const textField = (r, content, owner = null) => new Instance("exe.engine.field.TextField", {
  _id: fieldId(r),
  _idevice: owner,
  _instruc: str(""),
  _name: str(""),
  content,
  "exe.engine.field.Field.persistenceVersion": 4
});
const galleryImage = (r, owner, parent, id, file, o) => instance("galleryidevice.GalleryImage", 3, {
  _caption: textField(r, ""),
  _id: id,
  _imageResource: resource(owner, file),
  _parent: parent,
  _thumbnailResource: null,
  makeThumbnail: false,
  ...o
});
const galleryImages = (parent, items) => new Instance("exe.engine.galleryidevice.GalleryImages", { ".listitems": items, idevice: parent });
const textArea = (r, owner, html, o = {}, cls = "TextAreaField", version = 3) => {
  const field = instance(`field.${cls}`, version);
  const files = [...new Set([...html.matchAll(/="resources\/([^"]+)"/g)].map((m) => m[1]))];
  const id = fieldId(r);
  Object.assign(field.dict, {
    _id: id,
    _idevice: owner,
    _instruc: "",
    _name: "",
    anchor_names: [],
    anchors_linked_from_fields: {},
    content_w_resourcePaths: new Html(html),
    "exe.engine.field.Field.persistenceVersion": 4,
    "exe.engine.field.FieldWithResources.persistenceVersion": 2,
    ...cls === "ClozeField" ? {} : { htmlTag: str("div") },
    images: galleryImages(field, files.map((f, i) => galleryImage(r, owner, field, `${id}.${i}`, f, {}))),
    intlinks_to_anchors: {},
    nextImageId: files.length,
    parentNode: null,
    ...o
  });
  return field;
};
const idevice = (cls, version, title, type, html, fields) => {
  const object = instance(cls, version, {
    _title: title,
    _author: "",
    _purpose: "",
    _tip: "",
    edit: false,
    emphasis: 1,
    icon: str(""),
    lastIdevice: false,
    originalicon: str(""),
    systemResources: [],
    undo: true,
    userResources: [],
    version: 0
  });
  Object.assign(object.dict, fields(object));
  return { object, type, html: html.join(`
`) };
};
const freeText = (r, title, html) => idevice("freetextidevice.FreeTextIdevice", 7, title, "text", [html], (d) => ({
  childs: [],
  content: textArea(r, d, html),
  emphasis: 0,
  parent: null,
  type: null
}));
const reflection = (r, title, question, button, answer) => idevice("reflectionidevice.ReflectionIdevice", 9, title, "text", [question, button, answer], (d) => ({
  _activityInstruc: "",
  _answerInstruc: "",
  activityTextArea: textArea(r, d, question, { buttonCaption: str("") }),
  answerTextArea: textArea(r, d, answer, { buttonCaption: button, feedback: answer }),
  icon: "reflection",
  originalicon: "reflection"
}));
const caseStudy = (r, title, story, activities) => idevice("casestudyidevice.CasestudyIdevice", 9, title, "casestudy", [story, ...activities.flat()], (d) => ({
  _feedbackInstruc: "",
  _questionInstruc: "",
  _storyInstruc: "",
  _typeName: "Case Study",
  icon: "casestudy",
  originalicon: "casestudy",
  questions: activities.map(([task, button, feedback]) => instance("casestudyidevice.Question", 2, {
    questionTextArea: textArea(r, d, task, { htmlTag: str("section") }),
    feedbackTextArea: textArea(r, d, feedback, { buttonCaption: button, feedback }, "Feedback2Field", 1)
  })),
  storyTextArea: textArea(r, d, story, { htmlTag: str("section") })
}));
const question = { icon: "question", originalicon: "question", systemResources: [str("common.js")] };
const trueFalse = (r, title, instructions, statements) => idevice("truefalseidevice.TrueFalseIdevice", 11, title, "trueorfalse", [instructions, ...statements.flatMap((s) => [s.text, s.feedback, s.hint])], (d) => ({
  ...question,
  instructionsForLearners: textArea(r, d, instructions),
  _feedbackInstruc: "",
  _hintInstruc: "",
  _keyInstruc: str(""),
  _questionInstruc: "",
  _typeName: "True-False Question",
  questions: statements.map((s) => new Instance("exe.engine.truefalseidevice.TrueFalseQuestion", {
    questionTextArea: textArea(r, d, s.text),
    feedbackTextArea: textArea(r, d, s.feedback),
    hintTextArea: textArea(r, d, s.hint),
    idevice: d,
    isCorrect: s.correct
  }))
}));
const questionField = (r, d, kind, text, options, o) => {
  const base = { _idevice: d, _instruc: str(""), "exe.engine.field.Field.persistenceVersion": 4 };
  const self = instance(`field.${kind}QuestionField`, 1, {
    ...base,
    _id: fieldId(r),
    _name: "Question",
    questionTextArea: textArea(r, d, text, { class_: str("block question") }),
    ...o
  });
  self.dict.options = options.map(([answer, isCorrect, feedback]) => instance(`field.${kind}OptionField`, 1, {
    ...base,
    _id: fieldId(r),
    _name: str(""),
    answerTextArea: textArea(r, d, answer),
    ...feedback === undefined ? {} : { feedbackTextArea: textArea(r, d, feedback) },
    isCorrect,
    question: self
  }));
  return self;
};
const multiChoice = (r, title, text, hint, options) => idevice("multichoiceidevice.MultichoiceIdevice", 9, title, "form", [text, hint, ...options.flatMap(([answer, , feedback]) => [answer, feedback])], (d) => ({
  ...question,
  _answerInstruc: "",
  _feedbackInstruc: "",
  _hintInstruc: "",
  _keyInstruc: "",
  _questionInstruc: "",
  _typeName: "Multi-choice",
  hint: str(""),
  message: str(""),
  options: [],
  question: str(""),
  questions: [questionField(r, d, "Quiz", text, options, { hintTextArea: textArea(r, d, hint) })]
}));
const multiSelect = (r, title, text, options, feedback) => idevice("multiselectidevice.MultiSelectIdevice", 1, title, "form", [text, ...options.map(([answer]) => answer), feedback], (d) => ({
  ...question,
  _typeName: "Multi-select",
  questions: [
    questionField(r, d, "Select", text, options, {
      _correctAnswerInstruc: "",
      _optionInstruc: "",
      _questionInstruc: "",
      feedbackInstruc: "",
      feedbackTextArea: textArea(r, d, feedback)
    })
  ]
}));
const cloze = (r, title, instructions, html, feedback) => idevice("clozeidevice.ClozeIdevice", 7, title, "form", [instructions, html, feedback], (d) => ({
  ...question,
  instructionsForLearners: textArea(r, d, instructions, { class_: str("block instructions") }),
  _content: textArea(r, d, html, {
    _checkCapsInstruc: "",
    _encodedContent: html,
    _instantMarkingInstruc: "",
    _strictMarkingInstruc: "",
    checkCaps: false,
    instantMarking: false,
    parts: html.split("</u>").map((part) => {
      const [before = "", gap] = part.split("<u>");
      return new Tuple([before, gap ?? str("")]);
    }),
    rawContent: str(""),
    strictMarking: false
  }, "ClozeField"),
  _typeName: "Cloze Activity",
  feedback: textArea(r, d, feedback),
  isCloze: true
}));
const gallery = (r, title, images) => idevice("galleryidevice.GalleryIdevice", 8, title, "image-gallery", images.map((i) => `<img src="resources/${i.file}" /><img src="resources/${i.thumbnail}" />${i.caption}`), (d) => ({
  _addImageInstr: "",
  _titleInstruc: "",
  _typeName: "Image Gallery",
  currentImageIndex: 0,
  icon: str("gallery"),
  images: galleryImages(d, images.map((i, n) => galleryImage(r, d, d, `${n}`, i.file, {
    _caption: textField(r, i.caption),
    _thumbnailResource: resource(d, i.thumbnail),
    makeThumbnail: true,
    size: new Tuple(i.size)
  }))),
  nextImageId: images.length,
  originalicon: str("gallery")
}));
const fileAttachment = (r, title, intro, file, description) => idevice("fileattachidevice.FileAttachIdeviceInc", 2, title, "file-attachment", [intro, `<a href="resources/${encodeURIComponent(file)}">${description}</a>`], (d) => {
  const base = { _idevice: d, _instruc: str(""), "exe.engine.field.Field.persistenceVersion": 4 };
  const field = instance("extendedfieldengine.FileField", 5, {
    ...base,
    _id: fieldId(r),
    _name: str("File Field"),
    alwaysNameTo: null,
    fileInstruc: "",
    fileResource: resource(d, file)
  });
  field.dict.fileDescription = textField(r, description, field);
  const [yes, no] = [
    [str("yes"), str("Yes")],
    [str("no"), str("No")]
  ];
  return {
    _typeName: "File Attachments",
    fileAttachmentFields: [field],
    fileAttachmentsDesc: [],
    icon: str("assignment"),
    introHTML: textArea(r, d, intro),
    message: str(""),
    showDesc: instance("extendedfieldengine.ChoiceField", 3, {
      ...base,
      _id: fieldId(r),
      _name: str("Show description and link"),
      content: "yes",
      options: [yes, no]
    }),
    undo: false
  };
});
const externalUrl = (title, url, height) => idevice("externalurlidevice.ExternalUrlIdevice", 3, title, "external-website", [`<iframe src="${url}"></iframe>`], () => ({ _typeName: "External Web Site", _urlInstruc: "", emphasis: 0, height: String(height), url }));
const JS = {
  text: { dir: "text", name: "Text", class: "text", category: "Text and Tasks" },
  guess: { dir: "adivina-activity", name: "Word Guessing", class: "Adivina", category: "Games" }
};
const jsIdevice = (r, title, type, html) => idevice("jsidevice.JsIdevice", 1, title, type, [html], (d) => ({
  _attributes: ["title", "category", "css-class", "icon"].map((name, i) => new Tuple([str(name), [str(name), 0, i]])),
  _iDeviceDir: str(JS[type].dir),
  _typeName: JS[type].name,
  _valid: true,
  class_: JS[type].class,
  fields: [textArea(r, d, html, { _id: `${fieldId(r)}_2` })],
  icon: "",
  ideviceCategory: JS[type].category,
  nextFieldId: 3
}));
const DEFAULT_TITLES = ["Texto libre"];
function legacyPackage(meta, root, files) {
  const pkg = instance("package.Package", 16);
  const nodes = {};
  const resources = {};
  const pages = [];
  let idevices = 0;
  const add = (page, parent, trail) => {
    const id = String(pages.length);
    const node = instance("node.Node", 2);
    nodes[id] = node;
    const path = [...trail, page.title];
    pages.push({
      id,
      parent: path.length > 2 ? parent.dict._id : "",
      title: page.title,
      props: {},
      blocks: page.idevices.map(({ object, type, html }) => {
        const title = object.dict._title;
        const n = String(idevices++);
        object.dict.id = n;
        object.dict.parentNode = node;
        for (const file of object.dict.userResources) {
          const name = file.dict._storageName.value;
          const checksum = createHash("md5").update(files[name] ?? "").digest("hex");
          Object.assign(file.dict, { _package: pkg, checksum: str(checksum) });
          (resources[checksum] ??= []).push(file);
        }
        return {
          id: n,
          name: DEFAULT_TITLES.includes(title) ? "" : title,
          props: {},
          idevices: [
            {
              id: n,
              type,
              html: html.replaceAll('="resources/', '="{{context_path}}/content/resources/'),
              json: "",
              props: {}
            }
          ]
        };
      })
    });
    Object.assign(node.dict, {
      _id: id,
      _package: pkg,
      _title: page.title,
      anchor_fields: [],
      exportType: str("scorm"),
      idevices: page.idevices.map((d) => d.object),
      last_full_node_path: str(nodeLink(...path)),
      parent,
      top_anchors_linked_from_fields: []
    });
    node.dict.children = (page.children ?? []).map((child) => add(child, node, path));
    return node;
  };
  const first = add(root, null, []);
  const empty = (names, value) => Object.fromEntries(names.split(" ").map((k) => [k, value]));
  Object.assign(pkg.dict, {
    ...empty("_backgroundImg _contextMode _contextPlace _extraHeadContent _intendedEndUserRoleType", ""),
    ...empty("_learningResourceType _objectives _preknowledge", ""),
    ...empty("_exportElp _intendedEndUserRoleGroup _intendedEndUserRoleTutor _isChanged _isTemplate", false),
    ...empty("_addAccessibilityToolbar _addSearchBox backgroundImgTile isLoading mxmlforcemediaonly scowsinglepage scowwebsite", false),
    ...empty("footer mxmlheight mxmlprofilelist mxmlwidth sugaractivityname sugarservicename", str("")),
    _addPagination: true,
    _author: meta.author,
    _description: meta.description,
    _docType: "HTML5",
    _lang: meta.lang,
    _levelNames: ["Tema", "Sección", "Unidad"],
    _name: meta.name,
    _nextIdeviceId: idevices,
    _nextNodeId: pages.length,
    _nodeIdDict: nodes,
    _templateFile: str("Base"),
    _title: meta.title,
    currentNode: first,
    dublinCore: new Instance("exe.engine.package.DublinCore", {
      ...empty("contributors coverage date format identifier publisher relation rights source subject type", ""),
      creator: meta.author,
      description: meta.description,
      language: meta.lang,
      title: meta.title
    }),
    exportMetadataType: str("DC"),
    exportSource: true,
    idevices: [],
    license: "creative commons: attribution - share alike 4.0",
    release: str("2.9"),
    resources,
    root: first,
    scolinks: false,
    style: "INTEF",
    tempFile: false
  });
  return {
    bytes: zip({ ...files, "contentv3.xml": contentv3Xml(pkg) }),
    project: {
      format: "v4",
      odeId: "",
      theme: "base",
      meta: {
        pp_title: meta.title,
        pp_author: meta.author,
        pp_description: meta.description,
        pp_lang: meta.lang,
        pp_addPagination: "true",
        exportSource: "true"
      },
      pages
    }
  };
}
const nodeLink = (...titles) => `exe-node:${titles.map(encodeURIComponent).join(":")}`;

// src/media.ts
import { strToU8 as strToU82, zlibSync } from "fflate";
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0;k < 8; k++)
    c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 4294967295;
  for (const x of b)
    c = CRC[(c ^ x) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
};
const be32 = (n) => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const le = (n, bytes) => Array.from({ length: bytes }, (_, i) => n >>> 8 * i & 255);
function png(rgb, w = 16, h = 16, level = 9) {
  const chunk = (type, data) => {
    const td = new Uint8Array([...strToU82(type), ...data]);
    return [...be32(data.length), ...td, ...be32(crc32(td))];
  };
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0;y < h; y++)
    for (let x = 0;x < w; x++)
      raw.set(rgb, y * (1 + w * 3) + 1 + x * 3);
  return new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk("IHDR", new Uint8Array([...be32(w), ...be32(h), 8, 2, 0, 0, 0])),
    ...chunk("IDAT", zlibSync(raw, { level })),
    ...chunk("IEND", new Uint8Array)
  ]);
}
function wav(seconds, hz) {
  const n = Math.round(8000 * seconds);
  const pcm = [];
  for (let i = 0;i < n; i++)
    pcm.push(...le(Math.round(Math.sin(2 * Math.PI * hz * i / 8000) * 8000) & 65535, 2));
  return new Uint8Array([
    ...strToU82("RIFF"),
    ...le(36 + pcm.length, 4),
    ...strToU82("WAVEfmt "),
    ...le(16, 4),
    ...le(1, 2),
    ...le(1, 2),
    ...le(8000, 4),
    ...le(16000, 4),
    ...le(2, 2),
    ...le(16, 2),
    ...strToU82("data"),
    ...le(pcm.length, 4),
    ...pcm
  ]);
}
function pdf(text) {
  const stream = `BT /F1 12 Tf 20 50 Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`;
  const bytes = (s) => strToU82(s).length;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${bytes(stream)}>>
stream
${stream}
endstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"
  ];
  let out = `%PDF-1.4
`;
  const offsets = objects.map((o, i) => {
    const at = bytes(out);
    out += `${i + 1} 0 obj
${o}
endobj
`;
    return at;
  });
  const xref = bytes(out);
  out += `xref
0 ${objects.length + 1}
0000000000 65535 f 
${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n 
`).join("")}`;
  out += `trailer
<</Size ${objects.length + 1}/Root 1 0 R>>
startxref
${xref}
%%EOF
`;
  return strToU82(out);
}
const svg = (label) => `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#e8f0fe"/><text x="10" y="25" font-family="sans-serif" font-size="14">${label}</text></svg>
`;

// src/summary.ts
import { createHash as createHash2 } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";

// src/resource-references.ts
const PREFIX = "{{context_path}}/";
const TOKEN = /\{\{context_path\}\}\/([^"\s<>\\]+)/g;
const URL_ATTRIBUTE = /^(?:src|href|poster|data|background|xlink:href|data-(?:src|href|url|poster))$/i;
const URL_PROPERTY = /^(?:url|src|href|poster|path|image|audio|video|file|resource|sound)$|(?:url|path|src)$/i;
function tokens(text, offset, srcset = false) {
  return [...text.matchAll(TOKEN)].flatMap((m) => {
    const path = srcset ? m[1].replace(/,+$/, "") : m[1];
    const start = offset + m.index;
    return path ? [{ start, end: start + PREFIX.length + path.length, path }] : [];
  });
}
function css(text, offset) {
  const refs = [];
  let last = 0;
  for (const m of text.matchAll(/(url\(\s*('|"|&quot;|&#39;|))(.*?)\2\s*\)/gi)) {
    const start = m.index + m[1].length;
    refs.push(...tokens(text.slice(last, m.index), offset + last), ...url(m[3], offset + start));
    last = m.index + m[0].length;
  }
  return [...refs, ...tokens(text.slice(last), offset + last)];
}
function url(text, offset) {
  const value = text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");
  if (value.startsWith(PREFIX) && !/["<>\\\r\n\t]/.test(value) && !value.slice(PREFIX.length).includes(PREFIX)) {
    const path = value.slice(PREFIX.length);
    const start = offset + text.indexOf(value);
    return path ? [{ start, end: start + value.length, path }] : [];
  }
  return tokens(text, offset);
}
function markup(text, embeddedJson = false) {
  const textRefs = (value, offset) => {
    if (embeddedJson && /^\s*[[{]/.test(value)) {
      try {
        JSON.parse(value);
        return json(value).map((r) => ({ ...r, start: r.start + offset, end: r.end + offset }));
      } catch {}
    }
    return tokens(value, offset);
  };
  const refs = [];
  let last = 0;
  for (const tag of text.matchAll(/<\/?[a-z][\w:-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    refs.push(...textRefs(text.slice(last, tag.index), last));
    let end = 0;
    for (const attr of tag[0].matchAll(/\s([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/g)) {
      const [name, value] = [attr[1], attr[2] ?? attr[3] ?? attr[4]];
      const start = attr.index + attr[0].length - value.length - (attr[4] === undefined ? 1 : 0);
      refs.push(...tokens(tag[0].slice(end, start), tag.index + end));
      refs.push(...URL_ATTRIBUTE.test(name) ? url(value, tag.index + start) : /^style$/i.test(name) ? css(value, tag.index + start) : tokens(value, tag.index + start, /^(?:srcset|imagesrcset)$/i.test(name)));
      end = start + value.length;
    }
    refs.push(...tokens(tag[0].slice(end), tag.index + end));
    last = tag.index + tag[0].length;
  }
  refs.push(...textRefs(text.slice(last), last));
  return refs;
}
function json(text) {
  const refs = [];
  let last = 0;
  let key = "";
  for (const match of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"/g)) {
    const between = text.slice(last, match.index);
    refs.push(...tokens(between, last));
    const property = /^\s*:\s*$/.test(between) ? key : "";
    last = match.index + match[0].length;
    try {
      const value = JSON.parse(match[0]);
      key = /^\s*:/.test(text.slice(last)) ? value : "";
      const found = key ? tokens(value, 0) : URL_PROPERTY.test(property) && value.trimStart().startsWith(PREFIX) ? url(value, 0) : /^(?:srcset|imagesrcset)$/i.test(property) ? tokens(value, 0, true) : markup(value);
      if (!found.length)
        continue;
      const offsets = [match.index + 1];
      for (const ch of match[0].slice(1, -1).matchAll(/\\(?:u[\da-f]{4}|.)|[^\\]/gi))
        offsets.push(match.index + 1 + ch.index + ch[0].length);
      for (const r of found)
        refs.push({ path: r.path, start: offsets[r.start], end: offsets[r.end] });
    } catch {
      key = "";
      refs.push(...tokens(match[0], match.index));
    }
  }
  refs.push(...tokens(text.slice(last), last));
  return refs;
}
function scanResourceReferences(text, isJson = false) {
  return isJson ? json(text) : markup(text, true);
}
function replaceResourceReferences(text, isJson = false) {
  let last = 0;
  let result = "";
  for (const ref of scanResourceReferences(text, isJson)) {
    result += text.slice(last, ref.start) + "{{resource}}";
    last = ref.end;
  }
  return result + text.slice(last);
}

// src/summary.ts
function openPackage(bytes) {
  let files = unzipSync(bytes);
  const unsafe = Object.keys(files).find((n) => /^([/\\]|[a-z]:)|(^|[/\\])\.\.([/\\]|$)/i.test(n));
  if (unsafe)
    throw new Error(`Unsafe entry path: ${unsafe}`);
  const names = Object.keys(files).filter((n) => !n.endsWith("/"));
  const top = names[0]?.split("/")[0];
  if (top && names.every((n) => n.startsWith(`${top}/`))) {
    files = Object.fromEntries(names.map((n) => [n.slice(top.length + 1), files[n]]));
  }
  if (!files["content.xml"] && !files["contentv3.xml"]) {
    const nested = Object.keys(files).filter((n) => !n.includes("/") && /\.elpx?$/i.test(n));
    if (nested.length > 1)
      throw new Error("More than one nested package");
    if (nested.length === 1)
      return openPackage(files[nested[0]]);
  }
  return files;
}
function detectVariant(files) {
  if (files["contentv3.xml"])
    return "legacy";
  const xml = files["content.xml"];
  if (!xml)
    return null;
  const root = /<([a-z][\w:.-]*)[^>]*>/i.exec(strFromU8(xml).replace(/<!--[\s\S]*?-->/g, ""));
  if (root?.[1] !== "ode")
    return null;
  return /\sxmlns=/.test(root[0]) ? "v4" : "v3";
}
const children = (el, name) => Array.from(el.childNodes).filter((n) => n.nodeType === 1 && n.localName === name);
const child = (el, name) => children(el, name)[0];
const text = (el) => el?.textContent ?? "";
const order = (el, name) => Number(text(child(el, name))) || 0;
const props = (el, item) => Object.fromEntries(el ? children(el, item).map((p) => [text(child(p, "key")), text(child(p, "value"))]) : []);
const byOrder = (name) => (a, b) => order(a, name) - order(b, name);
function parseContentXml(xml) {
  const doc = new DOMParser({
    onError: (level, message) => {
      if (level !== "warning")
        throw new Error(`XML parsing error: ${message}`);
    }
  }).parseFromString(xml, "text/xml");
  return doc.documentElement;
}
function summarize(bytes) {
  const files = openPackage(bytes);
  const variant = detectVariant(files);
  if (variant === null)
    throw new Error("content.xml is missing or is not an eXeLearning project");
  if (variant === "legacy")
    throw new Error("Legacy eXe 2.x packages (contentv3.xml) have no ODE summary");
  const root = parseContentXml(strFromU8(files["content.xml"]));
  const nav = child(root, "odeNavStructures");
  const pages = nav ? children(nav, "odeNavStructure") : [];
  const sorted = [...pages].sort(byOrder("odeNavStructureOrder"));
  return canonical({
    metadata: props(child(root, "odeProperties"), "odeProperty"),
    pages: pages.map((p) => {
      const parent = text(child(p, "odeParentPageId"));
      return {
        id: text(child(p, "odePageId")),
        parent,
        position: sorted.filter((s) => text(child(s, "odeParentPageId")) === parent).indexOf(p),
        title: text(child(p, "pageName")),
        props: props(child(p, "odeNavStructureProperties"), "odeNavStructureProperty"),
        blocks: children(child(p, "odePagStructures") ?? p, "odePagStructure").sort(byOrder("odePagStructureOrder")).map((b) => ({
          id: text(child(b, "odeBlockId")),
          name: text(child(b, "blockName")),
          props: props(child(b, "odePagStructureProperties"), "odePagStructureProperty"),
          idevices: children(child(b, "odeComponents") ?? b, "odeComponent").sort(byOrder("odeComponentsOrder")).map((c) => ({
            id: text(child(c, "odeIdeviceId")),
            type: text(child(c, "odeIdeviceTypeName")),
            props: props(child(c, "odeComponentsProperties"), "odeComponentsProperty"),
            html: text(child(c, "htmlView")),
            json: text(child(c, "jsonProperties"))
          }))
        }))
      };
    })
  });
}
function summaryOf(p) {
  const pages = p.pages ?? [];
  return canonical({
    metadata: p.meta,
    pages: pages.map((page) => ({
      id: page.id,
      parent: page.parent,
      position: pages.filter((s) => s.parent === page.parent).indexOf(page),
      title: page.title,
      props: page.props,
      blocks: page.blocks.map((b) => ({
        id: b.id,
        name: b.name,
        props: b.props,
        idevices: b.idevices.map(({ id, type, props, html, json }) => ({ id, type, props, html, json }))
      }))
    }))
  });
}
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1));
const VOLATILE_METADATA = ["pp_modified", "pp_screenshot"];
function canonical(s) {
  return {
    metadata: sortKeys(Object.fromEntries(Object.entries(s.metadata).filter(([k]) => !VOLATILE_METADATA.includes(k)))),
    pages: s.pages.map((p) => ({
      id: p.id,
      parent: p.parent,
      position: p.position,
      title: p.title,
      props: sortKeys(p.props),
      blocks: p.blocks.map((b) => ({
        id: b.id,
        name: b.name,
        props: sortKeys(b.props),
        idevices: b.idevices.map((d) => ({
          id: d.id,
          type: d.type,
          props: sortKeys(d.props),
          html: d.html,
          json: d.json
        }))
      }))
    })).sort((a, b) => a.parent !== b.parent ? a.parent < b.parent ? -1 : 1 : a.position - b.position || (a.id < b.id ? -1 : 1))
  };
}
const stripResourcePaths = (s) => JSON.parse(JSON.stringify(s, (key, value) => typeof value === "string" ? replaceResourceReferences(value, key === "json") : value));
const fingerprint = (s) => createHash2("sha256").update(JSON.stringify(s)).digest("hex");
function differences(a, b) {
  const out = [];
  const walk = (x, y, path) => {
    if (Array.isArray(x) && Array.isArray(y)) {
      const keyed = (xs) => {
        const seen = new Map;
        return new Map(xs.map((v, i) => {
          const id = String(v?.id ?? i);
          const n = seen.get(id) ?? 0;
          seen.set(id, n + 1);
          return [n ? `${id}#${n}` : id, v];
        }));
      };
      const [xm, ym] = [keyed(x), keyed(y)];
      for (const [k, v] of xm) {
        if (ym.has(k))
          walk(v, ym.get(k), `${path}[${k}]`);
        else
          out.push([`removed ${path}[${k}]`, `removed ${path}[${k}]`]);
      }
      for (const k of ym.keys())
        if (!xm.has(k))
          out.push([`added ${path}[${k}]`, `added ${path}[${k}]`]);
    } else if (x && y && typeof x === "object" && typeof y === "object") {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
        walk(x[k], y[k], path ? `${path}.${k}` : k);
      }
    } else if (x !== y) {
      const line = `changed ${path}: ${JSON.stringify(x)?.slice(0, 80)} → ${JSON.stringify(y)?.slice(0, 80)}`;
      out.push([`changed ${path}`, line]);
    }
  };
  walk(a, b, "");
  return out;
}
const compare = (a, b) => differences(a, b).map(([, line]) => line);
const changedPaths = (a, b) => differences(a, b).map(([path]) => path);
const decodePath = (path) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
const resourcePath = (reference) => {
  const path = decodePath(reference.replace(/[?#].*$/, ""));
  return path.startsWith("content/resources/") ? path : `content/resources/${path}`;
};
const resourceReferences = (html, json) => [...scanResourceReferences(html), ...scanResourceReferences(json, true)].map(({ path }) => resourcePath(path));
function resourcesOf(bytes) {
  const present = Object.keys(openPackage(bytes)).filter((n) => n.startsWith("content/resources/") && !n.endsWith("/")).sort();
  const refs = new Set;
  for (const page of summarize(bytes).pages)
    for (const block of page.blocks)
      for (const d of block.idevices)
        for (const path of resourceReferences(d.html, d.json))
          refs.add(path);
  const referenced = [...refs].sort();
  return {
    present,
    referenced,
    missing: referenced.filter((n) => !present.includes(n)),
    unused: present.filter((n) => !refs.has(n))
  };
}

// src/cases.ts
const category = (c) => c.id.split("/")[0];
const R = "{{context_path}}/content/resources/";
const DTD = () => readFileSync(new URL("../content.dtd", import.meta.url), "utf8");
const CLIP = () => new Uint8Array(readFileSync(new URL("../assets/clip.mp4", import.meta.url)));
const CLIP_WEBM = () => new Uint8Array(readFileSync(new URL("../assets/clip.webm", import.meta.url)));
const player = (name) => unzipSync2(readFileSync(new URL(`../assets/${name}-player.zip`, import.meta.url)));
const project = (r, meta, pages, format = "v4") => ({
  format,
  odeId: newOdeId(r),
  theme: "base",
  meta: {
    pp_title: "Untitled",
    pp_lang: "en",
    pp_theme: "base",
    pp_globalFont: "default",
    pp_addExeLink: "true",
    pp_addPagination: "false",
    pp_addSearchBox: "false",
    pp_addAccessibilityToolbar: "false",
    pp_addMathJax: "false",
    exportSource: "true",
    pp_passScore: "5",
    pp_passScoreEveryActivity: "false",
    ...meta
  },
  pages
});
const page = (r, title, blocks, o = {}) => ({
  id: o.id ?? newId(r, "page"),
  parent: o.parent ?? "",
  title,
  props: {
    titlePage: title,
    visibility: "true",
    highlight: "false",
    hidePageTitle: "false",
    editableInPage: "false",
    titleNode: "",
    ...o.props
  },
  blocks
});
const block = (r, name, idevices, props = {}) => ({
  id: newId(r, "block"),
  name,
  props: { visibility: "true", teacherOnly: "false", allowToggle: "true", minimized: "false", cssClass: "", ...props },
  idevices
});
const idevice2 = (id, type, html, json, props = {}) => ({
  id,
  type,
  html,
  json,
  props: { visibility: "true", teacherOnly: "false", cssClass: "", ...props }
});
const text2 = (r, html, props) => {
  const id = newId(r, "idevice");
  return idevice2(id, "text", html, JSON.stringify({ ideviceId: id, textTextarea: html }), props);
};
const trueOrFalse = (r, questions, instructions) => {
  const id = newId(r, "idevice");
  const questionsGame = questions.map(([question, solution, feedback]) => ({
    question,
    feedback,
    suggestion: "",
    solution
  }));
  return idevice2(id, "trueorfalse", instructions === undefined ? `<div class="trueorfalse-Container" data-game="trueorfalse" id="${id}-container">
  <div class="trueorfalse-Game" id="${id}-game"></div>
</div>` : [
    '<div class="exe-trueorfalse-container">',
    `  <div class="game-evaluation-ids js-hidden" data-id="${id}" data-evaluationb="false" data-evaluationid=""></div>`,
    `  <div class="TOFP-instructions">${instructions}</div>`,
    `  <div class="TOFP-MainContainer" data-instance="${id}" id="tofPMainContainer-${id}">`,
    `    <div class="TOFP-GameContainer" id="tofPGameContainer-${id}"></div>`,
    "  </div>",
    '  <div class="TOFP-After"></div>',
    "</div>"
  ].join(`
`), JSON.stringify({
    id,
    typeGame: "TrueOrFalse",
    ...instructions === undefined ? {} : { eXeGameInstructions: instructions },
    questionsRandom: false,
    percentageQuestions: 100,
    isTest: false,
    questionsGame,
    isScorm: 0,
    ideviceId: id
  }));
};
const flipcards = (r, cards) => {
  const id = newId(r, "idevice");
  const data = {
    typeGame: "FlipCards",
    id,
    cardsGame: cards.map(([front, back, image]) => ({
      id: "",
      type: 2,
      url: image ? R + image : "",
      eText: front,
      eTextBk: back,
      urlBk: ""
    }))
  };
  const json = JSON.stringify(data).replace(/&/g, "\\u0026").replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  const links = cards.map(([, , image], i) => image ? `<a href="${R}${image}" class="js-hidden flipcards-LinkImages">${i}</a>` : "").join("");
  return idevice2(id, "flipcards", `<div class="flipcards-IDevice"><div class="flipcards-DataGame js-hidden">${json}</div>${links}</div>`, "");
};
const xor146 = (s) => {
  let out = "";
  for (let i = 0;i < s.length; i++)
    out += String.fromCharCode(s.charCodeAt(i) ^ 146);
  return out;
};
const encrypt = (s) => escape(xor146(s));
const SCORE_ES = {
  msgScoreScorm: "La puntuación no se puede guardar porque esta página no forma parte de un paquete SCORM.",
  msgOnlySaveScore: "¡Solo puede guardar la puntuación una vez!",
  msgYouScore: "Su puntuación",
  msgSeveralScore: "Puede guardar la puntuación tantas veces como quiera",
  msgYouLastScore: "La última puntuación guardada es",
  msgActityComply: "Ya ha realizado esta actividad.",
  msgPlaySeveralTimes: "Puede realizar esta actividad cuantas veces quiera",
  msgUncompletedActivity: "Actividad no completada",
  msgSuccessfulActivity: "Actividad superada. Puntuación: %s",
  msgUnsuccessfulActivity: "Actividad no superada. Puntuación: %s",
  msgPassScore: "Puntuación mínima necesaria para aprobar esta actividad: %s",
  msgScore: "Puntuación",
  msgWeight: "Peso"
};
const TRUE_OR_FALSE_ES = {
  ...SCORE_ES,
  msgStartGame: "Pulsa aquí para empezar",
  msgTime: "Tiempo por pregunta",
  msgNoImage: "Pregunta sin imágenes",
  msgEndGameScore: "Comience la partida antes de guardar la puntuación.",
  msgOnlySave: "Solo puede guardar una vez",
  msgAuthor: "Autoría",
  msgOnlySaveAuto: "Su puntuación se guardará después de cada pregunta. Solo puede jugar una vez.",
  msgSaveAuto: "Su puntuación se guardará automáticamente después de cada pregunta.",
  msgTypeGame: "Verdadero o falso",
  msgFeedback: "Retroalimentación",
  msgSuggestion: "Sugerencia",
  msgSolution: "Solución",
  msgQuestion: "Pregunta",
  msgTrue: "Verdadero",
  msgFalse: "Falso",
  msgOk: "Correcto",
  msgKO: "Incorrecto",
  msgShow: "Mostrar",
  msgHide: "Ocultar",
  msgCheck: "Comprobar",
  msgReboot: "¡Prueba otra vez!",
  msgNext: "Siguiente",
  msgPrevious: "Anterior",
  textButtonScorm: "Guardar la puntuación"
};
const CHECKLIST_ES = {
  msgComplit: "Completadas",
  msgDone: "Hecho",
  msgInProgress: "En proceso",
  msgUnrealized: "Sin completar",
  msgtaskNumber: "Número de tareas",
  msgName: "Nombre",
  msgDate: "Fecha",
  msgSave: "Descargar",
  msgList: "lista_de_cotejo",
  msgScore: "Puntuación",
  msgWeight: "Peso",
  msgPoints: "puntos",
  msgPoint: "punto",
  msgReboot: "Reiniciar",
  msgDelete: "¿Seguro que desea borrar todos los campos del formulario?"
};
const RUBRIC_ES = {
  ...SCORE_ES,
  rubric: "Rúbrica",
  activity: "Actividad",
  name: "Nombre",
  date: "Fecha",
  score: "Puntuación",
  notes: "Notas",
  download: "Descargar",
  msgDelete: "¿Seguro que desea borrar todos los campos del formulario?",
  reset: "Reiniciar",
  print: "Imprimir",
  apply: "Aplicar",
  newWindow: "Ventana nueva",
  msgEndGameScore: "Completa la rúbrica antes de guardar tu puntuación.",
  msgOnlySaveAuto: "Tu puntuación se guardará después de cada cambio. Solo puedes completarla una vez.",
  msgSaveAuto: "Tu puntuación se guardará automáticamente después de cada cambio.",
  msgTypeGame: "Rúbrica"
};
const NOT_GRADED = {
  isScorm: 0,
  textButtonScorm: "Guardar la puntuación",
  repeatActivity: true,
  weighted: 100,
  evaluation: false,
  evaluationID: "",
  passScoreMode: "global",
  passScoreCustom: 5
};
const verdaderoFalso = (r, questions) => {
  const d = trueOrFalse(r, questions, "<p>Indica si cada afirmación es verdadera o falsa.</p>");
  d.json = JSON.stringify({
    ...JSON.parse(d.json),
    ...NOT_GRADED,
    eXeIdeviceTextAfter: "",
    msgs: TRUE_OR_FALSE_ES,
    time: 0,
    attemptsNumber: 1,
    showSlider: false
  });
  return d;
};
const checklist = (r, statements, title = "¿Qué sé hacer ahora?") => {
  const id = newId(r, "idevice");
  const data = {
    typeGame: "Cotejo",
    id,
    title,
    subtitle: "",
    levels: statements.map((item) => ({ type: "0", nivel: "0", item, points: "" })),
    hasLogo: false,
    urlLogo: "",
    hasCommunity: false,
    urlCommunity: "",
    hasDecorative: false,
    urlDecorative: "",
    saveData: false,
    userData: false,
    footer: "",
    useScore: false,
    msgs: CHECKLIST_ES
  };
  const html = [
    '<div class="listacotejo-IDevice">',
    '<div class="listacotejo-instructions CTJ-instructions"><p>Marca lo que ya sabes hacer.</p></div>',
    `<div class="listacotejo-DataGame js-hidden">${encrypt(JSON.stringify(data))}</div>`,
    '<div class="listacotejo-bns js-hidden">Navegador incompatible</div>',
    "</div>"
  ].join("");
  return idevice2(id, "checklist", html, "");
};
const rubric = (r, title, scores, rows) => {
  const id = newId(r, "idevice");
  const table = {
    title,
    categories: rows.map(([criterion]) => criterion),
    scores,
    descriptions: rows.map(([, levels]) => levels.map((text) => ({ weight: "", text })))
  };
  const instructions = "<p>Completa la siguiente rúbrica</p>";
  const data = {
    typeGame: "Rubric",
    version: 2,
    id,
    table,
    ...table,
    instructions,
    "visible-info": true,
    i18n: RUBRIC_ES,
    ...NOT_GRADED
  };
  const strings = Object.entries(RUBRIC_ES).map(([k, v]) => `<li class="${k}">${v}</li>`);
  const html = [
    '<div class="rubric-IDevice">',
    `<div class="exe-rubrics-instructions gameQP-instructions">${instructions}</div>`,
    '<div class="rubric">',
    `<div class="exe-rubrics-DataGame js-hidden" data-id="${id}" data-evaluationid="" data-evaluationb="false">${escape(JSON.stringify(data))}</div>`,
    `<ul class="exe-rubrics-strings">${strings.join("")}</ul>`,
    "</div>",
    `<div class="exe-rubrics-richtext-data sr-av"><span class="exe-rubrics-instructions-data">${escape(instructions)}</span><span class="exe-rubrics-text-after-data"></span></div>`,
    "</div>"
  ].join("");
  return idevice2(id, "rubric", html, "");
};
const quext = (r, questions) => {
  const id = newId(r, "idevice");
  const data = {
    typeGame: "QuExt",
    id,
    questionsGame: questions.map(([quextion, options, solution]) => ({
      type: 0,
      quextion,
      options,
      solution,
      url: "",
      audio: ""
    }))
  };
  return idevice2(id, "quick-questions", `<div class="quext-IDevice"><div class="quext-version js-hidden">2</div><div class="quext-DataGame js-hidden">${encrypt(JSON.stringify(data))}</div></div>`, "");
};
const interactiveVideo = (r, image) => {
  const id = newId(r, "idevice");
  const contents = {
    slides: [
      { type: "image", url: 0, startTime: 12 },
      { type: "text", text: "<p>Pause and think.</p>", startTime: 30 }
    ],
    ideviceID: id
  };
  return idevice2(id, "interactive-video", [
    '<div class="exe-interactive-video">',
    '<p id="exe-interactive-video-file" class="js-hidden"><a href="https://www.youtube.com/watch?v=aqz-KE-bpKQ">youtube</a></p>',
    `<div id="exe-interactive-video-contents" style="display: none">${JSON.stringify(contents)}</div>`,
    "</div>",
    `<p class="exe-interactive-video-img sr-av"><img src="${R}${image}" id="exe-interactive-video-img-0" alt="" /></p>`
  ].join(`
`), "");
};
const BIG = { etapa: "ESO", nivel: "1º ESO", codArea: "BIG", denominacion: "Biología y Geología" };
const MAT = { etapa: "ESO", nivel: "1º ESO", codArea: "MAT", denominacion: "Matemáticas" };
const SEP = "\x1F";
const criterio = (a, codigoComp, descripcionComp, codigoCriterio, descripcionCriterio, competenciasClave, partial = false) => ({
  id: ["criterio", a.etapa, a.nivel, a.codArea, codigoComp, codigoCriterio].join(SEP),
  type: "criterio",
  dataset: "ES-CN",
  ...a,
  codigoComp,
  descripcionComp,
  codigoCriterio,
  descripcionCriterio,
  competenciasClave,
  partial
});
const saber = (a, bloque, nombre, subtitulo1, subtitulo2 = "") => ({
  id: ["saber", a.etapa, a.nivel, a.codArea, bloque, nombre].join(SEP),
  type: "saber",
  dataset: "ES-CN",
  ...a,
  bloque,
  nombre,
  subtitulo1,
  subtitulo2
});
const SBIG01CE1_1 = criterio(BIG, "SBIGC1", "Interpretar y transmitir información y datos científicos, argumentando sobre ellos y utilizando diferentes formatos, para analizar conceptos y procesos de las ciencias biológicas y geológicas.", "SBIG01CE1.1", "Explicar conceptos y procesos biológicos y geológicos interpretando información en diferentes formatos, con el fin de elaborar conclusiones y compartir conocimiento con actitud cooperativa y respetuosa.", ["CCL1", "CCL2", "STEM4"]);
const SBIG01SBI_1 = saber(BIG, "I. Proyecto científico", "SBIG01SBI.1", "1. Aproximación a los pasos del método científico (hipótesis, preguntas y conjeturas) a través de ejemplos de la vida cotidiana.");
const SBIG01SBI_2 = saber(BIG, "I. Proyecto científico", "SBIG01SBI.2", "2. Utilización de estrategias para la búsqueda de información, la colaboración y la comunicación de procesos, resultados o ideas científicas.");
const SMAT01CE1_1 = criterio(MAT, "SMATC1", "Interpretar, modelizar y resolver problemas de la vida cotidiana y propios de las matemáticas, aplicando diferentes estrategias y formas de razonamiento, para explorar distintas maneras de proceder y obtener posibles soluciones.", "SMAT01CE1.1", "Interpretar problemas matemáticos, identificando los datos y el objetivo, definiendo la relación que existe entre ellos y representando la información mediante herramientas manuales o digitales, compartiendo ideas y escuchando las de las demás personas y los diferentes enfoques del mismo problema con el fin de comprender el enunciado y explorar distintas maneras de proceder.", ["CCL1", "CCL2", "STEM1", "CD2", "CC2", "CE3"]);
const CMN6 = {
  etapa: "Educación Primaria",
  nivel: "6º Primaria",
  codArea: "C9N",
  denominacion: "Conocimiento del Medio Natural, Social y cultural"
};
const LCL6 = {
  etapa: "Educación Primaria",
  nivel: "6º Primaria",
  codArea: "LCL",
  denominacion: "Lengua Castellana y Literatura"
};
const PC9N06CE5_1 = criterio(CMN6, "PC9NC5", "Identificar las características de los diferentes elementos o sistemas del medio natural, social y cultural, analizando su organización y propiedades y estableciendo relaciones entre los mismos, para reconocer el valor del patrimonio cultural y natural, conservarlo, mejorarlo y emprender acciones para su uso responsable.", "PC9N06CE5.1", "Identificar y analizar las características, la organización y las propiedades de los elementos del medio natural, social y cultural, partiendo de la biodiversidad del archipiélago canario, a través de la indagación, la búsqueda guiada de la información evaluando su fiabilidad y utilidad y el pensamiento científico, utilizando las herramientas, instrumentos y procesos adecuados para transmitir y compartir los conocimientos en diferentes formatos.", ["CCL3", "STEM1", "STEM2", "STEM4", "CD1", "CCEC1"]);
const PC9N06CE5_2 = criterio(CMN6, "PC9NC5", "Identificar las características de los diferentes elementos o sistemas del medio natural, social y cultural, analizando su organización y propiedades y estableciendo relaciones entre los mismos, para reconocer el valor del patrimonio cultural y natural, conservarlo, mejorarlo y emprender acciones para su uso responsable.", "PC9N06CE5.2", "Establecer conexiones sencillas entre diferentes elementos del medio natural, social y cultural reconociendo la formación de las Islas Canarias, mostrando comprensión de las relaciones sistémicas que se establecen entre las acciones humanas y el entorno a nivel mundial y local.", ["STEM1", "STEM2", "STEM4", "CC4"]);
const PC9N06CE5_3 = criterio(CMN6, "PC9NC5", "Identificar las características de los diferentes elementos o sistemas del medio natural, social y cultural, analizando su organización y propiedades y estableciendo relaciones entre los mismos, para reconocer el valor del patrimonio cultural y natural, conservarlo, mejorarlo y emprender acciones para su uso responsable.", "PC9N06CE5.3", "Valorar, proteger y mostrar actitudes de conservación y mejora del patrimonio cultural y del natural, especialmente de Canarias, reconociendo las necesidades y retos a afrontar y diseñando propuestas y acciones que reflejen compromisos y conductas en favor de la sostenibilidad en el entorno cercano", ["STEM5", "CC4", "CE1", "CCEC1"]);
const PLCL06CE3_1 = criterio(LCL6, "PLCLC3", "Producir textos orales y multimodales, con coherencia, claridad y registro adecuados, para expresar ideas, sentimientos y conceptos; construir conocimiento; establecer vínculos personales; y participar con autonomía y una actitud cooperativa y empática en interacciones orales variadas.", "PLCL06CE3.1", "Producir textos orales y multimodales, utilizando tanto el vocabulario apropiado al contexto como recursos verbales y no verbales, y respetando los rasgos del español de Canarias, para transmitir información de manera autónoma, coherente y fluida, ajustándose a la intencionalidad comunicativa.", ["CCL1", "CCL3", "CCL5", "CP2", "STEM1", "CC2", "CE1"]);
const SBIG01CE6_1 = criterio(BIG, "SBIGC6", "Analizar los elementos de un paisaje concreto valorándolo como patrimonio natural y utilizando conocimientos sobre Geología y Ciencias de la Tierra para explicar su historia geológica, proponer acciones", "SBIG01CE6.1", "Valorar la importancia del paisaje de las islas Canarias como patrimonio natural a través del estudio de algunos ecosistemas y analizar la fragilidad de los elementos que lo componen con el fin de planificar acciones preventivas relacionadas con los impactos generados por el ser humano, adoptando una postura crítica ante las alteraciones del medio natural.", ["STEM1", "STEM2", "STEM5", "CC4", "CE1", "CCEC1"]);
const PC9N06SBI_2_1 = saber(CMN6, "I. Cultura científica", "PC9N06SBI.2.1", "2. La vida en nuestro planeta", "2.1. Clasificación básica de rocas y minerales. Usos y explotación sostenible de los recursos geológicos, especialmente en Canarias.");
const PC9N06SBI_2_2 = saber(CMN6, "I. Cultura científica", "PC9N06SBI.2.2", "2. La vida en nuestro planeta", "2.2. Identificación de los procesos geológicos básicos de formación y modelado del relieve, aplicando el conocimiento al medio natural canario. Reconocimiento de las particularidades geológicas de formación de las islas Canarias con respecto a otros procesos geológicos (tectónica, sedimentología, etc.).");
const PC9N06SBI_2_3 = saber(CMN6, "I. Cultura científica", "PC9N06SBI.2.3", "2. La vida en nuestro planeta", "2.3. Protección del entorno a partir del conocimiento y valoración de los principales ecosistemas y sus paisajes. Acercamiento a la fragilidad de los ecosistemas canarios y el impacto antrópico.");
const PC9N06SBIII_2_5 = saber(CMN6, "III. Sociedades y territorios", "PC9N06SBIII.2.5", "2. Sociedades en el tiempo", "2.5. Valoración del patrimonio cultural y natural de las islas Canarias, como bien y recurso; su uso, cuidado y conservación. Aprecio por la herencia cultural local, nacional y europea.");
const PLCL06SBII_3_4 = saber(LCL6, "II. Comunicación", "PLCL06SBII.3.4", "3. Procesos", "3.4. Producción de textos orales y multimodales atendiendo a los elementos de la prosodia y de la comunicación no verbal, utilizando las características de pronunciación, gramaticales y léxicas del español de Canarias, si esta es la variante dialectal normalmente usada. Construcción y comunicación de conocimiento mediante la planificación y producción de diferentes tipos de textos.");
const SBIG01SBII_3 = saber(BIG, "II. Geología", "SBIG01SBII.3", "3. Identificación de rocas y minerales de Canarias y su localización en paisajes concretos.");
const SBIG01SBV_2 = saber(BIG, "V. Ecología y sostenibilidad", "SBIG01SBV.2", "2. Valoración de la variedad y riqueza de los ecosistemas canarios. Estrategias para su cuidado, conservación y protección.");
const B6RO01CE3_3_OFFICIAL = "Identificar oportunidades de desarrollo personal, social, académico o profesional relacionadas con el ámbito artístico, comprendiendo su valor añadido y expresando la opinión personal de forma crítica y respetuosa.";
const esc = (s) => s ? escapeXml(String(s)) : "";
const tip = (s) => s ? ` data-lomloe-tip="${esc(s)}"` : "";
function lomloeSummary(sels) {
  if (!sels.length)
    return "<p>No curriculum elements selected.</p>";
  const crits = sels.filter((s) => s.type === "criterio");
  const sabs = sels.filter((s) => s.type === "saber");
  const sabBadge = (s) => `<span class="lomloe-saber-link-badge"${tip(`${s.subtitulo1 || ""}${s.subtitulo2 ? ` — ${s.subtitulo2}` : ""}`)}>${esc(s.nombre)}</span>`;
  let h = '<h3 class="lomloe-export-title">LOMLOE Curriculum Foundations</h3><p class="lomloe-export-meta">';
  h += `Foundations: <strong>LOMLOE — Islas Canarias</strong> &nbsp;|&nbsp; Selected elements: <strong>${sels.length}</strong>`;
  if (crits.length)
    h += ` (${crits.length} criteria`;
  if (sabs.length && crits.length)
    h += `, ${sabs.length} knowledge)`;
  else if (crits.length)
    h += ")";
  else if (sabs.length)
    h += ` (${sabs.length} knowledge)`;
  h += "</p>";
  if (crits.length) {
    const groups = new Map;
    for (const c of crits)
      groups.set(c.codigoComp ?? "", [...groups.get(c.codigoComp ?? "") ?? [], c]);
    h += '<table class="lomloe-export-table"><thead><tr>';
    h += `<th${tip("Specific Competencies")}>Spec. Comp.</th><th${tip("Assessment criteria")}>Eval. Criteria</th>`;
    h += `<th${tip("Operational descriptors")}>Operational descriptors</th>`;
    if (sabs.length)
      h += "<th>Basic knowledge</th>";
    h += "</tr></thead><tbody>";
    let first = true;
    for (const items of groups.values()) {
      items.forEach((c, i) => {
        h += "<tr>";
        if (i === 0) {
          const where = [c.etapa, c.nivel, c.denominacion].filter(Boolean).join(" · ");
          const compTip = c.descripcionComp ? `${where}

${c.descripcionComp}` : where;
          h += `<td rowspan="${items.length}"><strong${tip(compTip)}>${esc(c.codigoComp)}</strong></td>`;
        }
        h += `<td><span class="lomloe-criterio-code-badge"${tip(c.descripcionCriterio)}>${esc(c.codigoCriterio)}</span>`;
        if (c.partial)
          h += ' <span class="lomloe-partial-indicator">(partial)</span>';
        h += "</td><td>";
        for (const cc of c.competenciasClave ?? [])
          h += `<span class="lomloe-cc-badge"${tip(cc)}>${esc(cc)}</span>`;
        h += "</td>";
        if (sabs.length && first) {
          h += `<td rowspan="${crits.length}" class="lomloe-saberes-cell">${sabs.map(sabBadge).join("")}</td>`;
          first = false;
        }
        h += "</tr>";
      });
    }
    h += "</tbody></table>";
  }
  if (sabs.length && !crits.length) {
    h += '<table class="lomloe-export-table"><thead><tr><th>Basic knowledge</th></tr></thead><tbody>';
    for (const s of sabs)
      h += `<tr><td>${sabBadge(s)}</td></tr>`;
    h += "</tbody></table>";
  }
  return h;
}
const LOMLOE_ES = [
  [">LOMLOE Curriculum Foundations<", ">Fundamentación Curricular LOMLOE<"],
  [">Foundations: <", ">Fundamentación: <"],
  ["Selected elements: <", "Elementos seleccionados: <"],
  [" criteria, ", " criterios, "],
  [" knowledge)", " saberes)"],
  ['"Specific Competencies">Spec. Comp.<', '"Competencias Específicas">Comp. Específica<'],
  ['"Assessment criteria">Eval. Criteria<', '"Criterios de evaluación">Criterios de Eval.<'],
  ['"Operational descriptors">Operational descriptors<', '"Descriptores operativos">Descriptores operativos<'],
  [">Basic knowledge<", ">Saberes Básicos<"]
];
const lomloeEs = (r, selections) => lomloe(r, selections, { summary: LOMLOE_ES.reduce((h, [en, es]) => h.replace(en, es), lomloeSummary(selections)) });
const lomloe = (r, selections, o = {}) => {
  const id = newId(r, "idevice");
  const last = selections.at(-1);
  const summary = o.summary ?? lomloeSummary(selections);
  return idevice2(id, "lomloe", `<div class="lomloeIdeviceContent">
${summary}
</div>`, JSON.stringify({
    ideviceId: id,
    lomloeDataset: "ES-CN",
    lomloeActiveTab: last?.type === "saber" ? "saberes" : "competencias",
    lomloeSelectedEtapa: last?.etapa ?? null,
    lomloeSelectedNivel: last?.nivel ?? null,
    lomloeSelectedMateria: last ? { codArea: last.codArea, denominacion: last.denominacion } : null,
    lomloeSelections: selections,
    lomloeDescriptors: {},
    lomloeSummaryHtml: summary
  }), o.props);
};
const saved = (r, s) => {
  const id = newId(r, "idevice");
  const fill = (v) => JSON.stringify(v).replaceAll("{{id}}", id);
  const html = s.html.replaceAll("{{id}}", id).replace("{{data}}", () => encrypt(fill(s.data)));
  return idevice2(id, s.type, html, s.json ? fill(s.json) : "");
};
const savedIdevice = (type) => {
  const groups = JSON.parse(readFileSync(new URL("../assets/all-idevices.json", import.meta.url), "utf8"));
  return Object.values(groups).flat().find((x) => x.type === type);
};
const pkg = (p, files = {}, xml = contentXml(p)) => ({
  bytes: zip({
    "content.xml": xml,
    "content.dtd": DTD(),
    "index.html": `<!doctype html><title>${p.meta.pp_title}</title>
`,
    ...files
  }),
  project: p
});
const WORDS = [
  "water",
  "cycle",
  "energy",
  "plant",
  "cell",
  "island",
  "volcano",
  "fraction",
  "poem",
  "map",
  "river",
  "atom",
  "history",
  "canary",
  "ocean",
  "rhythm"
];
const sentence = (r) => {
  const s = Array.from({ length: int(r, 4, 10) }, () => pick(r, WORDS)).join(" ");
  return `${s[0]?.toUpperCase()}${s.slice(1)}.`;
};
function seeded(r, pageCount, maxDepth) {
  const pages = [];
  const files = {};
  const depth = new Map;
  for (let i = 0;i < pageCount; i++) {
    const candidates = pages.filter((p) => (depth.get(p.id) ?? 0) < maxDepth - 1);
    const parent = i === 0 || r() < 0.3 || candidates.length === 0 ? "" : pick(r, candidates).id;
    const blocks = Array.from({ length: int(r, 1, 3) }, (_, b) => block(r, `Section ${b + 1}`, Array.from({ length: int(r, 1, 3) }, () => {
      const kind = int(r, 0, 9);
      if (kind < 5)
        return text2(r, `<p>${sentence(r)}</p><p>${sentence(r)}</p>`);
      if (kind < 7)
        return trueOrFalse(r, [[`<p>${sentence(r)}</p>`, int(r, 0, 1), ""]]);
      if (kind < 8)
        return quext(r, [[sentence(r), [pick(r, WORDS), pick(r, WORDS), pick(r, WORDS)], int(r, 0, 2)]]);
      const name = `img-${Object.keys(files).length + 1}.png`;
      files[`content/resources/${name}`] = png([int(r, 0, 255), int(r, 0, 255), int(r, 0, 255)]);
      return text2(r, `<p><img src="${R}${name}" alt="${pick(r, WORDS)}" /></p>`);
    })));
    const p = page(r, `${i + 1}. ${sentence(r).slice(0, 40)}`, blocks, { parent });
    depth.set(p.id, parent ? (depth.get(parent) ?? 0) + 1 : 0);
    pages.push(p);
  }
  return pkg(project(r, { pp_title: `Seeded course (${pageCount} pages)`, pp_author: "elpx-test-corpus" }, pages), files);
}
const one = (r, title, idevices, meta = {}) => project(r, { pp_title: title, ...meta }, [page(r, "Home", [block(r, "Content", idevices)])]);
const styled = (p, theme) => ({ ...p, theme, meta: { ...p.meta, pp_theme: theme } });
const iframe = (src, title, w = 560, h = 314) => `<p><iframe title="${title}" src="${escapeXml(src)}" width="${w}" height="${h}" allowfullscreen="allowfullscreen"></iframe></p>`;
const FORMULAS = [
  String.raw`<h2>Quadratic equations</h2>`,
  String.raw`<p>Inline: the solutions of \(ax^2 + bx + c = 0\) depend on \(\Delta = b^2 - 4ac\).</p>`,
  String.raw`<p>Display: \[x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}\]</p>`,
  String.raw`<p>Double dollar: $$\int_0^1 x^2\,dx = \frac{1}{3}$$</p>`,
  String.raw`<p>\begin{equation}\label{energy}E = mc^2\end{equation}</p>`,
  String.raw`<p>Equation \eqref{energy} has a number.</p>`,
  String.raw`<p>With HTML entities: \(a &lt; b\) and \(b &gt; c\), so \(a \neq c\) &amp; more.</p>`,
  String.raw`<p>A matrix: \[\begin{pmatrix} 1 &amp; 0 \\ 0 &amp; 1 \end{pmatrix}\]</p>`,
  String.raw`<p>Chemistry: \(\ce{2H2 + O2 -> 2H2O}\)</p>`,
  String.raw`<p>Not formulas: a ticket costs $5 and two cost $10.</p>`,
  String.raw`<pre><code>\(x^2\) is written with \( and \)</code></pre>`
].join(`
`);
const formulas = (r, title, mathJax) => styled(one(r, title, [text2(r, FORMULAS)], { pp_addMathJax: String(mathJax) }), "zen");
const VTT = `WEBVTT

00:00:00.000 --> 00:00:01.000
A test pattern.

00:00:01.000 --> 00:00:02.000
[A steady tone]
`;
const SRT = `1
00:00:00,000 --> 00:00:01,000
Una carta de ajuste.

2
00:00:01,000 --> 00:00:02,000
[Un tono continuo]
`;
const DOWNLOADS = (r) => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
`;
  const odf = "urn:oasis:names:tc:opendocument:xmlns";
  return [
    [
      "worksheet.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Worksheet",
      zip({
        "[Content_Types].xml": `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
        "_rels/.rels": `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
        "word/document.xml": `${xml}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Measure the shadow of a stick every hour.</w:t></w:r></w:p></w:body></w:document>`
      })
    ],
    [
      "measures.ods",
      "application/vnd.oasis.opendocument.spreadsheet",
      "Table of measures",
      zip({
        mimetype: "application/vnd.oasis.opendocument.spreadsheet",
        "META-INF/manifest.xml": `${xml}<manifest:manifest xmlns:manifest="${odf}:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
        "content.xml": `${xml}<office:document-content xmlns:office="${odf}:office:1.0" xmlns:table="${odf}:table:1.0" xmlns:text="${odf}:text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Shadow"><table:table-row><table:table-cell office:value-type="string"><text:p>Hour</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Length (cm)</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`
      })
    ],
    ["measures.csv", "text/csv", "The same table as text", new TextEncoder().encode(`hour,length_cm
10,84
12,61
`)],
    ["worksheet.pdf", "application/pdf", "Worksheet to print", pdf("Measure the shadow of a stick every hour.")],
    [
      "triangle.ggb",
      "application/vnd.geogebra.file",
      "GeoGebra construction",
      zip({
        "geogebra.xml": `${xml}<geogebra format="5.0"><construction><element type="point" label="A"><coords x="1" y="2" z="1"/></element></construction></geogebra>`
      })
    ],
    [
      "photos.zip",
      "application/zip",
      "Photos",
      zip({ "sun.png": png([250, 200, 0]), "shadow.png": png([60, 60, 60]) })
    ],
    [
      "previous-lesson.elpx",
      "application/octet-stream",
      "The previous lesson, to edit",
      pkg(one(r, "Previous lesson", [text2(r, "<p>The Sun rises in the east.</p>")])).bytes
    ]
  ];
};
const attachments = (r, intro, files) => {
  const id = newId(r, "idevice");
  const kinds = {
    docx: "document",
    ods: "spreadsheet",
    csv: "spreadsheet",
    pdf: "pdf",
    zip: "archive"
  };
  const items = files.map(([name, , title, bytes]) => {
    const ext = name.split(".").pop();
    const icon = `<svg class="fileAttachment-glyph" viewBox="0 0 40 48" width="40" height="48" focusable="false" aria-hidden="true"><path class="fileAttachment-glyph-page" d="M4 2h22l10 10v34a0 0 0 0 1 0 0H4a0 0 0 0 1 0 0V2z"/><path class="fileAttachment-glyph-fold" d="M26 2l10 10H26z"/><text class="fileAttachment-glyph-label" x="20" y="34" text-anchor="middle">${ext.toUpperCase()}</text></svg>`;
    const kind = kinds[ext] ?? "file";
    const size = bytes.length < 1024 ? `${bytes.length} B` : `${Math.round(bytes.length / 1024 * 10) / 10} KB`;
    return `<li class="fileAttachment-item fileAttachment-item--${kind}"><a class="fileAttachment-link" href="${R}${name}" download="${name}">
                <span class="fileAttachment-icon fileAttachment-icon--${kind}" aria-hidden="true">${icon}</span>
                <span class="fileAttachment-text">
                    <span class="exe-sr-only">Download </span><span class="fileAttachment-title">${title}</span>
                    <span class="fileAttachment-meta">${name} · ${size}</span>
                </span>
            </a></li>`;
  });
  return idevice2(id, "file-attachment", `<!-- File attachment iDevice template start -->
<div class="exe-file-attachment-template">
  <!-- iDevice content start -->
  <div class="fileAttachment-IDevice"><div class="fileAttachment-intro">${intro}</div><ul class="fileAttachment-list">${items.join("")}</ul></div>
  <!-- iDevice content end -->
</div>
<!-- File attachment iDevice template end -->
`, JSON.stringify({
    ideviceId: id,
    intro,
    showDescriptions: true,
    attachments: files.map(([filename, mimeType, title, bytes]) => ({
      url: R + filename,
      filename,
      mimeType,
      size: bytes.length,
      title,
      description: ""
    }))
  }));
};
const NOT_GRADED_HTML = [
  'data-evaluationb="true" data-evaluationid="weather-lab"',
  'data-evaluationb="false" data-evaluationid=""'
];
const savedGame = (r, type, questions) => {
  const s = savedIdevice(type);
  const edit = (data) => {
    const game = data;
    const key = "cardsGame" in game ? "cardsGame" : "questionsGame";
    const [first] = game[key];
    return {
      ...game,
      isScorm: 0,
      evaluation: false,
      evaluationID: "",
      [key]: questions.map((q) => ({ ...first, ...q }))
    };
  };
  const html = s.html.replace(/<a href="[^"]*" class="js-hidden [a-z]+-Link(?:Images|Audios)">\d+<\/a>/g, "").replace(/<div class="questionsMedia"[\s\S]*?<\/div>/, "").replace(...NOT_GRADED_HTML).replace(/<p>[^<]*<\/p>/, "<p>Answer with the help of the formulas.</p>").replace(/(?<=flipcards-DataGame js-hidden">)\{[\s\S]*?\}(?=<\/div>)/, (json) => JSON.stringify({ ...edit(JSON.parse(json)), instructions: "" }));
  return saved(r, {
    ...s,
    html,
    ...s.data ? { data: { ...edit(s.data), instructionsExe: "", instructions: "" } } : {},
    ...s.json ? { json: { ...edit(s.json), eXeGameInstructions: "<p>Answer with the help of the formulas.</p>" } } : {}
  });
};
const externalWebsite = (r, url) => idevice2(newId(r, "idevice"), "external-website", `<div id="iframeWebsiteIdevice"><iframe src="${escapeXml(url)}" size="2" width="600" height="300" style="width:100%;"></iframe><div class="iframe-error-message" style="display:none;">Unable to display an iframe loaded over HTTP on a website that uses HTTPS.</div></div>`, "");
const YOUTUBE = "https://www.youtube.com/watch?v=aqz-KE-bpKQ";
const YOUTUBE_INTRO = "https://www.youtube.com/watch?v=M7lc1UVf-VE";
const MEDIATECA = "https://mediateca.educa.madrid.org/video/3vmgyeluy8c35xzj";
const DAILYMOTION = "https://geo.dailymotion.com/player/xtv3w.html?video=xc7eaxq";
const token = (r, n) => int(r, 0, 36 ** n - 1).toString(36).padStart(n, "0");
const savedVideoGame = (r, type, instructions, media, edit) => {
  const s = savedIdevice(type);
  const plain = /(?<=-DataGame js-hidden">)\{[\s\S]*\}(?=<\/div>)/;
  const was = s.data ?? JSON.parse(plain.exec(s.html)?.[0]);
  const data = edit({ ...was, isScorm: 0, evaluation: false, evaluationID: "" });
  const html = s.html.replace(plain, "{{data}}").replace(/(?<=\{\{data\}\}<\/div>)[\s\S]*?(?=<div class="[a-z]+-bns )/, () => media).replace(...NOT_GRADED_HTML).replace(/<p>[^<]*<\/p>/, () => instructions);
  return saved(r, s.data ? { ...s, html, data } : { ...s, html: html.replace("{{data}}", () => JSON.stringify(data)) });
};
const blankQuestion = (questions) => ({
  ...questions[0],
  type: 0,
  url: "",
  alt: "",
  audio: ""
});
const ON_YOUTUBE = { type: 2, url: YOUTUBE, iVideo: 10, fVideo: 20 };
const ON_MEDIATECA = { type: 2, url: MEDIATECA, iVideo: 1, fVideo: 11 };
const VIDEO_QUESTIONS = [
  [
    "What kind of film is this?",
    ["An animated film", "A news report", "A football match", "A cooking show"],
    0,
    ON_YOUTUBE
  ],
  ["Which site serves this clip?", ["YouTube", "Mediateca de EducaMadrid", "Vimeo", "Dailymotion"], 1, ON_MEDIATECA],
  ["How many seconds are there in a minute?", ["30", "60", "90", "100"], 1, {}]
];
const NOT_ON_MEDIATECA = VIDEO_QUESTIONS.filter(([, , , video]) => video !== ON_MEDIATECA);
const videoQuestions = (r, video, [start, end], questions) => {
  const instructions = "<p>Play the video. It stops so that you can answer.</p>";
  const local = video.startsWith(R);
  return savedVideoGame(r, "quick-questions-video", instructions, `<a href="${local ? video : "#"}" class="js-hidden vquext-LinkLocalVideo">0</a>`, (game) => ({
    ...game,
    idVideoQuExt: video,
    videoType: local ? 1 : 0,
    startVideoQuExt: start,
    endVideoQuExt: end,
    instructionsExe: escape(instructions),
    questionsGame: questions.map(([pointVideo, quextion, options, solution]) => ({
      ...game.questionsGame[0],
      id: token(r, 8),
      pointVideo,
      quextion,
      options,
      solution
    }))
  }));
};
const youtubeInteractiveVideo = (r, video, before, cover, slides) => {
  const s = savedIdevice("interactive-video");
  const pictures = slides.map((slide, i) => slide.type === "image" ? `<p class="exe-interactive-video-img sr-av"><img src="${slide.url}" id="exe-interactive-video-img-${i}" alt="" /></p>` : "");
  const html = s.html.replace(/(?<=<a href=")[^"]*">[^<]*/, () => `${video}">${video.split(".").pop()}`).replace(/\{"slides"[\s\S]*\}(?=\s*<\/script>)/, (json) => {
    const was = JSON.parse(json);
    const data = { ...was, slides, scorm: { ...was.scorm, isScorm: 0 }, scoreNIA: true, ...cover };
    return JSON.stringify({ ...data, evaluation: false, evaluationID: "" });
  }).replace(/<p class="sr-av"><video[\s\S]*$/, () => pictures.join("")).replace(...NOT_GRADED_HTML).replace(/<p>[^<]*<\/p>/, () => before);
  return saved(r, { ...s, html });
};
function encryptZip(bytes, password) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0;k < 8; k++)
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    return c >>> 0;
  });
  const crc = (c, b) => (table[(c ^ b) & 255] ^ c >>> 8) >>> 0;
  const src = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = bytes.length - 22;
  const local = [];
  const central = [];
  let [at, offset] = [src.getUint32(end + 16, true), 0];
  while (at < end) {
    const size = 46 + src.getUint16(at + 28, true) + src.getUint16(at + 30, true) + src.getUint16(at + 32, true);
    const from = src.getUint32(at + 42, true);
    const length = src.getUint32(at + 20, true);
    const start = from + 30 + src.getUint16(from + 26, true) + src.getUint16(from + 28, true);
    let [a, b, c] = [305419896, 591751049, 878082192];
    const update = (byte) => {
      a = crc(a, byte);
      b = Math.imul(b + (a & 255), 134775813) + 1 >>> 0;
      c = crc(c, b >>> 24);
    };
    for (const ch of password)
      update(ch.charCodeAt(0));
    const salt = [...new Uint8Array(11), src.getUint8(at + 19)];
    const body = Uint8Array.from([...salt, ...bytes.subarray(start, start + length)], (byte) => {
      const t = (c | 2) & 65535;
      const out = byte ^ Math.imul(t, t ^ 1) >>> 8 & 255;
      update(byte);
      return out;
    });
    const head = bytes.slice(from, start);
    const h = new DataView(head.buffer);
    h.setUint16(6, h.getUint16(6, true) | 1, true);
    h.setUint32(18, body.length, true);
    const entry = bytes.slice(at, at + size);
    const e = new DataView(entry.buffer);
    e.setUint16(8, e.getUint16(8, true) | 1, true);
    e.setUint32(20, body.length, true);
    e.setUint32(42, offset, true);
    local.push(head, body);
    central.push(entry);
    offset += head.length + body.length;
    at += size;
  }
  const tail = bytes.slice(end);
  new DataView(tail.buffer).setUint32(16, offset, true);
  return new Uint8Array([...local, ...central, tail].flatMap((x) => [...x]));
}
function patch(bytes, from, to) {
  const latin1 = Buffer.from(bytes).toString("latin1");
  if (latin1.split(from).length !== 2)
    throw new Error(`patch: ${JSON.stringify(from)} is not there exactly once`);
  return new Uint8Array(Buffer.from(latin1.replace(from, () => to), "latin1"));
}
const teacherBlock = (r, name, idevices) => block(r, name, idevices, { teacherOnly: "true" });
const guidePage = (r, title, blocks, o = {}) => page(r, title, [
  block(r, "", [
    text2(r, "<p>Esta página es para el profesorado. Para ver su contenido, añade <code>?exe-teacher=1</code> al final de la dirección y activa el modo docente con el interruptor de la parte superior.</p>")
  ]),
  ...blocks
], o);
const propuesta = (r, o) => {
  const [subtitle, area, level, sessions] = o.cover;
  const cover = `<p><strong>${o.title}</strong></p><p>${subtitle}</p><p>${area}</p><p>${level}</p><p>${sessions}</p>`;
  const pages = [
    page(r, "Portada", [block(r, "", [text2(r, cover)])]),
    page(r, "Justificación", [block(r, "", o.justification)])
  ];
  for (const b of o.blocks) {
    const parent = page(r, b.title, [block(r, "Texto", [text2(r, b.intro)])]);
    pages.push(parent);
    for (const p of b.pages) {
      const blocks = [block(r, p.title, p.idevices)];
      if (p.teacher)
        blocks.unshift(teacherBlock(r, "Recomendaciones para el profesorado", [text2(r, p.teacher)]));
      pages.push(page(r, p.title, blocks, { parent: parent.id }));
    }
  }
  if (o.learned)
    pages.push(page(r, "¿Qué he aprendido?", [block(r, "¿Qué sé hacer ahora?", o.learned)]));
  const guide = guidePage(r, "Guía didáctica", [
    teacherBlock(r, "", [
      text2(r, "<p>Fundamentación curricular, enfoque metodológico y recursos de la propuesta.</p>")
    ])
  ]);
  pages.push(guide, guidePage(r, "Fundamentación curricular", [teacherBlock(r, "", [o.lomloe])], { parent: guide.id }), guidePage(r, "Enfoque metodológico", [teacherBlock(r, "", o.approach)], { parent: guide.id }), guidePage(r, "Recursos", [teacherBlock(r, "", [text2(r, o.resources)])], { parent: guide.id }));
  if (o.assessment)
    pages.push(guidePage(r, "Evaluación", o.assessment, { parent: guide.id }));
  const p = project(r, { pp_title: o.title, pp_lang: "es", pp_theme: "flux" }, pages);
  p.theme = "flux";
  return p;
};
const islas = (r, leftovers = false) => ({
  title: "¿Cómo nacieron nuestras islas?",
  cover: [
    "El origen volcánico de Canarias",
    "Conocimiento del Medio Natural, Social y Cultural",
    "3.er ciclo EP",
    "N.º sesiones: 3"
  ],
  justification: leftovers ? [
    text2(r, "<p><strong>Ejemplo de redacción</strong> (pulsa la papelera cuando lo hayas leído)</p><p>«En este REA se aprenderá a … a través de … con el fin de …».</p>"),
    text2(r, "<p>Escribir aquí la justificación del REA.</p>")
  ] : [
    text2(r, "<p>En este objeto de aprendizaje el alumnado aprenderá a relacionar la formación de las Islas Canarias con el vulcanismo y con los paisajes de su entorno. Lo hará a través de explicaciones breves y actividades interactivas con retroalimentación, con el fin de comprender el origen de su isla, reconocer sus rocas y valorar un uso responsable de ellas.</p>")
  ],
  blocks: [
    {
      title: "1. Islas que salen del mar",
      intro: "<p>Las Islas Canarias no siempre estuvieron ahí. Vamos a descubrir cómo se formaron.</p>",
      pages: [
        {
          title: "Un archipiélago volcánico",
          teacher: "<p>Antes de empezar, pregunte al grupo qué volcanes o malpaíses conoce de su isla y anote las ideas en la pizarra.</p>",
          idevices: [
            text2(r, "<p>Las islas se formaron por erupciones volcánicas en el fondo del océano. La lava se fue acumulando capa a capa hasta salir a la superficie.</p>"),
            verdaderoFalso(r, [
              ["<p>Las Islas Canarias se formaron por erupciones volcánicas.</p>", 1, ""],
              [
                "<p>Las islas se separaron de África.</p>",
                0,
                "<p>No: crecieron desde el fondo del océano, capa a capa de lava.</p>"
              ]
            ])
          ]
        }
      ]
    },
    {
      title: "2. Cada isla, una edad",
      intro: "<p>No todas las islas nacieron a la vez. Las del este son las más antiguas.</p>",
      pages: [
        {
          title: "Islas jóvenes y antiguas",
          idevices: [
            text2(r, "<p>Fuerteventura y Lanzarote son más antiguas que El Hierro y La Palma. Por eso sus paisajes son tan distintos.</p>"),
            verdaderoFalso(r, [
              ["<p>El Hierro es una de las islas más jóvenes.</p>", 1, ""],
              [
                "<p>Todas las islas tienen la misma edad.</p>",
                0,
                "<p>Las orientales son más antiguas que las occidentales.</p>"
              ]
            ])
          ]
        }
      ]
    },
    {
      title: "3. Rocas que usamos",
      intro: "<p>Los volcanes nos dejaron rocas que usamos cada día. ¿Qué pasa cuando sacamos demasiadas?</p>",
      pages: [
        {
          title: "Rocas y minerales de Canarias",
          idevices: [
            text2(r, "<p>Las rocas están formadas por minerales. El basalto es una roca volcánica oscura, y los granos verdes que a veces se ven en él son de un mineral: el olivino. La pumita es una roca volcánica clara y muy ligera.</p>"),
            verdaderoFalso(r, [
              ["<p>El basalto es una roca volcánica.</p>", 1, ""],
              ["<p>El olivino es una roca.</p>", 0, "<p>Es un mineral que puede formar parte del basalto.</p>"]
            ])
          ]
        },
        {
          title: "Usar las rocas sin agotar el paisaje",
          idevices: [
            text2(r, "<p>El basalto se usa para construir, y el picón, para cubrir cultivos y conservar la humedad del suelo. Al extraerlos cambia el relieve, y un cono volcánico no se recupera. En todo el mundo ocurre lo mismo: las rocas y los minerales que usamos salen de algún paisaje. Reutilizar materiales y proteger algunos lugares ayuda a conservarlos.</p>"),
            verdaderoFalso(r, [
              ["<p>Extraer picón cambia la forma del paisaje.</p>", 1, ""],
              [
                "<p>Un cono volcánico vuelve a crecer cuando se deja de extraer roca.</p>",
                0,
                "<p>El relieve perdido no se recupera: por eso conviene extraer solo lo necesario.</p>"
              ]
            ]),
            text2(r, "<p>Busca a tu alrededor un objeto o una construcción hechos con roca volcánica. ¿De dónde pudo salir la roca? ¿Cómo cambió ese lugar? Coméntalo con tu grupo.</p>")
          ]
        }
      ]
    }
  ],
  learned: [
    text2(r, "<p>Hemos visto cómo nacieron las islas, por qué unas son más antiguas que otras y de dónde salen las rocas que usamos.</p>"),
    text2(r, "<p>¿Qué has aprendido sobre el origen de las islas? Escribe una idea y explica qué estrategia te ha ayudado a comprenderla.</p>")
  ],
  lomloe: lomloeEs(r, [PC9N06CE5_2, PC9N06SBI_2_1, PC9N06SBI_2_2]),
  approach: [
    ...leftovers ? [
      text2(r, "<p><strong>Ejemplo (borrar)</strong></p><p>«Este recurso promueve un aprendizaje activo y significativo…».</p>")
    ] : [],
    text2(r, "<p>Aprendizaje por descubrimiento guiado: cada página parte de una pregunta, aporta información breve y termina con una actividad interactiva con retroalimentación inmediata.</p>")
  ],
  resources: "<p>Referencia externa (no incluida en el paquete): mapa geológico de Canarias, GRAFCAN (CC BY 4.0).</p>"
});
const paisajes = (r) => ({
  title: "Los paisajes de mi isla",
  cover: ["Rocas, ecosistemas y patrimonio natural", "Biología y Geología", "1.º ESO", "N.º sesiones: 4"],
  justification: [
    text2(r, "<p>El alumnado aprenderá a reconocer las rocas y los ecosistemas que forman el paisaje de su isla y a valorar su fragilidad. Lo hará mediante actividades interactivas y una salida a un espacio natural cercano, con el fin de proponer acciones para protegerlo.</p>")
  ],
  blocks: [
    {
      title: "1. Rocas que cuentan historias",
      intro: "<p>Cada roca guarda una pista sobre cómo se formó el paisaje.</p>",
      pages: [
        {
          title: "Basalto, toba y pumita",
          idevices: [
            text2(r, "<p>El basalto es una roca volcánica oscura; la toba se forma con cenizas compactadas, y la pumita es tan ligera que puede flotar.</p>"),
            verdaderoFalso(r, [
              ["<p>La pumita puede flotar en el agua.</p>", 1, ""],
              ["<p>La toba es una roca de origen marino.</p>", 0, "<p>Se forma con cenizas volcánicas.</p>"]
            ])
          ]
        }
      ]
    },
    {
      title: "2. Ecosistemas frágiles",
      intro: "<p>Los ecosistemas de cada isla cambian con la altura y con la humedad.</p>",
      pages: [
        {
          title: "De la costa a la cumbre",
          idevices: [
            text2(r, "<p>En las islas más altas, el cardonal-tabaibal ocupa las zonas bajas y, más arriba, aparecen el bosque termófilo, la laurisilva y el pinar. Lanzarote y Fuerteventura son más bajas y secas: en ellas predominan los tabaibales, los matorrales y los paisajes de arena y de lava. ¿Cuáles de estos ecosistemas hay en tu isla?</p>"),
            verdaderoFalso(r, [
              ["<p>La laurisilva necesita mucha humedad.</p>", 1, ""],
              [
                "<p>Todas las islas tienen los mismos ecosistemas.</p>",
                0,
                "<p>Dependen de la altura, la humedad y la temperatura de cada isla.</p>"
              ]
            ])
          ]
        }
      ]
    },
    {
      title: "3. Cuidar el paisaje",
      intro: "<p>Un paisaje puede tardar miles de años en formarse y muy poco en estropearse.</p>",
      pages: [
        {
          title: "Impactos y acciones preventivas",
          idevices: [
            text2(r, "<p>Las construcciones, los residuos, los incendios, las especies invasoras y el paso fuera de los senderos dañan el paisaje. La Red Canaria de Espacios Naturales Protegidos ayuda a conservarlo. Una acción preventiva actúa antes de que se produzca el daño: por ejemplo, señalizar un sendero para que nadie pise la vegetación.</p>"),
            verdaderoFalso(r, [
              ["<p>Caminar fuera de los senderos puede dañar un ecosistema.</p>", 1, ""],
              [
                "<p>Recoger la basura después de una fiesta en la playa es una acción preventiva.</p>",
                0,
                "<p>Repara un daño que ya existe. Sería preventivo evitar que se generen esos residuos.</p>"
              ]
            ])
          ]
        },
        {
          title: "Salida y cuaderno de campo",
          idevices: [
            text2(r, "<p>En la salida a un espacio natural de tu isla, completa tu cuaderno de campo:</p><ol><li>Dibuja o describe el paisaje y sitúalo en un mapa.</li><li>Anota las rocas y los seres vivos que reconoces, sin recogerlos.</li><li>Señala un impacto causado por las personas y explica por qué ese lugar es frágil.</li><li>Planifica una acción preventiva: qué harías, quién participaría y qué daño evitaría.</li></ol>")
          ]
        }
      ]
    }
  ],
  learned: [
    checklist(r, [
      "Reconozco el basalto, la toba y la pumita.",
      "Sé explicar por qué cambian los ecosistemas con la altura.",
      "Puedo proponer una acción para cuidar un paisaje de mi isla."
    ]),
    text2(r, "<p>¿Qué estrategia te ha ayudado a reconocer las rocas y los ecosistemas? Explica cómo lo has aprendido.</p>")
  ],
  lomloe: lomloeEs(r, [SBIG01CE6_1, SBIG01SBII_3, SBIG01SBV_2]),
  approach: [
    text2(r, "<p>Aprendizaje basado en la indagación: las actividades del recurso preparan una salida a un espacio natural de la isla, donde el alumnado completa su cuaderno de campo.</p>")
  ],
  resources: "<p>Referencia externa (no incluida en el paquete): visor de espacios naturales protegidos de Canarias, Gobierno de Canarias.</p>",
  assessment: [
    teacherBlock(r, "Evaluación", [
      text2(r, "<p>Instrumento: cuaderno de campo de la salida a un espacio natural de la isla (SBIG01CE6.1) · Técnica: análisis de producciones · Herramienta: rúbrica LOMLOE Canarias del criterio. La tabla incluida es un ejemplo con descriptores sintéticos.</p>")
    ]),
    teacherBlock(r, "Rúbrica del criterio SBIG01CE6.1", [
      rubric(r, "Rúbrica ilustrativa del criterio SBIG01CE6.1 (descriptores sintéticos)", ["Insuficiente", "Suficiente/Bien", "Notable", "Sobresaliente"], [
        [
          "Paisaje y conservación",
          [
            "Describe el paisaje sin relacionar sus elementos.",
            "Relaciona algunos elementos y nombra un impacto humano.",
            "Explica la fragilidad del paisaje y propone una acción.",
            "Argumenta la fragilidad del paisaje y planifica acciones preventivas."
          ]
        ]
      ])
    ])
  ]
});
const guardianes = (r, assessment) => ({
  title: "Guardianes del patrimonio natural de mi isla",
  cover: [
    "Conocer, proteger y contar lo que nos rodea",
    "Conocimiento del Medio Natural, Social y Cultural · Lengua Castellana y Literatura",
    "3.er ciclo EP",
    "N.º sesiones: 8"
  ],
  justification: [
    text2(r, "<p>El alumnado aprenderá a identificar los elementos del patrimonio natural y cultural de su isla y a defender su conservación. Lo hará a través de la indagación, una salida al entorno y la preparación de una propuesta de conservación que expondrá oralmente, con el fin de comprometerse con el cuidado de su entorno.</p>")
  ],
  blocks: [
    {
      title: "1. Nuestro reto",
      intro: "<p>Contextualización: el ayuntamiento quiere saber qué espacios naturales del municipio, y qué elementos culturales de esos lugares, necesitan protección. Reto: ¿cómo podemos convertirnos en guardianes del patrimonio natural de nuestra isla?</p>",
      pages: [
        {
          title: "Especies protegidas de mi isla",
          teacher: "<p>Forme grupos de cuatro y reparta a cada uno un espacio natural del municipio para la salida.</p>",
          idevices: [
            text2(r, "<p>El lagarto gigante de El Hierro, el lagarto gigante de La Gomera y el pinzón azul de Tenerife son endémicos: solo viven de forma natural en esas islas. Además son especies protegidas, porque figuran en el Catálogo Canario de Especies Protegidas. Busca en el catálogo una especie de tu isla, compara lo que encuentres con otra fuente y prepara una ficha con un dibujo.</p>"),
            verdaderoFalso(r, [
              ["<p>El pinzón azul de Tenerife vive en los pinares.</p>", 1, ""],
              [
                "<p>Endémica y protegida significan lo mismo.</p>",
                0,
                "<p>Endémica es la que solo vive de forma natural en un lugar; protegida, la que ampara una norma.</p>"
              ]
            ])
          ]
        },
        {
          title: "Salida al entorno",
          idevices: [
            text2(r, "<p>En la salida, completa con tu grupo el cuaderno de campo:</p><ol><li>Anota las plantas, los animales y las rocas que observas, sin recogerlos.</li><li>Busca un elemento del patrimonio cultural, como un aljibe, una era, un molino o un muro de piedra seca, y averigua para qué se usaba.</li><li>Señala qué daños ha causado la actividad humana.</li><li>Escribe qué cuidarías primero y por qué.</li></ol>")
          ]
        }
      ]
    },
    {
      title: "2. Nuestra propuesta",
      intro: "<p>Con lo que hemos descubierto, preparamos una propuesta para proteger un espacio natural.</p>",
      pages: [
        {
          title: "Producto final",
          idevices: [
            text2(r, "<p>Producto final: cada grupo redacta una propuesta de conservación de su espacio natural y del patrimonio cultural que hay en él, y la expone oralmente al resto de la clase y a una persona del ayuntamiento.</p><p>Antes de exponer, prepara con tu grupo un guion y ensaya el vocabulario, la voz y los gestos.</p>")
          ]
        }
      ]
    }
  ],
  learned: [
    ...assessment === "none" ? [
      checklist(r, [
        "Sé nombrar tres especies protegidas de mi isla.",
        "He aportado ideas a la propuesta de mi grupo.",
        "He hablado con claridad en la exposición."
      ]),
      text2(r, "<p>¿Qué estrategia te ha ayudado a identificar las especies protegidas? Explica cómo lo has aprendido.</p>")
    ] : [
      text2(r, "<p>Autoevaluación: ¿qué especies protegidas conoces ahora?, ¿qué has aportado a la propuesta de tu grupo?</p><p>Coevaluación de la exposición: valora con tu grupo la claridad y el vocabulario de cada exposición.</p>"),
      text2(r, "<p>Después de la exposición, ¿qué estrategia te ha ayudado a prepararla? ¿Qué cambiarías en tu manera de aprender?</p>")
    ]
  ],
  lomloe: lomloeEs(r, [PC9N06CE5_1, PC9N06CE5_3, PLCL06CE3_1, PC9N06SBI_2_3, PC9N06SBIII_2_5, PLCL06SBII_3_4]),
  approach: [
    text2(r, "<p>Aprendizaje basado en proyectos y trabajo cooperativo: el reto inicial guía la indagación, la salida al entorno y la elaboración del producto final.</p>")
  ],
  resources: "<p>Referencia externa (no incluida en el paquete): Catálogo Canario de Especies Protegidas (Ley 4/2010, de 4 de junio).</p>",
  assessment: assessment === "none" ? undefined : [
    teacherBlock(r, "Evaluación", [
      text2(r, [
        assessment === "idevice" ? "<p>Instrumento: actividad de verdadero o falso de la página «Especies protegidas de mi isla» (PC9N06CE5.1) · Técnica: análisis de producciones · Herramienta: lista de cotejo.</p>" : "<p>Instrumento: cuaderno de campo de la salida (PC9N06CE5.1) · Técnica: análisis de producciones · Herramienta: lista de cotejo.</p>",
        "<p>Instrumento: propuesta de conservación (PC9N06CE5.3) · Técnica: análisis de producciones · Herramienta: rúbrica LOMLOE Canarias del criterio.</p>",
        "<p>Instrumento: exposición oral de la propuesta (PLCL06CE3.1) · Técnica: observación sistemática · Herramienta: rúbrica LOMLOE Canarias del criterio.</p>",
        assessment === "idevice" ? "<p>La autoevaluación y la coevaluación de «¿Qué he aprendido?» informan al alumnado y al profesorado; no se usan para calificar.</p>" : "<p>Las actividades interactivas del recurso son formativas: no se usan para calificar.</p>"
      ].join(""))
    ])
  ]
});
const CASES = [
  {
    id: "valid/minimal",
    seed: 1,
    description: "One page, one block, one text iDevice. The smallest package eXeLearning 4 writes.",
    tags: ["v4", "text"],
    opens: true,
    build: (r) => pkg(one(r, "Minimal project", [text2(r, "<p>Hello, eXeLearning.</p>")]))
  },
  {
    id: "valid/navigation-tree",
    seed: 2,
    description: "Seven pages three levels deep (two units with lessons and an activity), as a flat list linked by odeParentPageId.",
    tags: ["v4", "navigation"],
    opens: true,
    build: (r) => {
      const u1 = page(r, "Unit 1", [block(r, "Intro", [text2(r, "<p>Unit 1</p>")])]);
      const u2 = page(r, "Unit 2", [block(r, "Intro", [text2(r, "<p>Unit 2</p>")])]);
      const l11 = page(r, "Lesson 1.1", [], { parent: u1.id });
      const l12 = page(r, "Lesson 1.2", [], { parent: u1.id });
      const a = page(r, "Activity 1.1.a", [block(r, "Task", [text2(r, "<p>Deepest page</p>")])], { parent: l11.id });
      const l21 = page(r, "Lesson 2.1", [], { parent: u2.id });
      const cover = page(r, "Cover", [block(r, "Welcome", [text2(r, "<p>Start here</p>")])]);
      return pkg(project(r, { pp_title: "Navigation tree" }, [cover, u1, l11, a, l12, u2, l21]));
    }
  },
  {
    id: "valid/metadata-full",
    seed: 3,
    description: "Every standard odeProperties key, the legacy unprefixed ones, and non-ASCII values (Spanish, Greek, Arabic, emoji).",
    tags: ["v4", "metadata", "unicode"],
    opens: true,
    build: (r) => pkg(one(r, "Ciencias Naturales — 1.º ESO", [text2(r, "<p>Ἀρχιμήδης · العربية · \uD83C\uDF0B</p>")], {
      pp_subtitle: "Unidad 3: El ciclo del agua",
      pp_author: "Área de Tecnología Educativa",
      pp_description: "Recurso educativo abierto con actividades interactivas & evaluación.",
      pp_lang: "es",
      pp_license: "creative commons: attribution - share alike 4.0",
      pp_licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      pp_keywords: "agua, ciclo, ciencias",
      pp_category: "Natural sciences",
      pp_theme: "base",
      pp_exelearning_version: "4.0.6",
      pp_addExeLink: "true",
      pp_addPagination: "true",
      pp_addSearchBox: "false",
      pp_addAccessibilityToolbar: "true",
      pp_addMathJax: "false",
      pp_globalFont: "default",
      pp_extraHeadContent: '<meta name="robots" content="noindex">',
      exportSource: "true",
      footer: '<p>© 2026 <a href="https://example.org">Example</a></p>'
    }))
  },
  {
    id: "valid/quiz-trueorfalse",
    seed: 4,
    description: "A true/false game: questions, solutions and feedback live in jsonProperties (pattern 1).",
    tags: ["v4", "idevice:trueorfalse", "assessment"],
    opens: true,
    build: (r) => pkg(one(r, "True or false", [
      trueOrFalse(r, [
        ["<p>Water boils at 100 °C at sea level.</p>", 1, "<p>Correct: at 1 atm.</p>"],
        ["<p>The Sun orbits the Earth.</p>", 0, "<p>It is the other way round.</p>"],
        ["<p>Teide is the highest peak in Spain.</p>", 1, ""],
        ["<p>2 &lt; 1</p>", 0, ""]
      ])
    ]))
  },
  {
    id: "valid/game-flipcards",
    seed: 5,
    description: "Flip cards stored as plain JSON in a hidden DataGame div, with image link anchors (pattern 2).",
    tags: ["v4", "idevice:flipcards", "datagame", "resources"],
    opens: true,
    build: (r) => pkg(one(r, "Flip cards", [
      flipcards(r, [
        ["H<sub>2</sub>O", "Water", "water.png"],
        ["NaCl", "Salt"],
        ["CO<sub>2</sub>", "Carbon dioxide", "co2.png"]
      ])
    ]), { "content/resources/water.png": png([30, 120, 220]), "content/resources/co2.png": png([90, 90, 90]) })
  },
  {
    id: "valid/game-quext-encrypted",
    seed: 6,
    description: "Quick questions whose questions and answers are XOR-obfuscated in the DataGame div; a plain-text scan cannot see them.",
    tags: ["v4", "idevice:quick-questions", "datagame", "encrypted", "assessment"],
    opens: true,
    build: (r) => pkg(one(r, "Quick questions", [
      quext(r, [
        ["Which planet is known as the red planet?", ["Venus", "Mars", "Jupiter", "Mercury"], 1],
        ["¿Cuántos lados tiene un hexágono?", ["5", "6", "8", "10"], 1]
      ])
    ]))
  },
  {
    id: "valid/interactive-video",
    seed: 7,
    description: "Interactive video: slides as JSON embedded in htmlView, an image slide that references a resource (pattern 3).",
    tags: ["v4", "idevice:interactive-video", "resources"],
    opens: true,
    build: (r) => pkg(one(r, "Interactive video", [interactiveVideo(r, "slide-0.png")]), {
      "content/resources/slide-0.png": png([250, 200, 0], 32, 18)
    })
  },
  {
    id: "valid/resources-mixed",
    seed: 8,
    description: "PNG, SVG, PDF and WAV resources referenced from img, a, audio and from JSON-escaped HTML in jsonProperties, in subfolders.",
    tags: ["v4", "resources", "media"],
    opens: true,
    build: (r) => {
      const html = [
        `<p><img src="${R}images/photo.png" alt="Photo" width="16" height="16" /></p>`,
        `<p><img src="${R}images/diagram.svg" alt="Diagram" /></p>`,
        `<p><a href="${R}docs/worksheet.pdf">Worksheet (PDF)</a></p>`,
        `<p><audio controls="controls" src="${R}audio/tone.wav"></audio></p>`
      ].join(`
`);
      return pkg(one(r, "Mixed resources", [text2(r, html)]), {
        "content/resources/images/photo.png": png([200, 60, 60]),
        "content/resources/images/diagram.svg": svg("Diagram"),
        "content/resources/docs/worksheet.pdf": pdf("Worksheet: the water cycle"),
        "content/resources/audio/tone.wav": wav(0.25, 440)
      });
    }
  },
  {
    id: "valid/visibility",
    seed: 9,
    description: "A hidden page, a teacher-only block, a minimized block and an invisible iDevice: properties a transformation must keep.",
    tags: ["v4", "properties"],
    opens: true,
    build: (r) => pkg(project(r, { pp_title: "Visibility" }, [
      page(r, "Visible page", [
        block(r, "Teacher notes", [text2(r, "<p>Answers: 1b, 2a.</p>")], { teacherOnly: "true" }),
        block(r, "Collapsed", [text2(r, "<p>Open me</p>")], { minimized: "true" }),
        block(r, "Mixed", [text2(r, "<p>Shown</p>"), text2(r, "<p>Hidden</p>", { visibility: "false" })])
      ]),
      page(r, "Hidden page", [block(r, "Draft", [text2(r, "<p>Work in progress</p>")])], {
        props: { visibility: "false" }
      })
    ]))
  },
  {
    id: "valid/v3-entity-escaped",
    seed: 10,
    description: "An eXeLearning 3.0-era package: bare <ode> on one line, htmlView and jsonProperties entity-escaped instead of CDATA.",
    tags: ["v3", "text"],
    opens: true,
    build: (r) => {
      const p = project(r, { pp_title: "Legacy 3.0 project", pp_lang: "es" }, [
        page(r, "Inicio", [
          block(r, "Texto", [text2(r, "<p>Un «texto» con <strong>marcas</strong> y símbolos.</p>")])
        ])
      ], "v3");
      return {
        bytes: zip({ "content.xml": contentXml(p), "index.html": `<!doctype html><title>Legacy</title>
` }),
        project: p
      };
    }
  },
  {
    id: "valid/quiz-trueorfalse-instructions",
    seed: 11,
    description: "A true/false game as the editor saves it: the instructions are the only text in htmlView; questions and solutions are only in jsonProperties.",
    tags: ["v4", "idevice:trueorfalse", "assessment"],
    opens: true,
    build: (r) => pkg(one(r, "True or false with instructions", [
      trueOrFalse(r, [
        ["<p>The Earth is the third planet from the Sun.</p>", 1, "<p>After Mercury and Venus.</p>"],
        ["<p>Sound travels faster than light.</p>", 0, ""]
      ], "<p>Decide whether each sentence is true or false.</p>")
    ]))
  },
  {
    id: "valid/video",
    seed: 12,
    description: "A local MP4 (H.264 and AAC, encoded wastefully on purpose) with a poster image, in a text iDevice.",
    tags: ["v4", "resources", "media", "video"],
    opens: true,
    build: (r) => pkg(one(r, "Video", [
      text2(r, `<p><video width="426" height="240" controls="controls" poster="${R}poster.png"><source src="${R}clip.mp4" type="video/mp4" /></video></p>`)
    ]), { "content/resources/clip.mp4": CLIP(), "content/resources/poster.png": png([20, 30, 70], 426, 240) })
  },
  {
    id: "valid/preview-isolation",
    seed: 17,
    description: "Signal Studio, three graded lessons with theme and text scripts, local video and audio, and YouTube.",
    tags: [
      "v4",
      "idevice:text",
      "idevice:form",
      "idevice:trueorfalse",
      "idevice:scrambled-list",
      "grading",
      "resources",
      "video",
      "audio",
      "youtube",
      "theme",
      "scripts"
    ],
    opens: true,
    build: (r) => {
      const theme = "corpus-preview";
      const scoring = { isScorm: 1, weighted: 100, repeatActivity: true, textButtonScorm: "Check answers", time: 0 };
      const msgs = {
        msgYouScore: "Your score",
        msgYouLastScore: "Last score",
        msgScoreScorm: "Practice mode. Scores are saved in a graded activity.",
        msgSaveAuto: "Scores are saved automatically.",
        msgPlaySeveralTimes: "You can try again."
      };
      const form = newId(r, "idevice");
      const frames = idevice2(form, "form", "", JSON.stringify({
        ...scoring,
        id: form,
        ideviceId: form,
        passRate: 5,
        addBtnAnswers: true,
        msgs,
        eXeFormInstructions: "<p>Choose one answer.</p>",
        questionsData: [
          {
            activityType: "selection",
            selectionType: "single",
            baseText: "<p>How many frames make up the entire two-second clip?</p>",
            answers: [
              [false, "25 frames"],
              [true, "50 frames"],
              [false, "100 frames"]
            ]
          }
        ]
      }));
      const pitch = trueOrFalse(r, [
        ["The 880 Hz tone vibrates twice as fast as the 440 Hz tone.", 1, "880 is twice 440."],
        [
          "Doubling the frequency doubles the volume.",
          0,
          "Frequency changes pitch. The volume control changes level."
        ]
      ], "<p>Decide whether each statement is true or false.</p>");
      pitch.json = JSON.stringify({
        ...JSON.parse(pitch.json),
        ...scoring,
        isTest: true,
        eXeIdeviceTextAfter: "",
        msgs: {
          ...msgs,
          msgTrue: "True",
          msgFalse: "False",
          msgOk: "Correct",
          msgKO: "Incorrect",
          msgSuggestion: "Hint",
          msgCheck: "Check",
          msgStartGame: "Start",
          msgReboot: "Try again",
          msgTime: "Time per question",
          msgShow: "Show",
          msgHide: "Hide",
          msgNext: "Next",
          msgPrevious: "Previous"
        }
      });
      const list = newId(r, "idevice");
      const instructions = "<p>Put the steps in order, from a blank project to an offline screening.</p>";
      const options = [
        "Record a clip",
        "Import the recording into the project",
        "Export the project with its media",
        "Disconnect and play the exported copy"
      ];
      const buttonText = "Check order";
      const rightText = "Ready for the screening!";
      const wrongText = "Compare your sequence with the correct order.";
      const screening = idevice2(list, "scrambled-list", `<div class="exe-sortableList" id="sl${list}" scorm="false">
          <div class="game-evaluation-ids js-hidden" data-id="${list}" data-evaluationid=""></div>
          <div class="exe-sortableList-instructions">${instructions}</div>
          <ul class="exe-sortableList-list">${options.map((s, i) => `<li data-orig-index="${i}">${s}</li>`).join("")}</ul>
          <div style="display:none"><p class="exe-sortableList-buttonText">${buttonText}</p>
          <p class="exe-sortableList-rightText">${rightText}</p><p class="exe-sortableList-wrongText">${wrongText}</p></div>
          <div class="exe-scorm-message"></div></div>`, JSON.stringify({
        ...scoring,
        msgs,
        id: list,
        ideviceId: list,
        typeGame: "ScrambledList",
        instructions,
        options,
        buttonText,
        rightText,
        wrongText,
        attemptsNumber: 1,
        showSolutions: true
      }));
      const status = '<div class="studio-status"><span id="text-status">Text script inactive</span> <span id="theme-status">Theme script inactive</span></div>' + '<script>{const t = document.getElementById("text-status"); t.textContent = "Text script active"; t.classList.add("running");}</script>';
      const lesson = (title, label, headline, intro, media, task, activity) => page(r, title, [
        block(r, "", [
          text2(r, `<section class="studio">
            <div class="studio-copy"><p class="studio-label">${label}</p><h2>${headline}</h2><p>${intro}</p></div>
            <figure>${media}</figure></section>${status}`)
        ], { allowToggle: "false" }),
        block(r, task, [activity], { allowToggle: "false" })
      ]);
      const tone = (hz, wave) => `<div class="studio-tone"><strong>${hz} Hz</strong>
        <svg aria-hidden="true" width="240" height="44" viewBox="0 0 240 44"><path d="M0 22${wave}" fill="none" stroke="currentColor" stroke-width="3"/></svg>
        <audio controls="controls" aria-label="${hz} Hz tone" src="${R}${hz}.wav"></audio></div>`;
      const p = project(r, { pp_title: "Signal Studio", pp_theme: theme, pp_addPagination: "true" }, [
        lesson("Motion", "01 / 03 &nbsp; • &nbsp; Motion", "Frame by frame", "Play the test pattern, then pause it. Each still image is a <strong>frame</strong>. This clip runs at <strong>25 frames per second</strong> for exactly two seconds.", `<video controls="controls" playsinline="playsinline" width="426" height="240" poster="${R}studio.svg" aria-label="Moving colour bars and a steady tone" src="${R}clip.mp4"></video>
          <figcaption>Local MP4 &nbsp; / &nbsp; 00:02 &nbsp; / &nbsp; 25 fps</figcaption>`, "Count the frames", frames),
        lesson("Sound", "02 / 03 &nbsp; • &nbsp; Sound", "Hear the difference", "Start at low volume. Play the tones in turn. Frequency counts vibrations per second in <strong>hertz (Hz)</strong>. More vibrations give a higher pitch, even at the same volume.", tone(440, "q30 -40 60 0t60 0t60 0t60 0") + tone(880, "q15 -40 30 0t30 0t30 0t30 0t30 0t30 0t30 0t30 0") + "<figcaption>Local WAV &nbsp; / &nbsp; Low and high pitch</figcaption>", "Test your ear", pitch),
        lesson("Streaming", "03 / 03 &nbsp; • &nbsp; Streaming", "Take it offline", "The test pattern travels with this project. The film on this page streams from <strong>YouTube</strong>. For an offline screening, include your own recording in the export and test it without a connection.", '<iframe title="Big Buck Bunny" loading="lazy" width="426" height="240" src="https://www.youtube.com/embed/aqz-KE-bpKQ" allowfullscreen="allowfullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>' + '<figcaption><a href="https://www.youtube.com/watch?v=aqz-KE-bpKQ" target="_blank" rel="noopener">Big Buck Bunny</a> &nbsp; / &nbsp; Blender Foundation &nbsp; / &nbsp; Online</figcaption>', "Plan a screening", screening)
      ]);
      p.theme = theme;
      return pkg(p, {
        ...player("studio"),
        "content/resources/clip.mp4": CLIP(),
        "content/resources/studio.svg": readFileSync(new URL("../assets/studio-poster.svg", import.meta.url), "utf8"),
        "content/resources/440.wav": wav(1.5, 440),
        "content/resources/880.wav": wav(1.5, 880),
        "theme/config.xml": `<theme><name>${theme}</name><title>Signal Studio</title><version>1.0</version></theme>`,
        "theme/style.css": readFileSync(new URL("../assets/studio.css", import.meta.url), "utf8"),
        "theme/style.js": 'document.addEventListener("DOMContentLoaded", () => { const marker = document.getElementById("theme-status"); if (marker) { marker.textContent = "Theme script active"; marker.classList.add("running"); } });'
      });
    }
  },
  {
    id: "valid/script-isolation",
    seed: 22,
    description: "A read-only probe of what a package can reach on the platform that shows it, and six ways a package can run a script.",
    tags: ["v4", "idevice:text", "resources", "scripts", "isolation"],
    opens: true,
    build: (r) => {
      const checks = [
        ["origin", "An origin of its own (not an opaque one)"],
        ["parent", "The page that embeds it"],
        ["top", "The outermost page"],
        ["cookies", "Cookies"],
        ["storage", "Local storage"],
        ["scorm", "A SCORM API"]
      ];
      const ways = [
        ["inline", "A script inside a Text iDevice"],
        ["file", "A script file of the package"],
        ["handler", "An event handler attribute"],
        ["head", "The custom code of the project (head)"],
        ["svg", "An SVG file with a script"],
        ["html", "An HTML file of the package in a frame"]
      ];
      const rows = (attribute, items, initial) => items.map(([id, label]) => `<tr><th scope="row">${label}</th><td ${attribute}="${id}">${initial}</td></tr>`).join("");
      const ran = (way) => `parent.postMessage({ scriptWay: "${way}" }, "*");`;
      const listen = 'addEventListener("message", (e) => { const cell = document.querySelector(`[data-way="${CSS.escape(e.data?.scriptWay ?? "")}"]`); if (cell) cell.textContent = "ran"; });';
      const here = (way) => `postMessage({ scriptWay: "${way}" }, "*");`;
      const probe = readFileSync(new URL("../assets/isolation-probe.js", import.meta.url), "utf8");
      return pkg(project(r, {
        pp_title: "Isolation probe",
        pp_addPagination: "true",
        pp_extraHeadContent: `<script>${listen} addEventListener("DOMContentLoaded", () => { ${here("head")} });</script>`
      }, [
        page(r, "What this content can reach", [
          block(r, "Result", [
            text2(r, [
              "<p>Open this package from the platform you want to test. The probe only looks: it shows no values, sends nothing and changes nothing.</p>",
              '<p><strong id="isolation-verdict">The probe did not run.</strong></p>',
              `<table id="isolation-probe" class="exe-table" data-verdict="not run"><tbody>${rows("data-check", checks, "not checked")}</tbody></table>`,
              "<p>A platform that isolates packages blocks all six. A SCORM player has to share its API, so there the last one is expected to be reachable, and usually the others too.</p>",
              `<script>${probe}</script>`
            ].join(`
`))
          ])
        ]),
        page(r, "Ways to run a script", [
          block(r, "Six ways in", [
            text2(r, [
              "<p>Each row changes to “ran” when its script runs. An editor should run none of them. A preview or a published page may run them all, as long as the first page says “Isolated”.</p>",
              `<table class="exe-table"><tbody>${rows("data-way", ways, "did not run")}</tbody></table>`,
              `<script>${here("inline")}</script>`,
              `<script src="${R}way-file.js"></script>`,
              `<p><img src="data:," alt="" width="1" height="1" onerror='${here("handler")}' /></p>`,
              `<p><object type="image/svg+xml" data="${R}way.svg" width="240" height="40">SVG file</object></p>`,
              `<p><iframe title="HTML file of the package" src="${R}way.html" width="240" height="60"></iframe></p>`
            ].join(`
`))
          ])
        ])
      ]), {
        ...player("script-isolation"),
        "content/resources/way-file.js": here("file"),
        "content/resources/way.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="40"><text x="8" y="26">SVG file</text><script>${ran("svg")}</script></svg>`,
        "content/resources/way.html": `<!doctype html><html lang="en"><title>HTML file</title><p>HTML file</p><script>${ran("html")}</script></html>`
      });
    }
  },
  {
    id: "valid/all-idevices",
    seed: 23,
    description: "Every iDevice of eXeLearning 4.0.6 (51 types), one per page, as its editor saved it. The 35 that can be graded report to SCORM with the same weight and count in the progress report.",
    tags: ["v4", "all-idevices", "resources", "assessment", "json", "scorm", "video", "audio"],
    opens: true,
    build: (r) => {
      const asset = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
      const groups = JSON.parse(asset("all-idevices.json").toString());
      const intro = {
        "Information and presentation": "Pages to read, watch and look at from every side. Only the map gives a score.",
        "Assessment and tracking": "Questions of every kind. The checklist and the progress report show how you are doing; the rest give a score.",
        "Interactive activities": "Sort, match, drag and complete. Every page gives a score.",
        Games: "The same weather words, now as games. Every page gives a score.",
        Science: "Molecules, circuits and numbers behind the weather. Every page gives a score."
      };
      const pages = [
        page(r, "Weather lab", [
          block(r, "Welcome", [
            text2(r, "<p>This package has one page for each iDevice of eXeLearning, all about the weather. Export it to SCORM, or open it in a learning platform, to see which activities report a score.</p>")
          ])
        ])
      ];
      for (const [name, idevices] of Object.entries(groups)) {
        const group = page(r, name, [block(r, "In this section", [text2(r, `<p>${intro[name]}</p>`)])]);
        pages.push(group);
        for (const s of idevices)
          pages.push(page(r, s.title, [block(r, s.title, [saved(r, s)])], { parent: group.id }));
      }
      const weather = ["cloud", "day", "fog", "night", "panorama", "rain", "rainbow", "snow", "storm", "sun", "wind"];
      return pkg(project(r, {
        pp_title: "Weather lab",
        pp_author: "elpx-test-corpus",
        pp_description: "One page for each iDevice of eXeLearning 4.0.6.",
        pp_license: "creative commons: attribution - share alike 4.0",
        pp_licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
        pp_addPagination: "true"
      }, pages), {
        ...player("all-idevices"),
        ...Object.fromEntries(weather.map((n) => [`content/resources/${n}.svg`, asset(`weather/${n}.svg`)])),
        "content/resources/raindrop.glb": asset("weather/raindrop.glb"),
        "content/resources/clip.mp4": CLIP(),
        "content/resources/tone.wav": wav(0.5, 440),
        "content/resources/weather.pdf": pdf("Weather lab: worksheet")
      });
    }
  },
  {
    id: "valid/small-export",
    seed: 304,
    description: "A small course with all that eXeLearning exports: three pages, theme, libraries and thumbnail. Two graded activities, a true or false and a guess game, on a page each.",
    tags: ["v4", "idevice:text", "idevice:trueorfalse", "idevice:guess", "export", "resources", "assessment", "scorm"],
    opens: true,
    build: (r) => {
      const asset = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
      const welcome = page(r, "Rain and rainbows", [
        block(r, "Before you start", [
          text2(r, `<p>After the rain, look for the rainbow on the side away from the sun. Then try the two activities.</p><p><img src="${R}rainbow.svg" alt="A rainbow in the sky" width="160" height="160"></p>`)
        ])
      ]);
      const activity = (title, type) => page(r, title, [block(r, title, [saved(r, savedIdevice(type))])], { parent: welcome.id });
      return pkg(project(r, {
        pp_title: "Rain and rainbows",
        pp_author: "elpx-test-corpus",
        pp_description: "A short course with two graded activities.",
        pp_license: "creative commons: attribution - share alike 4.0",
        pp_licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
        pp_addPagination: "true"
      }, [welcome, activity("True or false", "trueorfalse"), activity("Guess the word", "guess")]), {
        ...player("small-export"),
        "screenshot.png": png([110, 170, 220], 1280, 720),
        "content/resources/rainbow.svg": asset("weather/rainbow.svg"),
        "content/resources/storm.svg": asset("weather/storm.svg")
      });
    }
  },
  {
    id: "valid/graded-idevices",
    seed: 305,
    description: "The 35 iDevices of eXeLearning 4.0.6 that can give a score, one per page, as in `valid/all-idevices` but without theme or libraries. The option to save the score is in six places: jsonProperties, game data in plain JSON, obfuscated or only escaped (the rubric), a script of the page (interactive video) and a class (GeoGebra).",
    tags: ["v4", "resources", "assessment", "json", "scorm", "video", "audio"],
    opens: true,
    build: (r) => {
      const asset = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
      const all = asset("all-idevices.json").toString().replaceAll("clip.mp4", "clip.webm");
      const graded = Object.values(JSON.parse(all)).flat().filter((s) => /isScorm(?:\\*"|%22)(?::|%3A)[12]|auto-geogebra-scorm/.test(JSON.stringify(s)));
      const weather = ["cloud", "day", "fog", "night", "rain", "rainbow", "snow", "storm", "sun", "wind"];
      return pkg(project(r, { pp_title: "Graded activities", pp_author: "elpx-test-corpus" }, graded.map((s) => page(r, s.title, [block(r, s.title, [saved(r, s)])]))), {
        ...Object.fromEntries(weather.map((n) => [`content/resources/${n}.svg`, asset(`weather/${n}.svg`)])),
        "content/resources/clip.webm": CLIP_WEBM(),
        "content/resources/tone.wav": wav(0.5, 440)
      });
    }
  },
  {
    id: "valid/lomloe-es-cn",
    seed: 13,
    description: "A curriculum declaration with the lomloe iDevice (Canary Islands dataset, 1.º ESO Biología y Geología): one criterio and two saberes, beside the activity they describe.",
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "El método científico", [
      lomloe(r, [SBIG01CE1_1, SBIG01SBI_1, SBIG01SBI_2]),
      text2(r, "<p>Formula una pregunta sobre las plantas de tu barrio y diseña cómo comprobarla.</p>")
    ], { pp_lang: "es" }))
  },
  {
    id: "valid/lomloe-interdisciplinary",
    seed: 14,
    description: "An interdisciplinary declaration: criterios of two materias of 1.º ESO (Biología y Geología, Matemáticas) in one lomloe iDevice, one of them marked partial.",
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "Datos de un ecosistema", [lomloe(r, [SBIG01CE1_1, { ...SMAT01CE1_1, partial: true }])], {
      pp_lang: "es"
    }))
  },
  {
    id: "valid/lomloe-teacher-only",
    seed: 15,
    description: "The curriculum declaration in a teacher-only block: learners do not see it, tools must keep it.",
    tags: ["v4", "idevice:lomloe", "curriculum", "properties"],
    opens: true,
    build: (r) => pkg(project(r, { pp_title: "Fundamentación para el docente", pp_lang: "es" }, [
      page(r, "Inicio", [
        block(r, "Actividad", [text2(r, "<p>Busca información sobre un volcán de Canarias.</p>")]),
        block(r, "Fundamentación curricular", [lomloe(r, [SBIG01CE1_1, SBIG01SBI_2])], { teacherOnly: "true" })
      ])
    ]))
  },
  {
    id: "valid/lomloe-with-quiz",
    seed: 16,
    description: 'A small learning situation: the curriculum declaration on its own "Fundamentación curricular" page, sibling of the pages with the task and with a visible true/false quiz.',
    tags: ["v4", "idevice:lomloe", "idevice:trueorfalse", "curriculum", "assessment"],
    opens: true,
    build: (r) => pkg(project(r, { pp_title: "Volcanes de Canarias", pp_lang: "es" }, [
      page(r, "Situación de aprendizaje", [
        block(r, "Reto", [
          text2(r, "<p>¿Por qué hay volcanes en Canarias? Busca datos y explícalo a tu grupo.</p>")
        ])
      ]),
      page(r, "Comprueba lo aprendido", [
        block(r, "Cuestionario", [
          trueOrFalse(r, [
            ["<p>El Teide es un volcán.</p>", 1, ""],
            [
              "<p>Todas las islas Canarias tienen la misma edad.</p>",
              0,
              "<p>Las occidentales son más jóvenes.</p>"
            ]
          ])
        ])
      ]),
      page(r, "Fundamentación curricular", [block(r, "Fundamentación curricular", [lomloe(r, [SBIG01CE1_1])])])
    ]))
  },
  {
    id: "valid/oa-sin-evaluacion",
    seed: 21,
    description: "A learning object (OA) on the official template, 6.º Primaria: one criterio, information and interactive activities with feedback, and a reflection on the learning strategies; no assessment and no grading. PC9N06CE5.2 has the wording of eXeLearning’s dataset, not the official one.",
    tags: ["v4", "idevice:lomloe", "idevice:trueorfalse", "curriculum", "curriculum-drift", "template", "oa"],
    opens: true,
    build: (r) => pkg(propuesta(r, islas(r)))
  },
  {
    id: "valid/oa-con-evaluacion",
    seed: 18,
    description: "A learning object that includes assessment, 1.º ESO: interactive activities, «¿Qué he aprendido?» with a reflection on how the learning happened and, in the teacher guide, a single instrument done outside the resource (a field notebook) with its technique and its tool (the criterio rubric, in teacher mode, with no numeric marks). The competencia SBIGC6 has the wording of eXeLearning’s dataset, cut short, not the official one.",
    tags: [
      "v4",
      "idevice:lomloe",
      "idevice:trueorfalse",
      "curriculum",
      "curriculum-drift",
      "template",
      "oa",
      "assessment"
    ],
    opens: true,
    build: (r) => pkg(propuesta(r, paisajes(r)))
  },
  {
    id: "valid/sa-instrumentos-idevice",
    seed: 19,
    description: "A cross-curricular learning situation (SA), 6.º Primaria: context, challenge and final product; the guide uses an iDevice of the resource as the instrument of one criterio, the other two are done outside it; self- and peer assessment that are not instruments, with a reflection on the strategies used. `valid` is about the package: whether a two-question quiz is enough evidence for that criterio is for a teacher to review. PC9N06CE5.1, PC9N06CE5.3, PC9N06SBI.2.3 and PLCL06SBII.3.4 have the wording of eXeLearning’s dataset, not the official one.",
    tags: [
      "v4",
      "idevice:lomloe",
      "idevice:trueorfalse",
      "curriculum",
      "curriculum-drift",
      "template",
      "sa",
      "assessment"
    ],
    opens: true,
    build: (r) => pkg(propuesta(r, guardianes(r, "idevice")))
  },
  {
    id: "valid/sa-instrumentos-fuera",
    seed: 20,
    description: "The same learning situation, with the same curriculum wording, and every instrument done outside the resource, with a reflection on the learning strategies: the iDevices are only formative.",
    tags: [
      "v4",
      "idevice:lomloe",
      "idevice:trueorfalse",
      "curriculum",
      "curriculum-drift",
      "template",
      "sa",
      "assessment"
    ],
    opens: true,
    build: (r) => pkg(propuesta(r, guardianes(r, "outside")))
  },
  {
    id: "valid/seeded-small",
    seed: 101,
    description: "Seeded random course: 8 pages, depth ≤ 2.",
    tags: ["v4", "seeded", "resources"],
    opens: true,
    build: (r) => seeded(r, 8, 2)
  },
  {
    id: "valid/seeded-medium",
    seed: 202,
    description: "Seeded random course: 40 pages, depth ≤ 4.",
    tags: ["v4", "seeded", "resources"],
    opens: true,
    build: (r) => seeded(r, 40, 4)
  },
  {
    id: "valid/seeded-large",
    seed: 303,
    description: "Seeded random course: 200 pages, depth ≤ 6. For performance and scale.",
    tags: ["v4", "seeded", "resources", "large"],
    opens: true,
    build: (r) => seeded(r, 200, 6)
  },
  {
    id: "valid/resources-with-spaces",
    seed: 24,
    description: "Resource names and folders with literal spaces in htmlView and JSON-escaped HTML, as eXeLearning exports them.",
    tags: ["v4", "resources", "filenames", "references"],
    opens: true,
    build: (r) => pkg(one(r, "Resources with spaces", [
      text2(r, `<p><img src="${R}google drive/open with.png" alt="Open with" width="16" height="16" /></p>`)
    ]), { "content/resources/google drive/open with.png": png([100, 160, 220]) })
  },
  {
    id: "valid/latex-prerendered",
    seed: 25,
    description: "Formulas in every notation eXeLearning renders (\\(…\\), \\[…\\], $$…$$, a numbered equation and its reference, a matrix, chemistry), beside prices and code that are not formulas. Without MathJax: the export draws them as SVG.",
    tags: ["v4", "latex", "theme:zen"],
    opens: true,
    build: (r) => pkg(formulas(r, "Formulas without MathJax", false))
  },
  {
    id: "valid/latex-mathjax",
    seed: 26,
    description: "The content of valid/latex-prerendered with pp_addMathJax on: the export ships MathJax and keeps the source of the formulas.",
    tags: ["v4", "latex", "mathjax", "theme:zen"],
    opens: true,
    build: (r) => pkg(formulas(r, "Formulas with MathJax", true))
  },
  {
    id: "valid/latex-in-idevices",
    seed: 27,
    description: "Formulas where a scan of htmlView misses them: in the JSON of a true/false game, in the DataGame of flip cards and XOR-obfuscated in quick questions.",
    tags: [
      "v4",
      "latex",
      "json",
      "datagame",
      "encrypted",
      "assessment",
      "idevice:trueorfalse",
      "idevice:flipcards",
      "idevice:quick-questions",
      "theme:nova"
    ],
    opens: true,
    build: (r) => pkg(styled(one(r, "Formulas in games", [
      savedGame(r, "trueorfalse", [
        {
          question: String.raw`<p>\(\sqrt{16} = 4\)</p>`,
          solution: 1,
          feedback: String.raw`<p>Because \(4^2 = 16\).</p>`,
          suggestion: ""
        }
      ]),
      savedGame(r, "flipcards", [
        [String.raw`\(\frac{1}{2}\)`, "0.5"],
        [String.raw`\(2^{10}\)`, "1024"]
      ].map(([eText, eTextBk]) => ({ url: "", alt: "", eText, eTextBk }))),
      savedGame(r, "quick-questions", [
        {
          type: 0,
          url: "",
          alt: "",
          quextion: String.raw`How much is \(\sum_{i=1}^{4} i\)?`,
          options: [String.raw`\(10\)`, String.raw`\(8\)`, "4", "5"],
          solution: 0
        }
      ])
    ]), "nova"))
  },
  {
    id: "valid/mathml-native",
    seed: 28,
    description: "Formulas written in MathML, not in LaTeX, inline and as a block.",
    tags: ["v4", "mathml", "theme:intef"],
    opens: true,
    build: (r) => {
      const ns = 'xmlns="http://www.w3.org/1998/Math/MathML"';
      return pkg(styled(one(r, "MathML", [
        text2(r, `<p>Half is <math ${ns}><mfrac><mn>1</mn><mn>2</mn></mfrac></math>.</p>
<p><math ${ns} display="block"><mrow><msup><mi>a</mi><mn>2</mn></msup><mo>+</mo><msup><mi>b</mi><mn>2</mn></msup><mo>=</mo><msup><mi>c</mi><mn>2</mn></msup></mrow></math></p>`)
      ]), "intef"));
    }
  },
  {
    id: "valid/mermaid",
    seed: 29,
    description: 'Mermaid diagrams as the editor saves them, in <pre class="mermaid">: a flowchart with accents and a long label, a sequence, a pie chart and a node with a $$ formula (exelearning#2475). Their arrows are HTML entities.',
    tags: ["v4", "mermaid", "latex", "theme:neo"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Diagrams", [
      text2(r, [
        `flowchart TD
  A[Evaporación] --> B{¿Hace frío?}
  B -->|Sí| C["El vapor se condensa y forma nubes de gotas muy pequeñas"]
  B -->|No| A`,
        `sequenceDiagram
  Learner->>Browser: Opens the lesson
  Browser-->>Learner: Shows the diagram`,
        `pie title Water on Earth
  "Salt" : 97
  "Fresh" : 3`,
        String.raw`flowchart LR${`
`}  A["$$x = \frac{a}{b}$$"] --> B[Result]`
      ].map((code) => `<pre class="mermaid">${code.replace(/&/g, "&amp;").replace(/>/g, "&gt;")}</pre>`).join(`
`))
    ]), "neo"))
  },
  {
    id: "valid/video-webm-subtitles",
    seed: 30,
    description: "A local WebM (VP9 and Opus) with the MP4 as its alternative source and WebVTT subtitles in a track element.",
    tags: ["v4", "resources", "media", "video", "subtitles", "theme:kids"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Video with subtitles", [
      text2(r, `<p><video width="320" height="180" controls="controls"><source src="${R}video/clip.webm" type="video/webm" /><source src="${R}video/clip.mp4" type="video/mp4" /><track label="Subtitles" kind="subtitles" src="${R}video/clip.vtt" /></video></p>`)
    ]), "kids"), {
      "content/resources/video/clip.webm": CLIP_WEBM(),
      "content/resources/video/clip.mp4": CLIP(),
      "content/resources/video/clip.vtt": VTT
    })
  },
  {
    id: "valid/pdf-embedded",
    seed: 31,
    description: "Local PDFs shown in the page and offered as a download: in embed, as the editor inserts them, in an iframe, in an iframe with a #page fragment, in object with a fallback link, and in a link with the download attribute.",
    tags: ["v4", "resources", "pdf", "references", "theme:cedec"],
    opens: true,
    build: (r) => pkg(styled(one(r, "PDF documents", [
      text2(r, [
        `<p><embed src="${R}docs/map.pdf" type="application/pdf" width="600" height="300" /></p>`,
        `<p><iframe title="Guide" src="${R}docs/guide.pdf" width="600" height="300"></iframe></p>`,
        `<p><iframe title="Guide, page 1" src="${R}docs/guide.pdf#page=1" width="600" height="300"></iframe></p>`,
        `<p><object data="${R}docs/timetable.pdf" type="application/pdf" width="600" height="300"><a href="${R}docs/timetable.pdf">Timetable (PDF)</a></object></p>`,
        `<p><a href="${R}docs/worksheet.pdf" download="Worksheet.pdf">Download the worksheet (PDF)</a></p>`
      ].join(`
`))
    ]), "cedec"), Object.fromEntries(["map", "guide", "timetable", "worksheet"].map((n) => [`content/resources/docs/${n}.pdf`, pdf(`The ${n}`)])))
  },
  {
    id: "valid/downloads",
    seed: 32,
    description: "The attachments iDevice with the kinds of file teachers attach: docx, ods, csv, pdf, ggb, zip and an .elpx, which is a file to download and not the package to open. Several are ZIPs, and one has its own content.xml.",
    tags: ["v4", "idevice:file-attachment", "resources", "downloads", "zip", "theme:educablue"],
    opens: true,
    build: (r) => {
      const files = DOWNLOADS(r);
      return pkg(styled(one(r, "Files to download", [
        attachments(r, "<p>Everything you need to measure shadows.</p>", files),
        text2(r, `<p>You can also get the <a href="${R}measures.csv">table as text</a>.</p>`)
      ]), "educablue"), Object.fromEntries(files.map(([name, , , bytes]) => [`content/resources/${name}`, bytes])));
    }
  },
  {
    id: "valid/internal-links",
    seed: 33,
    description: "Links inside the project: to another page (exe-node:), to an anchor of the same page, to an e-mail address, and the link that downloads the source of the project (exe-package:elp).",
    tags: ["v4", "links", "navigation", "idevice:download-source-file", "theme:etwinning"],
    opens: true,
    build: (r) => {
      const second = page(r, "The harbour", [
        block(r, "Text", [text2(r, '<p id="boats">Boats come back at noon.</p><p><a href="#boats">Up</a></p>')])
      ]);
      return pkg(styled(project(r, { pp_title: "Internal links" }, [
        page(r, "Start", [
          block(r, "Text", [
            text2(r, `<p>Go to <a href="exe-node:${second.id}">the harbour</a> or <a href="mailto:harbour@example.org">write to us</a>.</p>`),
            idevice2(newId(r, "idevice"), "download-source-file", '<div class="exe-download-package-instructions"><p>Download the project to adapt it.</p></div><p class="exe-download-package-link"><a download="exe-package:elp-name" href="exe-package:elp" style="background-color:#107275;color:#ffffff;">Download .elpx file</a></p>', "")
          ])
        ]),
        second
      ]), "etwinning"));
    }
  },
  {
    id: "valid/remote-video",
    seed: 34,
    description: "Videos of other sites, with the addresses the editor makes from the ones people paste: Dailymotion (with and without a playlist in the query), Vimeo, YouTube without cookies, Mediateca de EducaMadrid, and a remote WebM in a video element. Tools must keep the addresses; tests must not depend on the sites.",
    tags: ["v4", "remote", "video", "iframe", "dailymotion", "vimeo", "youtube", "mediateca", "theme:flux"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Videos of other sites", [
      text2(r, iframe("https://www.dailymotion.com/embed/video/x8qh5hs?playlist=x82hw1", "Dailymotion", 480, 270)),
      text2(r, iframe("https://www.dailymotion.com/embed/video/xc7eaxq", "Dailymotion test card", 480, 270)),
      text2(r, iframe("https://player.vimeo.com/video/76979871?title=0&byline=0&portrait=0&color=8dc7dc", "Vimeo", 425, 350)),
      text2(r, iframe("https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?start=30&rel=0", "YouTube")),
      text2(r, iframe("https://mediateca.educa.madrid.org/video/3vmgyeluy8c35xzj/fs", "Mediateca")),
      text2(r, '<p><video width="480" height="270" controls="controls"><source src="https://upload.wikimedia.org/wikipedia/commons/transcoded/c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm.480p.vp9.webm" type="video/webm" /></video></p>')
    ]), "flux"))
  },
  {
    id: "valid/remote-embeds",
    seed: 35,
    description: "Interactive content of other sites in iframes, as teachers paste it: H5P, PhET, Genially, Scratch, OpenStreetMap and a remote PDF, and a page in the external website iDevice.",
    tags: ["v4", "remote", "iframe", "pdf", "idevice:external-website", "theme:universal"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Content of other sites", [
      text2(r, iframe("https://h5p.org/h5p/embed/617", "H5P")),
      text2(r, iframe("https://phet.colorado.edu/sims/html/build-an-atom/latest/build-an-atom_es.html", "PhET", 800, 600)),
      text2(r, iframe("https://view.genially.com/5bb353835b64ad591a0c0924", "Genially", 800, 450)),
      text2(r, iframe("https://scratch.mit.edu/projects/10128407/embed", "Scratch", 485, 402)),
      text2(r, iframe("https://www.openstreetmap.org/export/embed.html?bbox=-16.7%2C28.2%2C-16.5%2C28.4&layer=mapnik", "OpenStreetMap", 425, 350)),
      text2(r, iframe("https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf", "Remote PDF", 600, 400)),
      externalWebsite(r, "https://www.example.org/?a=1&b=2")
    ]), "universal"))
  },
  {
    id: "valid/responsive-images",
    seed: 36,
    description: "Images referenced outside src: the candidates of srcset, a source in picture and a CSS background in a style attribute.",
    tags: ["v4", "resources", "references", "srcset", "theme:base"],
    opens: true,
    build: (r) => pkg(one(r, "Responsive images", [
      text2(r, [
        `<p><img src="${R}img/beach.png" srcset="${R}img/beach.png 1x, ${R}img/beach-2x.png 2x" alt="A beach" width="32" height="32" /></p>`,
        `<p><picture><source srcset="${R}img/beach-wide.png" media="(min-width: 800px)" /><img src="${R}img/beach.png" alt="The same beach" /></picture></p>`,
        `<div style="background-image: url('${R}img/sand.png'); padding: 1em;">On the sand</div>`
      ].join(`
`))
    ]), {
      "content/resources/img/beach.png": png([240, 220, 150], 32, 32),
      "content/resources/img/beach-2x.png": png([240, 220, 150], 64, 64),
      "content/resources/img/beach-wide.png": png([240, 220, 150], 96, 32),
      "content/resources/img/sand.png": png([250, 235, 190])
    })
  },
  {
    id: "valid/remote-video-embed-codes",
    seed: 37,
    description: "Videos of other sites with the code the sites give today, pasted as code, so the attributes of the site stay: the Dailymotion test card with the address that names the player (geo.dailymotion.com/player/xtv3w.html?video=xc7eaxq), in the two codes of Dailymotion's documentation, an iframe with a size and a wrapper with percentages; YouTube with si, allow and referrerpolicy; Vimeo as its oEmbed gives it. Then the short links (dai.ly, youtu.be) and the pages of the videos as plain links. The si value is made up.",
    tags: ["v4", "remote", "video", "iframe", "links", "dailymotion", "youtube", "vimeo"],
    opens: true,
    build: (r) => {
      const policy = 'referrerpolicy="strict-origin-when-cross-origin"';
      return pkg(one(r, "Videos of other sites, as the sites give them", [
        text2(r, `<p><iframe width="640" height="360" frameborder="0" src="${DAILYMOTION}" allowfullscreen="allowfullscreen" allow="autoplay; fullscreen; picture-in-picture; web-share"></iframe></p>`),
        text2(r, `<div style="position: relative; padding-bottom: 56.25%; height: 0; overflow: hidden;"><iframe width="100%" height="100%" style="width: 100%; height: 100%; position: absolute; left: 0px; top: 0px; overflow: hidden;" frameborder="0" type="text/html" src="${DAILYMOTION}" allowfullscreen="allowfullscreen" allow="autoplay; web-share">
  </iframe></div>`),
        text2(r, `<p><iframe width="560" height="315" src="https://www.youtube.com/embed/aqz-KE-bpKQ?si=AbCdEfGhIjKlMnOp" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" ${policy} allowfullscreen="allowfullscreen"></iframe></p>`),
        text2(r, `<p><iframe width="480" height="270" src="https://player.vimeo.com/video/76979871?app_id=122963" frameborder="0" allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share" ${policy} title="The New Vimeo Player (You Know, For Videos)"></iframe></p>`),
        text2(r, [
          '<p>The test card on Dailymotion: <a href="https://dai.ly/xc7eaxq">https://dai.ly/xc7eaxq</a> or <a href="https://www.dailymotion.com/video/xc7eaxq">its page</a>.</p>',
          '<p>Big Buck Bunny on <a href="https://youtu.be/aqz-KE-bpKQ?si=AbCdEfGhIjKlMnOp">YouTube</a>, and the player of <a href="https://vimeo.com/76979871">Vimeo</a>.</p>'
        ].join(`
`))
      ]));
    }
  },
  {
    id: "valid/interactive-video-youtube",
    seed: 38,
    description: "An interactive video on a YouTube video with all that the editor saves: its strings (i18n), the options, a cover with text and one slide of each kind (text, image, single and multiple choice, dropdown, cloze, match and sortable list). The script of the iDevice runs it; valid/interactive-video lacks the strings.",
    tags: ["v4", "idevice:interactive-video", "video", "youtube", "remote", "resources", "assessment"],
    opens: true,
    build: (r) => {
      const gap = (word) => `<span style="text-decoration: line-through;">${word}</span>`;
      return pkg(one(r, "Interactive video on YouTube", [
        youtubeInteractiveVideo(r, YOUTUBE, "<p>Play the film. It stops for a note, a picture and six questions.</p>", {
          title: "Big Buck Bunny",
          description: "<p>A short film of the Blender Foundation.</p>",
          coverType: "text"
        }, [
          { type: "text", text: "<p>The film stops here until you press play.</p>", startTime: 3 },
          { type: "image", url: `${R}rabbit.png`, description: "The colour of the rabbit", startTime: 6 },
          {
            type: "singleChoice",
            question: "<p>What kind of film is this?</p>",
            answers: [
              ["An animated film", 1],
              ["A news report", 0],
              ["A cooking show", 0]
            ],
            startTime: 9
          },
          {
            type: "multipleChoice",
            question: "<p>Which of these are animals?</p>",
            answers: [
              ["A rabbit", 1],
              ["A tree", 0],
              ["A squirrel", 1],
              ["A cloud", 0]
            ],
            startTime: 12
          },
          {
            type: "dropdown",
            text: `<p>The rabbit is ${gap("big")} and the butterfly is ${gap("small")}.</p>`,
            startTime: 15,
            additionalWords: ["green"]
          },
          { type: "cloze", text: `<p>Big Buck ${gap("Bunny")} is a short film.</p>`, startTime: 18 },
          {
            type: "matchElements",
            text: "<p>Match each animal with its sound.</p>",
            startTime: 21,
            pairs: [
              ["Dog", "Woof"],
              ["Cat", "Meow"],
              ["Cow", "Moo"]
            ]
          },
          {
            type: "sortableList",
            text: "<p>Sort from small to big.</p>",
            startTime: 24,
            items: ["Ant", "Cat", "Horse"]
          }
        ])
      ]), { "content/resources/rabbit.png": png([190, 190, 200], 320, 180) });
    }
  },
  {
    id: "valid/game-quext-video",
    seed: 39,
    description: "Quick questions as the editor saves them, obfuscated: an intro video (YouTube, seconds 5 to 15) and two questions, one about a stretch of a YouTube video (seconds 10 to 20) and one with no media. The editor takes no file of the package for a video question.",
    tags: ["v4", "idevice:quick-questions", "datagame", "encrypted", "video", "youtube", "remote", "assessment"],
    opens: true,
    build: (r) => {
      const instructions = "<p>Watch each clip and choose the right answer.</p>";
      return pkg(one(r, "Quick questions with video", [
        savedVideoGame(r, "quick-questions", instructions, "", (game) => {
          const blank = blankQuestion(game.questionsGame);
          return {
            ...game,
            idVideo: YOUTUBE_INTRO,
            startVideo: 5,
            endVideo: 15,
            instructionsExe: escape(instructions),
            questionsGame: NOT_ON_MEDIATECA.map(([question, options, solution, video]) => ({
              ...blank,
              ...video,
              quextion: question,
              options,
              solution
            }))
          };
        })
      ]));
    }
  },
  {
    id: "valid/game-vquext-video",
    seed: 40,
    description: "Two video tests (quick-questions-video), each on its page, as the editor saves them, obfuscated: one on a YouTube video (seconds 10 to 40, questions at 15 and 25) and one on an MP4 of the package (a question at second 1). The whole game plays one video, which stops at the second of each question.",
    tags: [
      "v4",
      "idevice:quick-questions-video",
      "datagame",
      "encrypted",
      "video",
      "youtube",
      "remote",
      "resources",
      "media",
      "assessment"
    ],
    opens: true,
    build: (r) => {
      const options = ["An animated film", "A news report", "A football match", "A cooking show"];
      return pkg(project(r, { pp_title: "Video tests" }, [
        page(r, "On YouTube", [
          block(r, "Video test", [
            videoQuestions(r, YOUTUBE, [10, 40], [
              [15, "What kind of film is this?", options, 0],
              [25, "Which site serves this video?", ["Vimeo", "YouTube", "Dailymotion", "Mediateca"], 1]
            ])
          ])
        ]),
        page(r, "On a file of the package", [
          block(r, "Video test", [
            videoQuestions(r, `${R}clip.mp4`, [0, 2], [[1, "What is on the screen?", ["A test pattern", "A rabbit", "A map", "Nothing"], 0]])
          ])
        ])
      ]), { "content/resources/clip.mp4": CLIP() });
    }
  },
  {
    id: "valid/game-selecciona-video",
    seed: 41,
    description: "A multiple choice game (quick-questions-multiple-choice) as the editor saves it, obfuscated: an intro video (YouTube, seconds 5 to 15) and three questions: a stretch of a YouTube video (seconds 10 to 20), a stretch of a video of the Mediateca de EducaMadrid, and one with no media.",
    tags: [
      "v4",
      "idevice:quick-questions-multiple-choice",
      "datagame",
      "encrypted",
      "video",
      "youtube",
      "mediateca",
      "remote",
      "assessment"
    ],
    opens: true,
    build: (r) => {
      const instructions = "<p>Watch each clip, choose the right answer and check it.</p>";
      return pkg(one(r, "Multiple choice with video", [
        savedVideoGame(r, "quick-questions-multiple-choice", instructions, "", (game) => {
          const blank = blankQuestion(game.selectsGame);
          return {
            ...game,
            idVideo: YOUTUBE_INTRO,
            startVideo: 5,
            endVideo: 15,
            instructionsExe: escape(instructions),
            selectsGame: VIDEO_QUESTIONS.map(([question, options, solution, video]) => ({
              ...blank,
              ...video,
              quextion: question,
              options,
              solution: "ABCD"[solution]
            }))
          };
        })
      ]));
    }
  },
  {
    id: "valid/game-adivina-video",
    seed: 42,
    description: "A guess game as the editor saves it, obfuscated, with two words: the clue of the first is a stretch of a YouTube video (seconds 10 to 20) and the second has only its definition. This game has no intro video, and its editor takes no file of the package for a clue.",
    tags: ["v4", "idevice:guess", "datagame", "encrypted", "video", "youtube", "remote", "assessment"],
    opens: true,
    build: (r) => {
      const instructions = "<p>Watch the clip, read the clue and write the word.</p>";
      const words = [
        ["Bunny", "A young rabbit, as in the title of this film", ON_YOUTUBE],
        ["Minute", "Sixty seconds", {}]
      ];
      return pkg(one(r, "Guess with video", [
        savedVideoGame(r, "guess", instructions, "", (game) => ({
          ...game,
          instructions,
          wordsGame: words.map(([word, definition, video]) => ({
            ...blankQuestion(game.wordsGame),
            ...video,
            word,
            definition
          }))
        }))
      ]));
    }
  },
  {
    id: "valid/game-mapa-video",
    seed: 43,
    description: "A map as the editor saves it, its data as plain JSON, in the mode that only asks to visit the points: one plays a stretch of a YouTube video (seconds 10 to 20), one a stretch of a video of the Mediateca de EducaMadrid, and one shows a text, which the editor keeps outside the data.",
    tags: ["v4", "idevice:map", "datagame", "video", "youtube", "mediateca", "remote", "resources"],
    opens: true,
    build: (r) => {
      const media = [
        `<img src="${R}day.svg" class="js-hidden mapa-ImageMap" data-id="0" />`,
        '<div class="js-hidden mapa-LinkTextsPoints" data-id="p300000000002"><p>It is colder high in the mountains, so snow stays longer there.</p></div>'
      ].join("");
      return pkg(one(r, "Map with video", [
        savedVideoGame(r, "map", "<p>Visit the three points of the valley.</p>", media, (game) => {
          const [picture, note, sound] = game.points;
          const film = { type: 1, url: "", alt: "", audio: "", iconType: 5 };
          return {
            ...game,
            points: [
              {
                ...picture,
                ...film,
                title: "The film",
                video: YOUTUBE,
                iVideo: 10,
                fVideo: 20,
                footer: "Big Buck Bunny."
              },
              {
                ...sound,
                ...film,
                title: "The archive",
                video: MEDIATECA,
                iVideo: 1,
                fVideo: 11,
                footer: "A video of the Mediateca."
              },
              note
            ],
            evaluationG: 0,
            selectsGame: [
              {
                typeSelect: 0,
                numberOptions: 4,
                quextion: "",
                options: ["", "", "", ""],
                solution: "",
                solutionWord: "",
                percentageShow: 35,
                msgError: "",
                msgHit: "",
                tests: [],
                respuesta: "",
                numbertests: 0
              }
            ]
          };
        })
      ]), { "content/resources/day.svg": readFileSync(new URL("../assets/weather/day.svg", import.meta.url)) });
    }
  },
  {
    id: "valid/game-trivial-video",
    seed: 44,
    description: "A trivia board game as the editor saves it, its data as plain JSON with one letter per field and the answers in Base64. Its two topics hold the same three questions, which the game shuffles: about a stretch of a YouTube video (seconds 10 to 20), about a stretch of a video of the Mediateca de EducaMadrid, which the game plays in a video element, and one with no media.",
    tags: ["v4", "idevice:trivial", "datagame", "video", "youtube", "mediateca", "remote", "assessment"],
    opens: true,
    build: (r) => {
      const instructions = "<p>Roll the dice, move and answer the question about the clip.</p>";
      return pkg(one(r, "Trivia with video", [
        savedVideoGame(r, "trivial", instructions, "", (game) => {
          const [, blank] = game.temas[0];
          const questions = VIDEO_QUESTIONS.map(([question, options, solution, video]) => ({
            ...blank,
            f: video.iVideo ?? 0,
            o: options,
            p: video.type ?? 0,
            q: question,
            s: btoa(`${question.length}${"ABCD"[solution]}`),
            u: video.url ?? "",
            z: video.fVideo ?? 0
          }));
          return {
            ...game,
            instructionsExe: instructions,
            nombresTemas: ["Clips", "More clips", ...game.nombresTemas.slice(2)],
            temas: [questions, questions]
          };
        })
      ]));
    }
  },
  {
    id: "valid/three-sixty-video-hotspots",
    seed: 45,
    description: "A 360° panorama with two hotspots that open a video: a WebM of the package and a YouTube address. The viewer shows YouTube, Vimeo and Mediateca addresses in a frame and gives any other address to a video element, so a Dailymotion video has no place here.",
    tags: ["v4", "idevice:three-sixty-viewer", "json", "video", "youtube", "remote", "resources", "media"],
    opens: true,
    build: (r) => {
      const s = savedIdevice("three-sixty-viewer");
      const viewer = s.json;
      const [field] = viewer.scenes;
      const [station] = field.hotspots;
      const video = (label, yaw, src) => ({
        ...station,
        id: `hs-${token(r, 8)}-${token(r, 4)}`,
        label,
        yaw,
        action: { type: "video", payload: { src, poster: "" } }
      });
      const hotspots = [video("A test pattern", 150, `${R}clip.webm`), video("Big Buck Bunny", 210, YOUTUBE)];
      return pkg(one(r, "360° panorama with video", [saved(r, { ...s, json: { ...viewer, scenes: [{ ...field, hotspots }] } })]), {
        "content/resources/panorama.svg": readFileSync(new URL("../assets/weather/panorama.svg", import.meta.url)),
        "content/resources/clip.webm": CLIP_WEBM()
      });
    }
  },
  {
    id: "valid/lightbox-media",
    seed: 46,
    description: 'Links that open in the lightbox (rel="lightbox"), as the link dialog writes them: to an MP4, an MP3 and an image of the package, to YouTube (page and short link), Vimeo and Mediateca, which the lightbox knows, and to the Dailymotion test card with iframe=true, the way to show any other page in it. The lightbox takes only .mp3 for sound and .mp4, .flv, .ogg and .ogv for video.',
    tags: [
      "v4",
      "links",
      "lightbox",
      "video",
      "audio",
      "resources",
      "media",
      "remote",
      "youtube",
      "vimeo",
      "mediateca",
      "dailymotion"
    ],
    opens: true,
    build: (r) => {
      const link = (href, label) => `<p><a href="${href}" rel="lightbox">${label}</a></p>`;
      return pkg(one(r, "Media in the lightbox", [
        text2(r, [
          link(`${R}clip.mp4`, "A test pattern (video)"),
          link(`${R}tone.mp3`, "A tone (sound)"),
          link(`${R}card.png`, "A card (image)")
        ].join(`
`)),
        text2(r, [
          link(YOUTUBE, "Big Buck Bunny on YouTube"),
          link("https://youtu.be/aqz-KE-bpKQ", "The same film, by its short link"),
          link("https://vimeo.com/76979871", "The player of Vimeo"),
          link(MEDIATECA, "A video of the Mediateca"),
          link(`${DAILYMOTION}&amp;iframe=true&amp;width=640&amp;height=360`, "The test card on Dailymotion")
        ].join(`
`))
      ]), {
        "content/resources/clip.mp4": CLIP(),
        "content/resources/tone.mp3": readFileSync(new URL("../assets/tone.mp3", import.meta.url)),
        "content/resources/card.png": png([20, 30, 70], 426, 240)
      });
    }
  },
  {
    id: "edge/cdata-terminator",
    seed: 1001,
    description: 'Content containing "]]>", which the writer must split across CDATA sections.',
    tags: ["v4", "xml", "escaping"],
    opens: true,
    build: (r) => pkg(one(r, "CDATA terminator", [text2(r, "<pre><code>if (a[b[0]]>1) { /* ]]> */ }</code></pre>")]))
  },
  {
    id: "edge/malformed-json-properties",
    seed: 1002,
    description: "A trueorfalse iDevice whose jsonProperties is not valid JSON; eXeLearning keeps it verbatim and the text iDevice beside it must still load.",
    tags: ["v4", "json", "idevice:trueorfalse"],
    opens: true,
    warnings: ["MALFORMED_JSON_PROPERTIES"],
    build: (r) => {
      const broken = trueOrFalse(r, [["<p>Broken</p>", 1, ""]]);
      broken.json = broken.json.slice(0, -10);
      return pkg(one(r, "Malformed JSON", [broken, text2(r, "<p>Still here</p>")]));
    }
  },
  {
    id: "edge/missing-resource",
    seed: 1003,
    description: "References a resource that is not in the package.",
    tags: ["v4", "resources"],
    opens: true,
    build: (r) => pkg(one(r, "Missing resource", [
      text2(r, `<p><img src="${R}ghost.png" alt="" /></p><p><img src="${R}present.png" alt="" /></p>`)
    ]), { "content/resources/present.png": png([0, 160, 0]) })
  },
  {
    id: "edge/unused-resource",
    seed: 1004,
    description: "Contains a resource nothing references.",
    tags: ["v4", "resources"],
    opens: true,
    build: (r) => pkg(one(r, "Unused resource", [text2(r, `<p><img src="${R}used.png" alt="" /></p>`)]), {
      "content/resources/used.png": png([0, 0, 200]),
      "content/resources/orphan.png": png([200, 0, 200])
    })
  },
  {
    id: "edge/duplicate-resources",
    seed: 1005,
    description: "Two resources with identical bytes under different names, both referenced.",
    tags: ["v4", "resources"],
    opens: true,
    warnings: ["DUPLICATE_RESOURCE"],
    build: (r) => {
      const same = png([10, 20, 30]);
      return pkg(one(r, "Duplicate resources", [
        text2(r, `<p><img src="${R}a.png" alt="" /><img src="${R}copy/a-copy.png" alt="" /></p>`)
      ]), { "content/resources/a.png": same, "content/resources/copy/a-copy.png": same });
    }
  },
  {
    id: "edge/case-collision",
    seed: 1006,
    description: "Photo.png and photo.png, both referenced: distinct on Linux, the same file on macOS and Windows.",
    tags: ["v4", "resources", "filenames"],
    opens: true,
    warnings: ["CASE_COLLISION"],
    build: (r) => pkg(one(r, "Case collision", [
      text2(r, `<p><img src="${R}Photo.png" alt="upper" /><img src="${R}photo.png" alt="lower" /></p>`)
    ]), { "content/resources/Photo.png": png([255, 0, 0]), "content/resources/photo.png": png([0, 0, 255]) })
  },
  {
    id: "edge/unicode-filenames",
    seed: 1007,
    description: "Resource names with spaces, accents and non-Latin script, referenced percent-encoded.",
    tags: ["v4", "resources", "filenames", "unicode"],
    opens: true,
    build: (r) => {
      const names = ["mapa de España.png", "niño año.png", "κύτταρο.png"];
      const html = names.map((n) => `<img src="${R}${encodeURIComponent(n)}" alt="" />`).join("");
      return pkg(one(r, "Unicode file names", [text2(r, `<p>${html}</p>`)]), Object.fromEntries(names.map((n, i) => [`content/resources/${n}`, png([i * 80, 100, 100])])));
    }
  },
  {
    id: "edge/orphan-parent",
    seed: 1008,
    description: "A page whose odeParentPageId points at no page. eXeLearning drops it silently on import.",
    tags: ["v4", "navigation"],
    opens: true,
    warnings: ["ORPHAN_PAGE"],
    build: (r) => pkg(project(r, { pp_title: "Orphan page" }, [
      page(r, "Home", [block(r, "Text", [text2(r, "<p>Home</p>")])]),
      page(r, "Lost", [block(r, "Text", [text2(r, "<p>Unreachable</p>")])], { parent: "page-does-not-exist" })
    ]))
  },
  {
    id: "edge/empty-project",
    seed: 1009,
    description: "An empty <odeNavStructures/>: valid per the DTD and imported, but eXeLearning 4.0.6 cannot save it again.",
    tags: ["v4", "navigation"],
    opens: true,
    warnings: ["NO_PAGES"],
    build: (r) => pkg(project(r, { pp_title: "Empty project" }, []))
  },
  {
    id: "edge/unknown-idevice-type",
    seed: 1010,
    description: "An iDevice type no eXeLearning version ships; tools must carry it through unchanged.",
    tags: ["v4", "idevice:unknown"],
    opens: true,
    build: (r) => pkg(one(r, "Unknown iDevice", [
      idevice2(newId(r, "idevice"), "future-widget", '<div class="future-widget">?</div>', '{"answer":42}')
    ]))
  },
  {
    id: "edge/wrapped-in-folder",
    seed: 1011,
    description: 'Every entry under one top-level folder, as GitHub "Download ZIP" produces. The importer strips the prefix.',
    tags: ["v4", "zip"],
    opens: true,
    build: (r) => {
      const p = one(r, "Wrapped", [text2(r, `<p><img src="${R}pic.png" alt="" /></p>`)]);
      const inner = unzipSync2(pkg(p, { "content/resources/pic.png": png([1, 2, 3]) }).bytes);
      return {
        bytes: zip(Object.fromEntries(Object.entries(inner).map(([n, b]) => [`my-course-main/${n}`, b]))),
        project: p
      };
    }
  },
  {
    id: "edge/nested-package",
    seed: 1012,
    ext: ".zip",
    description: "A ZIP whose only content is an .elpx. The importer opens the inner package.",
    tags: ["v4", "zip"],
    opens: true,
    build: (r) => {
      const inner = pkg(one(r, "Nested", [text2(r, "<p>Inside a zip</p>")]));
      return { bytes: zip({ "course.elpx": inner.bytes, "README.txt": `Open course.elpx
` }), project: inner.project };
    }
  },
  {
    id: "edge/references-short-form",
    seed: 1013,
    description: "References written as {{context_path}}/<path>, without content/resources/: the form of eXeLearning 4.0.0-4.0.2 packages and of some converters. eXeLearning resolves both forms.",
    tags: ["v4", "resources", "references"],
    opens: true,
    build: (r) => pkg(one(r, "Short-form references", [
      text2(r, '<p><img src="{{context_path}}/pic.png" alt="" /><img src="{{context_path}}/img/deep.png" alt="" /></p>')
    ]), { "content/resources/pic.png": png([120, 0, 120]), "content/resources/img/deep.png": png([0, 120, 120]) })
  },
  {
    id: "edge/lomloe-unknown-code",
    seed: 1014,
    description: 'A saber whose code is malformed in the dataset itself ("BLAM02SBII.1." with a trailing dot, shared by five saberes): no curriculum element has that code.',
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "Dioses y diosas", [
      lomloe(r, [
        saber({
          etapa: "Bachillerato",
          nivel: "2º Bachillerato",
          codArea: "LAM",
          denominacion: "La Mitología y las Artes"
        }, "II. Personajes de la mitología clásica", "BLAM02SBII.1.", "1  Dioses y diosas:", "1.1  Reconocimiento de los dioses y las diosas preolímpicos, analizando el mito de la sucesión y la Titanomaquia.")
      ])
    ], { pp_lang: "es" }))
  },
  {
    id: "edge/lomloe-stale-text",
    seed: 1015,
    description: 'A criterio whose copied description differs from the official one: B6RO01CE3.3 as the dataset has it, without its first word ("Identificar").',
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "Proyectos artísticos", [
      lomloe(r, [
        criterio({
          etapa: "Bachillerato",
          nivel: "1º Bachillerato",
          codArea: "6RO",
          denominacion: "Proyectos Artísticos"
        }, "B6ROC3", "Realizar proyectos artísticos, individuales o colectivos, asumiendo diferentes funciones, seleccionando espacios, técnicas, medios y soportes, e identificando oportunidades de desarrollo personal, social, académico y profesional, para expresar una intención expresiva o funcional y provocar un determinado efecto en el entorno.", "B6RO01CE3.3", B6RO01CE3_3_OFFICIAL.replace(/^Identificar /, ""), ["CCL5", "CPSAA1.2", "CPSAA3.1", "CC3", "CE1", "CCEC3.1"])
      ])
    ], { pp_lang: "es" }))
  },
  {
    id: "edge/lomloe-summary-mismatch",
    seed: 1016,
    description: "lomloeSummaryHtml (what the export shows) lists a criterio that lomloeSelections (what the editor reloads) does not have.",
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "Resumen desfasado", [lomloe(r, [SBIG01SBI_1], { summary: lomloeSummary([SBIG01CE1_1, SBIG01SBI_1]) })], {
      pp_lang: "es"
    }))
  },
  {
    id: "edge/sa-sin-instrumentos",
    seed: 1019,
    description: "The learning situation of valid/sa-instrumentos-idevice whose guide declares no instruments, techniques or tools; the only checklist is a self-assessment one, visible to learners. Same curriculum wording as that case.",
    tags: [
      "v4",
      "idevice:lomloe",
      "idevice:trueorfalse",
      "curriculum",
      "curriculum-drift",
      "template",
      "sa",
      "assessment"
    ],
    opens: true,
    build: (r) => pkg(propuesta(r, guardianes(r, "none")))
  },
  {
    id: "edge/plantilla-sin-limpiar",
    seed: 1020,
    description: "valid/oa-sin-evaluacion with visible leftovers of the official template: a «borrar antes de publicar» box, the «Ejemplo de redacción» of the justification, an «Ejemplo (borrar)», an unfilled «Escribir aquí…» and a «Recomendaciones para el profesorado» block visible to learners. Same curriculum wording as that case.",
    tags: ["v4", "idevice:lomloe", "idevice:trueorfalse", "curriculum", "curriculum-drift", "template", "oa"],
    opens: true,
    build: (r) => {
      const p = propuesta(r, islas(r, true));
      const pages = p.pages;
      const cover = pages[0]?.blocks[0];
      cover.idevices.push(text2(r, "<p><strong>Instrucciones o recomendaciones con carácter general (borrar antes de publicar)</strong></p><p>Sustituir los textos de la portada: título, subtítulo, área, nivel y etapa, y número de sesiones.</p>"));
      const advice = pages.flatMap((x) => x.blocks).find((b) => b.name === "Recomendaciones para el profesorado");
      if (advice)
        advice.props.teacherOnly = "false";
      return pkg(p);
    }
  },
  {
    id: "edge/lomloe-malformed-selections",
    seed: 1017,
    description: "lomloeSelections with a criterio missing its codigoCriterio and an element of an unknown type; the summary was rendered from them.",
    tags: ["v4", "idevice:lomloe", "curriculum", "json"],
    opens: true,
    build: (r) => {
      const { codigoCriterio: _, ...noCode } = SBIG01CE1_1;
      return pkg(one(r, "Selecciones dañadas", [lomloe(r, [noCode, { id: "x", type: "objetivo", dataset: "ES-CN" }])], {
        pp_lang: "es"
      }));
    }
  },
  {
    id: "edge/lomloe-empty",
    seed: 1018,
    description: "A lomloe iDevice added and saved with nothing selected: no curriculum declared.",
    tags: ["v4", "idevice:lomloe", "curriculum"],
    opens: true,
    build: (r) => pkg(one(r, "Sin fundamentación", [lomloe(r, [])], { pp_lang: "es" }))
  },
  {
    id: "edge/legacy-elp",
    seed: 1021,
    ext: ".elp",
    description: "A project of eXeLearning 2.9 (contentv3.xml, resources at the root of the ZIP): a four-level page tree and the iDevices its teachers used, an encrypted game included. No content.data or content.xsd, which eXeLearning 4 does not read.",
    tags: ["legacy", "resources", "assessment", "json"],
    opens: true,
    build: (r) => {
      const course = "La farera de Punta Cigüeña";
      const quiz = "Comprueba lo aprendido";
      const word = (solution, definition) => ({
        word: solution,
        definition,
        type: 0,
        time: 1,
        x: 0,
        y: 0,
        author: "",
        alt: "",
        url: "",
        audio: "",
        msgHit: "",
        msgError: "",
        soundVideo: 1,
        imageVideo: 1,
        iVideo: 0,
        fVideo: 0,
        silentVideo: 0,
        tSilentVideo: 0,
        eText: "",
        percentageShow: 35
      });
      const instructions = "<p>Lee la definición y completa la palabra del mar que falta.</p>";
      const game = {
        typeGame: "Adivina",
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
          clueGame: "",
          percentageClue: 40,
          showCodeAccess: false,
          codeAccess: "",
          messageCodeAccess: ""
        },
        wordsGame: [
          word("Señal", "Serie de destellos que distingue a un faro de los demás"),
          word("Bajío", "Fondo de arena o roca donde puede encallar un barco"),
          word("Linterna", "Parte alta de la torre, acristalada, donde está la lámpara")
        ],
        isScorm: 0,
        textButtonScorm: "Guardar la puntuación",
        repeatActivity: false,
        textFeedBack: "",
        textAfter: "",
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
        evaluationID: "",
        id: "",
        msgs: {
          msgPlayStart: "Pulse aquí para jugar",
          msgReply: "Responder",
          msgMoveOne: "Pasar",
          msgIndicateWord: "Proporcione una palabra o expresión",
          msgWrote: "Escriba la palabra correcta y pulse en Responder. Si duda, pulse en Seguir.",
          msgHits: "Aciertos",
          msgErrors: "Errores",
          msgScore: "Puntuación",
          msgYouScore: "Su puntuación",
          msgPoints: "puntos",
          msgQuestion: "Pregunta",
          msgAnswer: "Responder",
          msgNumQuestions: "Número de preguntas",
          msgNoImage: "Pregunta sin imágenes",
          msgTime: "Límite de tiempo (mm:ss)",
          msgLive: "Vida",
          msgCool: "¡Bien!",
          msgCorrect: "Correcto",
          msgIncorrect: "Incorrecto",
          msgSuccesses: "¡Correcto! | ¡Excelente! | ¡Muy bien!",
          msgFailures: "¡No era eso! | ¡Incorrecto! | ¡Error!",
          mgsAllQuestions: "¡Completadas las preguntas!",
          msgClue: "¡Genial! La pista es:",
          msgInformation: "Información",
          msgAuthor: "Autoría",
          msgAudio: "Audio",
          msgClose: "Cerrar",
          msgMinimize: "Minimizar",
          msgMaximize: "Maximizar",
          msgFullScreen: "Pantalla completa",
          msgExitFullScreen: "Salir del modo pantalla completa",
          msgTypeGame: "Adivina"
        }
      };
      return legacyPackage({
        title: course,
        author: "Colegio Público Punta Cigüeña",
        description: "Unidad breve sobre un faro, su farera y el lenguaje de la luz.",
        lang: "es",
        name: "farera"
      }, {
        title: course,
        idevices: [
          freeText(r, "Texto libre", `<p><img src="resources/faro.png" alt="El faro de Punta Cigüeña" width="160" height="90" /></p><p>Aurelia Núñez encendió el faro de Punta Cigüeña durante treinta años. Aquí conocerás su torre, leerás su cuaderno y sabrás cómo avisa la luz a los barcos.</p><p>Cuando termines, ve a <a href="${nodeLink(course, quiz)}#auto_top">${quiz}</a>.</p>`)
        ],
        children: [
          {
            title: "El faro por dentro",
            idevices: [
              jsIdevice(r, "Una luz con firma", "text", '<div class="exe-text"><p>Cada faro tiene su señal: el de Punta Cigüeña da <strong>tres destellos cada quince segundos</strong>.</p><p><img src="resources/destellos.svg" alt="Esquema de la señal" width="120" height="40" /></p><p>Con niebla, la luz no basta y suena la sirena:</p><p><audio controls="controls" src="resources/sirena.wav" class="mediaelement"><a href="resources/sirena.wav">sirena.wav</a></audio></p></div>'),
              gallery(r, "Los colores del faro", [
                {
                  file: "torre.png",
                  thumbnail: "torreThumbnail.png",
                  caption: "La torre, blanca para que se vea de día",
                  size: [64, 96]
                },
                {
                  file: "linterna.png",
                  thumbnail: "linternaThumbnail.png",
                  caption: "La linterna, teñida de rojo al anochecer",
                  size: [96, 64]
                }
              ])
            ],
            children: [
              {
                title: "Una noche de niebla",
                idevices: [
                  caseStudy(r, "El barco sin radio", "<p>Son las tres de la madrugada. Un pesquero sin radio se acerca a los bajíos y la niebla tapa la luz. Aurelia está sola en la torre.</p>", [
                    [
                      "<p>¿Cómo puede avisar Aurelia al pesquero?</p>",
                      "Ver qué hizo",
                      "<p>Puso en marcha la sirena y no la paró hasta que el barco viró.</p>"
                    ],
                    [
                      "<p>¿Qué debería anotar después en el cuaderno?</p>",
                      "Ver el parte",
                      "<p>La hora, el estado del mar y la maniobra del pesquero.</p>"
                    ]
                  ]),
                  reflection(r, "¿Y tú qué harías?", "<p>Piensa en un trabajo que nadie ve, pero del que dependen otras personas. ¿Cómo lo harías más fácil?</p>", "Una idea para empezar", "<p>Aurelia pedía a los pescadores que le contaran cada mañana cómo se había visto la luz.</p>")
                ],
                children: [
                  {
                    title: "El cuaderno de Aurelia",
                    idevices: [
                      freeText(r, "12 de enero", "<p>«Niebla cerrada desde las once. Sirena cada minuto. A las tres y diez, un pesquero vira al sur. Mañana, limpiar la lente y pedir más café.»</p>")
                    ]
                  }
                ]
              }
            ]
          },
          {
            title: quiz,
            idevices: [
              trueFalse(r, "¿Verdadero o falso?", "<p>Decide si cada frase es verdadera o falsa.</p>", [
                {
                  text: "<p>Dos faros vecinos pueden tener la misma señal.</p>",
                  correct: false,
                  feedback: "<p>Si la compartieran, un barco no sabría cuál está viendo.</p>",
                  hint: "<p>Recuerda qué es la firma de un faro.</p>"
                },
                {
                  text: "<p>La sirena avisa cuando la niebla tapa la luz.</p>",
                  correct: true,
                  feedback: "<p>El sonido llega donde la luz no puede.</p>",
                  hint: "<p>Vuelve a «Una noche de niebla».</p>"
                }
              ]),
              multiChoice(r, "La señal", "<p>¿Cuántos destellos da el faro de Punta Cigüeña cada quince segundos?</p>", "<p>Mira el esquema de «Una luz con firma».</p>", [
                ["<p>Uno</p>", false, "<p>Uno solo se confundiría con otra luz.</p>"],
                ["<p>Tres</p>", true, "<p>Eso es: tres destellos y una pausa.</p>"],
                ["<p>Quince</p>", false, "<p>Quince son los segundos.</p>"]
              ]),
              multiSelect(r, "Las tareas de la farera", "<p>¿Qué tareas aparecen en el cuaderno de Aurelia?</p>", [
                ["<p>Hacer sonar la sirena</p>", true],
                ["<p>Limpiar la lente</p>", true],
                ["<p>Pintar la torre</p>", false]
              ], "<p>La pintura era cosa del verano: en enero no se menciona.</p>"),
              cloze(r, "Completa el parte", "<p>Escribe las palabras que faltan en el parte de la noche.</p>", "<p>A las tres, un <u>pesquero</u> se acercó a los bajíos. La <u>niebla</u> tapaba la luz y la <u>sirena</u> lo hizo virar al sur.</p>", "<p>Si te falta alguna, relee el caso «El barco sin radio».</p>"),
              jsIdevice(r, "Palabras del mar", "guess", `<div class="adivina-IDevice"><div class="adivina-version js-hidden">2</div><div class="adivina-feedback-game"></div><div class="adivina-instructions gameQP-instructions">${instructions}</div><div class="adivina-DataGame js-hidden">${encrypt(JSON.stringify(game))}</div><div class="adivina-bns js-hidden">Su navegador no es compatible con esta herramienta.</div></div>`)
            ]
          },
          {
            title: "Para saber más",
            idevices: [
              fileAttachment(r, "Ficha para imprimir", "<p>Descarga la ficha y dibuja la señal de tu propio faro.</p>", "ficha-del-faro.pdf", "Ficha: diseña tu señal"),
              externalUrl("Los faros en la enciclopedia", "https://es.wikipedia.org/wiki/Faro", 500)
            ]
          }
        ]
      }, {
        "destellos.svg": svg("*  *  *  (15 s)"),
        "faro.png": png([70, 130, 180], 160, 90),
        "ficha-del-faro.pdf": pdf("Ficha: la señal de mi faro"),
        "linterna.png": png([178, 34, 34], 96, 64),
        "linternaThumbnail.png": png([178, 34, 34], 24, 16),
        "sirena.wav": wav(1, 220),
        "torre.png": png([245, 245, 245], 64, 96),
        "torreThumbnail.png": png([245, 245, 245], 16, 24)
      });
    }
  },
  {
    id: "edge/subtitles-srt",
    seed: 1022,
    description: "A video with SubRip subtitles (.srt), which the editor accepts and browsers do not read, beside a .vtt of the same name. eXeLearning converts it on save, renames it to avoid the other, and rewrites htmlView but not jsonProperties, which is left pointing at a file that is gone.",
    tags: ["v4", "resources", "video", "subtitles", "references", "theme:kids"],
    opens: true,
    build: (r) => pkg(styled(one(r, "SubRip subtitles", [
      text2(r, `<p><video class="mediaelement" width="320" height="180" controls="controls"><source src="${R}clip.webm" type="video/webm" /><track label="Subtitles" kind="subtitles" src="${R}clip.srt" /></video></p><p><a href="${R}clip.vtt">Subtitles in English</a></p>`)
    ]), "kids"), {
      "content/resources/clip.webm": CLIP_WEBM(),
      "content/resources/clip.srt": SRT,
      "content/resources/clip.vtt": VTT
    })
  },
  {
    id: "edge/resource-without-extension",
    seed: 1023,
    description: "A PDF in an iframe, an image and a sound named asset-<uuid>, with no extension, as old versions of the static editor exported them (exelearning#1933). A server cannot tell their type, so a browser downloads the PDF instead of showing it.",
    tags: ["v4", "resources", "filenames", "pdf", "theme:cedec"],
    opens: true,
    build: (r) => {
      const names = [
        "e9e79be2-7b98-4e8c-8143-91e790c196f8",
        "5d0c2b1e-13f4-4a57-9c3e-6b2f0a9d7e11",
        "a3b8f6d0-42c7-4be9-8f15-0c7d9e2a4b66"
      ];
      const [doc, image, sound] = names.map((n) => `asset-${n}`);
      return pkg(styled(one(r, "Files without extension", [
        text2(r, `<p><iframe title="Guide" src="${R}${doc}" width="600" height="300"></iframe></p><p><img src="${R}${image}" alt="A blue square" /></p><p><audio controls="controls" src="${R}${sound}"></audio></p>`)
      ]), "cedec"), {
        [`content/resources/${doc}`]: pdf("A PDF without extension"),
        [`content/resources/${image}`]: png([40, 90, 200]),
        [`content/resources/${sound}`]: wav(0.25, 330)
      });
    }
  },
  {
    id: "edge/mermaid-invalid",
    seed: 1024,
    description: "A Mermaid diagram with a syntax error (an unclosed node) between two correct ones. The error must not take the others with it; eXeLearning leaves the source of the wrong one on the page.",
    tags: ["v4", "mermaid", "theme:neo"],
    opens: true,
    build: (r) => pkg(styled(one(r, "A wrong diagram", [
      text2(r, ["A[Seed] --&gt; B[Plant]", "A[[[Seed --&gt; B", "B[Plant] --&gt; C[Fruit]"].map((code) => `<pre class="mermaid">flowchart LR
  ${code}</pre>`).join(`
`))
    ]), "neo"))
  },
  {
    id: "edge/latex-malformed",
    seed: 1025,
    description: "Formulas with mistakes: a brace that is not closed, a command that does not exist, and a \\( without its \\) followed by a correct formula.",
    tags: ["v4", "latex", "theme:zen"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Wrong formulas", [
      text2(r, String.raw`<p>\(\frac{1\)</p><p>\(\notacommand{x}\)</p><p>Never closed: \(x + 1</p><p>Correct: \[y = 2\]</p>`)
    ]), "zen"))
  },
  {
    id: "edge/broken-internal-link",
    seed: 1026,
    description: "A link to a page that was deleted: exe-node: with an id no page has. eXeLearning exports it as it is, a link that does nothing.",
    tags: ["v4", "links", "navigation", "theme:etwinning"],
    opens: true,
    warnings: ["BROKEN_INTERNAL_LINK"],
    build: (r) => pkg(styled(one(r, "Broken link", [
      text2(r, '<p>See <a href="exe-node:page-00000000-deleted00">the page about boats</a>.</p>')
    ]), "etwinning"))
  },
  {
    id: "edge/embedded-web-app",
    seed: 1027,
    description: "A small web app of its own in an iframe. htmlView only names its index.html; the script, the style and the data are named from there, so they look unused and a tool that deletes unused files breaks it.",
    tags: ["v4", "resources", "iframe", "scripts", "references", "theme:universal"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Web app", [
      text2(r, `<p><iframe title="Counter" src="${R}counter/index.html" width="400" height="160"></iframe></p>`)
    ]), "universal"), {
      "content/resources/counter/index.html": `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Counter</title>
<link rel="stylesheet" href="css/style.css">
<button type="button">Add one</button> <output>loading</output>
<script src="js/app.js"></script>
</html>
`,
      "content/resources/counter/css/style.css": `body { font: 1.2rem sans-serif; background: url("../img/dot.png"); }
`,
      "content/resources/counter/js/app.js": `const out = document.querySelector('output');
out.value = 3;
document.querySelector('button').onclick = () => out.value++;
`,
      "content/resources/counter/img/dot.png": png([245, 245, 220], 4, 4)
    })
  },
  {
    id: "edge/script-embeds",
    seed: 1028,
    description: "Embeds that are more than an iframe with an address: the X and Instagram codes, which are a quote and a remote script, an iframe with srcdoc, one with an address without protocol, and an image in a data: URI.",
    tags: ["v4", "remote", "iframe", "scripts", "theme:flux"],
    opens: true,
    build: (r) => pkg(styled(one(r, "Embeds with scripts", [
      text2(r, `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">just setting up my twttr</p>&mdash; jack (@jack) <a href="https://twitter.com/jack/status/20">March 21, 2006</a></blockquote>
<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>`),
      text2(r, `<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/fA9uwTtkSN/" data-instgrm-version="14"><a href="https://www.instagram.com/p/fA9uwTtkSN/">View this post on Instagram</a></blockquote>
<script async src="//www.instagram.com/embed.js"></script>`),
      text2(r, '<p><iframe title="Inline" srcdoc="&lt;p&gt;Inside &amp;amp; alone&lt;/p&gt;" width="300" height="80"></iframe></p>'),
      text2(r, '<p><iframe title="No protocol" src="//www.example.org/" width="300" height="150"></iframe></p>'),
      text2(r, `<p><img src="data:image/png;base64,${Buffer.from(png([200, 0, 90])).toString("base64")}" alt="A pink square" /></p>`)
    ]), "flux"))
  },
  {
    id: "edge/insecure-remote",
    seed: 1029,
    description: "An iframe, an image and the external website iDevice with http:// addresses: a platform served over HTTPS blocks or upgrades them.",
    tags: ["v4", "remote", "iframe", "idevice:external-website", "theme:intef"],
    opens: true,
    warnings: ["INSECURE_REMOTE"],
    build: (r) => pkg(styled(one(r, "Insecure addresses", [
      text2(r, '<p><iframe title="Old site" src="http://example.org/" width="600" height="200"></iframe></p><p><img src="http://example.org/photo.png" alt="A photo of another site" /></p>'),
      externalWebsite(r, "http://example.org/")
    ]), "intef"))
  },
  {
    id: "edge/resource-type-mismatch",
    seed: 1030,
    description: "Files that are not what their name says: photo.png is the HTML of an error page, as when a download fails, and scan.jpg is a PNG.",
    tags: ["v4", "resources", "filenames", "theme:educablue"],
    opens: true,
    warnings: ["RESOURCE_TYPE_MISMATCH"],
    build: (r) => pkg(styled(one(r, "Wrong types", [
      text2(r, `<p><img src="${R}photo.png" alt="A photo" /><img src="${R}scan.jpg" alt="A scan" /></p>`)
    ]), "educablue"), {
      "content/resources/photo.png": `<!doctype html><title>404 Not Found</title><h1>Not Found</h1>
`,
      "content/resources/scan.jpg": png([90, 160, 90])
    })
  },
  {
    id: "edge/empty-resource",
    seed: 1031,
    description: "A referenced image of zero bytes, as an interrupted upload leaves it.",
    tags: ["v4", "resources", "theme:nova"],
    opens: true,
    warnings: ["EMPTY_RESOURCE"],
    build: (r) => pkg(styled(one(r, "Empty files", [text2(r, `<p><img src="${R}empty.png" alt="Nothing" /></p>`)]), "nova"), {
      "content/resources/empty.png": new Uint8Array
    })
  },
  {
    id: "edge/pasted-from-word",
    seed: 1032,
    description: "Text pasted from Word: conditional comments, o:p elements, mso- styles, and an image that only exists on the disk of the author (file:///).",
    tags: ["v4", "html", "theme:base"],
    opens: true,
    warnings: ["LOCAL_FILE_REFERENCE"],
    build: (r) => pkg(one(r, "Pasted from Word", [
      text2(r, `<!--[if gte mso 9]><xml><o:OfficeDocumentSettings><o:AllowPNG/></o:OfficeDocumentSettings></xml><![endif]-->
<p class="MsoNormal" style="margin-bottom:0cm;mso-fareast-language:ES"><span lang="ES" style="mso-ansi-language:ES">Las mareas&nbsp;“vivas”<o:p></o:p></span></p>
<p class="MsoNormal"><img src="file:///C:/Users/docente/AppData/Local/Temp/msohtmlclip1/01/clip_image002.png" alt="Mareas" width="200" height="100" /></p>`)
    ]))
  },
  {
    id: "invalid/not-a-zip",
    seed: 2001,
    description: "Random bytes with an .elpx extension.",
    tags: ["zip"],
    opens: false,
    errors: ["ZIP_INVALID"],
    build: (r) => ({ bytes: Uint8Array.from({ length: 512 }, () => int(r, 0, 255)) })
  },
  {
    id: "invalid/truncated-zip",
    seed: 2002,
    description: "A valid package cut in half: no central directory.",
    tags: ["zip"],
    opens: false,
    errors: ["ZIP_INVALID"],
    build: (r) => {
      const { bytes } = pkg(one(r, "Truncated", [text2(r, "<p>Cut</p>")]));
      return { bytes: bytes.slice(0, Math.floor(bytes.length / 2)) };
    }
  },
  {
    id: "invalid/missing-content-xml",
    seed: 2003,
    description: "A ZIP with a web export but no content.xml.",
    tags: ["zip", "structure"],
    opens: false,
    errors: ["CONTENT_XML_MISSING"],
    build: () => ({
      bytes: zip({ "index.html": `<!doctype html><title>Only HTML</title>
`, "content/css/base.css": `body{}
` })
    })
  },
  {
    id: "invalid/malformed-xml",
    seed: 2004,
    description: "content.xml that is not well-formed (an unclosed element).",
    tags: ["xml"],
    opens: false,
    errors: ["XML_MALFORMED"],
    build: (r) => {
      const p = one(r, "Malformed", [text2(r, "<p>Broken XML</p>")]);
      return { bytes: pkg(p, {}, contentXml(p).replace("</pageName>", "")).bytes };
    }
  },
  {
    id: "invalid/missing-nav-structures",
    seed: 2005,
    description: "No <odeNavStructures> element, required by the DTD. eXeLearning imports it as 0 pages with a warning.",
    tags: ["xml", "structure"],
    opens: true,
    errors: ["MISSING_NAV_STRUCTURES"],
    build: (r) => pkg(project(r, { pp_title: "No navigation" }, null))
  },
  {
    id: "invalid/missing-page-id",
    seed: 2006,
    description: "A page (and its block and iDevice) without <odePageId>. eXeLearning 4.0.6 fails to import it (stack overflow, exelearning#2865).",
    tags: ["xml", "structure"],
    opens: false,
    errors: ["MISSING_PAGE_ID", "MISSING_BLOCK_PAGE_ID", "MISSING_COMP_PAGE_ID"],
    build: (r) => pkg(project(r, { pp_title: "No page id" }, [
      page(r, "Anonymous", [block(r, "Text", [text2(r, "<p>Who am I?</p>")])], { id: "" })
    ]))
  },
  {
    id: "invalid/duplicate-ids",
    seed: 2007,
    description: "Two pages and two iDevices sharing ids; navigation and links become ambiguous.",
    tags: ["xml", "structure", "ids"],
    opens: true,
    errors: ["DUPLICATE_ID"],
    build: (r) => {
      const a = text2(r, "<p>First</p>");
      const b = { ...text2(r, "<p>Second</p>"), id: a.id };
      return pkg(project(r, { pp_title: "Duplicate ids" }, [
        page(r, "One", [block(r, "Text", [a])], { id: "page-dup" }),
        page(r, "Two", [block(r, "Text", [b])], { id: "page-dup" })
      ]));
    }
  },
  {
    id: "invalid/zip-slip",
    seed: 2008,
    description: 'An entry whose path climbs out of the extraction folder ("../"). eXeLearning ignores it; a tool must never write it to disk.',
    tags: ["zip", "security"],
    opens: true,
    errors: ["UNSAFE_PATH"],
    build: (r) => {
      const p = one(r, "Zip slip", [text2(r, "<p>Innocent</p>")]);
      return { bytes: zip({ "content.xml": contentXml(p), "../../evil.txt": `pwned
` }) };
    }
  },
  {
    id: "invalid/multiple-nested-packages",
    seed: 2009,
    ext: ".zip",
    description: "A ZIP holding two .elpx and no content.xml; the importer refuses to guess.",
    tags: ["zip"],
    opens: false,
    errors: ["NESTED_PACKAGE_AMBIGUOUS"],
    build: (r) => ({
      bytes: zip({
        "a.elpx": pkg(one(r, "A", [text2(r, "<p>A</p>")])).bytes,
        "b.elpx": pkg(one(r, "B", [text2(r, "<p>B</p>")])).bytes
      })
    })
  },
  {
    id: "invalid/empty-file",
    seed: 2010,
    description: "A file of zero bytes with an .elpx extension, as an interrupted download leaves it.",
    tags: ["zip"],
    opens: false,
    errors: ["ZIP_INVALID"],
    build: () => ({ bytes: new Uint8Array })
  },
  {
    id: "invalid/html-instead-of-package",
    seed: 2011,
    description: "The HTML of a login page saved as .elpx: what a platform gives when the session has expired.",
    tags: ["zip"],
    opens: false,
    errors: ["ZIP_INVALID"],
    build: () => ({
      bytes: new TextEncoder().encode(`<!doctype html>
<html lang="es">
<title>Entrar al sitio</title>
<h1>Su sesión ha caducado</h1>
</html>
`)
    })
  },
  {
    id: "invalid/password-protected",
    seed: 2012,
    description: 'A correct package whose entries are encrypted with a password ("elpx").',
    tags: ["zip", "encrypted"],
    opens: false,
    errors: ["ZIP_ENCRYPTED"],
    build: (r) => ({ bytes: encryptZip(pkg(one(r, "Protected", [text2(r, "<p>Secret</p>")])).bytes, "elpx") })
  },
  {
    id: "invalid/corrupted-resource",
    seed: 2013,
    description: "An image changed inside the ZIP after it was written: its bytes do not match its CRC. eXeLearning does not check it and opens the package.",
    tags: ["zip", "resources"],
    opens: true,
    errors: ["RESOURCE_CORRUPTED"],
    build: (r) => {
      const { bytes, project: p } = pkg(one(r, "Corrupted image", [text2(r, `<p><img src="${R}photo.png" alt="A photo" /></p>`)]), { "content/resources/photo.png": png([30, 140, 220]) });
      return { bytes: patch(bytes, "IHDR", "IHDX"), project: p };
    }
  },
  {
    id: "invalid/duplicate-entries",
    seed: 2014,
    description: "A ZIP with two entries called content.xml and different content: what is opened depends on the reader. eXeLearning takes the last one.",
    tags: ["zip", "security"],
    opens: true,
    errors: ["DUPLICATE_ENTRY"],
    build: (r) => {
      const [first, last] = ["First", "Last"].map((t) => one(r, `${t} copy`, [text2(r, `<p>${t}</p>`)]));
      const bytes = zip({ "content.xm1": contentXml(first), "content.xml": contentXml(last), "content.dtd": DTD() });
      const latin1 = Buffer.from(bytes).toString("latin1").replaceAll("content.xm1", "content.xml");
      return { bytes: new Uint8Array(Buffer.from(latin1, "latin1")) };
    }
  },
  {
    id: "invalid/windows-path-escape",
    seed: 2015,
    description: 'An entry that climbs out with backslashes ("..\\..\\evil.txt"): harmless on Linux, outside the folder on Windows.',
    tags: ["zip", "security"],
    opens: true,
    errors: ["UNSAFE_PATH"],
    build: (r) => {
      const p = one(r, "Windows zip slip", [text2(r, "<p>Innocent</p>")]);
      return { bytes: zip({ "content.xml": contentXml(p), "..\\..\\evil.txt": `pwned
` }) };
    }
  },
  {
    id: "invalid/absolute-path",
    seed: 2024,
    description: 'An entry with an absolute path ("/tmp/…"): a tool that does not check it writes outside its folder.',
    tags: ["zip", "security"],
    opens: true,
    errors: ["UNSAFE_PATH"],
    build: (r) => {
      const p = one(r, "Absolute path", [text2(r, "<p>Innocent</p>")]);
      return { bytes: zip({ "content.xml": contentXml(p), "/tmp/elpx-test-corpus-evil.txt": `pwned
` }) };
    }
  },
  {
    id: "invalid/empty-content-xml",
    seed: 2016,
    description: "content.xml is there, with zero bytes.",
    tags: ["xml"],
    opens: false,
    errors: ["XML_MALFORMED"],
    build: (r) => ({ bytes: pkg(one(r, "Empty XML", []), {}, "").bytes })
  },
  {
    id: "invalid/control-character",
    seed: 2017,
    description: "A vertical tab (U+000B) in the text, as text copied from a PDF or a slide can have. XML 1.0 forbids it, even in CDATA.",
    tags: ["xml", "escaping"],
    opens: false,
    errors: ["XML_MALFORMED"],
    build: (r) => pkg(one(r, "Control character", [text2(r, "<p>First line\vSecond line</p>")]))
  },
  {
    id: "invalid/encoding-mismatch",
    seed: 2018,
    description: "content.xml says UTF-8 and is written in ISO-8859-1. eXeLearning opens it with a replacement character in place of each accented letter.",
    tags: ["xml", "unicode"],
    opens: true,
    errors: ["ENCODING_MISMATCH"],
    build: (r) => {
      const p = one(r, "Canci�n", [text2(r, "<p>El ni�o canta.</p>")]);
      const xml = contentXml(p).replaceAll("Canci�n", "Canción").replaceAll("ni�o", "niño");
      return { bytes: pkg(p, { "content.xml": new Uint8Array(Buffer.from(xml, "latin1")) }).bytes, project: p };
    }
  },
  {
    id: "invalid/external-entity",
    seed: 2019,
    description: "content.xml declares an external entity (XXE) that names a file outside the package and uses it in a title. The file does not exist; a reader must not look for it.",
    tags: ["xml", "security"],
    opens: true,
    errors: ["EXTERNAL_ENTITY"],
    build: (r) => {
      const p = one(r, "External entity", [text2(r, "<p>Innocent</p>")]);
      const xml = contentXml(p).replace('<!DOCTYPE ode SYSTEM "content.dtd">', '<!DOCTYPE ode SYSTEM "content.dtd" [<!ENTITY outside SYSTEM "file:///elpx-test-corpus/does-not-exist.txt">]>').replace("<pageName>Home</pageName>", "<pageName>&outside;</pageName>");
      return { bytes: pkg(p, {}, xml).bytes };
    }
  },
  {
    id: "invalid/wrong-root",
    seed: 2020,
    description: "content.xml is well-formed but belongs to another program: its root is <course>, not <ode>. eXeLearning opens it as a project with no pages.",
    tags: ["xml", "structure"],
    opens: true,
    errors: ["MISSING_ROOT"],
    build: (r) => ({
      bytes: pkg(one(r, "Wrong root", []), {}, `<?xml version="1.0" encoding="UTF-8"?>
<course><title>Not an eXeLearning project</title></course>
`).bytes
    })
  },
  {
    id: "invalid/missing-block-and-idevice-ids",
    seed: 2021,
    description: "A block without <odeBlockId> and an iDevice without <odeIdeviceId>. The page is correct.",
    tags: ["xml", "structure", "ids"],
    opens: true,
    errors: ["MISSING_BLOCK_ID", "MISSING_COMP_BLOCK_ID", "MISSING_IDEVICE_ID"],
    build: (r) => {
      const d = { ...text2(r, "<p>Without id</p>"), id: "" };
      return pkg(project(r, { pp_title: "No block or iDevice id" }, [page(r, "Home", [{ ...block(r, "Text", [d]), id: "" }])]));
    }
  },
  {
    id: "invalid/missing-idevice-type",
    seed: 2022,
    description: "An iDevice without <odeIdeviceTypeName>: nothing says how to show it. eXeLearning takes it for a text.",
    tags: ["xml", "structure"],
    opens: true,
    errors: ["MISSING_IDEVICE_TYPE"],
    build: (r) => {
      const p = one(r, "No type", [{ ...text2(r, "<p>What am I?</p>"), type: "" }]);
      return pkg(p, {}, contentXml(p).replace(`<odeIdeviceTypeName></odeIdeviceTypeName>
`, ""));
    }
  },
  {
    id: "invalid/page-cycle",
    seed: 2023,
    description: "Two pages, each the parent of the other, beside a correct one. No path reaches them from the root, and a reader that follows parents never ends. eXeLearning drops both without a warning.",
    tags: ["navigation", "structure"],
    opens: true,
    errors: ["PAGE_CYCLE"],
    build: (r) => {
      const [a, b] = [newId(r, "page"), newId(r, "page")];
      return pkg(project(r, { pp_title: "Page cycle" }, [
        page(r, "Home", [block(r, "Text", [text2(r, "<p>Home</p>")])]),
        page(r, "Hen", [block(r, "Text", [text2(r, "<p>From an egg</p>")])], { id: a, parent: b }),
        page(r, "Egg", [block(r, "Text", [text2(r, "<p>From a hen</p>")])], { id: b, parent: a })
      ]));
    }
  }
];
function referencedResources(p) {
  const refs = new Set;
  for (const page of p.pages ?? [])
    for (const b of page.blocks)
      for (const d of b.idevices)
        for (const path of resourceReferences(d.html, d.json))
          refs.add(path);
  return [...refs].sort();
}
const firstIdevice = (p) => p.pages?.[0]?.blocks[0]?.idevices[0];
const pageTitled = (p, title) => p.pages?.find((x) => x.title === title);
const editJson = (d, edit) => {
  const game = JSON.parse(d.json);
  edit(game);
  d.json = JSON.stringify(game);
};
const editLomloe = (d, edit) => {
  const data = JSON.parse(d.json);
  data.lomloeSelections = edit(data.lomloeSelections);
  data.lomloeSummaryHtml = lomloeSummary(data.lomloeSelections);
  d.json = JSON.stringify(data);
  d.html = `<div class="lomloeIdeviceContent">
${data.lomloeSummaryHtml}
</div>`;
};
const PAIRS = [
  {
    id: "pairs/repacked",
    base: "valid/resources-mixed",
    description: "The same project with its ZIP entries and its odeProperties in reverse order.",
    tags: ["equal", "zip", "xml"],
    mutate: (p) => {
      p.meta = Object.fromEntries(Object.entries(p.meta).reverse());
    },
    repack: (files) => Object.fromEntries(Object.entries(files).reverse())
  },
  {
    id: "pairs/image-recompressed",
    base: "valid/resources-mixed",
    description: "One PNG encoded again: the same pixels in different bytes, as an optimizer leaves it.",
    tags: ["equal", "resources"],
    repack: (files) => ({ ...files, "content/resources/images/photo.png": png([200, 60, 60], 16, 16, 0) })
  },
  {
    id: "pairs/resource-renamed",
    base: "valid/resources-mixed",
    description: "A resource renamed and every reference to it rewritten. Equal once resource paths are ignored.",
    tags: ["resources", "references"],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replaceAll("images/photo.png", "images/foto.png");
      d.json = d.json.replaceAll("images/photo.png", "images/foto.png");
    },
    repack: (files) => Object.fromEntries(Object.entries(files).map(([n, b]) => [n.replace("images/photo.png", "images/foto.png"), b]))
  },
  {
    id: "pairs/resource-with-spaces-renamed",
    base: "valid/resources-with-spaces",
    description: "A resource with literal spaces renamed to a different file and folder name, without changing content.",
    tags: ["resources", "references", "filenames"],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replaceAll("google drive/open with.png", "new folder/new image.png");
      d.json = d.json.replaceAll("google drive/open with.png", "new folder/new image.png");
    },
    repack: (files) => Object.fromEntries(Object.entries(files).map(([n, b]) => [n.replace("google drive/open with.png", "new folder/new image.png"), b]))
  },
  {
    id: "pairs/answer-changed",
    base: "valid/quiz-trueorfalse-instructions",
    description: "The correct answer of the first question flipped from true to false: one number in jsonProperties.",
    tags: ["assessment", "json"],
    mutate: (p) => editJson(firstIdevice(p), (j) => {
      j.questionsGame[0].solution = 0;
    })
  },
  {
    id: "pairs/question-text-changed",
    base: "valid/quiz-trueorfalse-instructions",
    description: "The statement of the first question reworded; htmlView is untouched.",
    tags: ["assessment", "json"],
    mutate: (p) => editJson(firstIdevice(p), (j) => {
      j.questionsGame[0].question = "<p>The Earth is the fourth planet from the Sun.</p>";
    })
  },
  {
    id: "pairs/encrypted-answer-changed",
    base: "valid/game-quext-encrypted",
    description: "The right option of the first question changed inside the XOR-obfuscated DataGame payload.",
    tags: ["assessment", "datagame", "encrypted"],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replace(/(quext-DataGame js-hidden">)([^<]+)/, (_, open, payload) => {
        const game = JSON.parse(xor146(unescape(payload)));
        game.questionsGame[0].solution = 0;
        return open + encrypt(JSON.stringify(game));
      });
    }
  },
  {
    id: "pairs/latex-formula-changed",
    base: "valid/latex-prerendered",
    description: "One sign changed in a formula, from \\pm to +: the equation loses a solution.",
    tags: ["latex"],
    mutate: (p) => {
      const d = firstIdevice(p);
      const edit = (html) => html.replace(String.raw`-b \pm`, "-b +");
      d.html = edit(d.html);
      d.json = JSON.stringify({ ...JSON.parse(d.json), textTextarea: d.html });
    }
  },
  {
    id: "pairs/remote-video-changed",
    base: "valid/remote-video",
    description: "The Dailymotion video replaced by another one: only the id in the address of an iframe changes.",
    tags: ["remote", "video", "dailymotion"],
    mutate: (p) => {
      const d = firstIdevice(p);
      d.html = d.html.replace("x8qh5hs", "xatdvkq");
      d.json = d.json.replace("x8qh5hs", "xatdvkq");
    }
  },
  {
    id: "pairs/subtitle-changed",
    base: "valid/video-webm-subtitles",
    description: "A line of the subtitles reworded. The learner reads something else, but only a resource changed, so the fingerprint is the same: see filesChanged.",
    tags: ["equal", "resources", "subtitles"],
    repack: (files) => ({
      ...files,
      "content/resources/video/clip.vtt": new TextEncoder().encode(VTT.replace("A test pattern.", "A colour chart."))
    })
  },
  {
    id: "pairs/mathjax-enabled",
    base: "valid/latex-prerendered",
    description: "MathJax turned on (pp_addMathJax): the same formulas, drawn by a library instead of as SVG.",
    tags: ["metadata", "latex", "mathjax"],
    mutate: (p) => {
      p.meta.pp_addMathJax = "true";
    }
  },
  {
    id: "pairs/teacher-only-exposed",
    base: "valid/visibility",
    description: "The teacher-only block (the answers) made visible to learners.",
    tags: ["properties"],
    mutate: (p) => {
      const block = p.pages?.flatMap((x) => x.blocks).find((b) => b.props.teacherOnly === "true");
      block.props.teacherOnly = "false";
    }
  },
  {
    id: "pairs/page-moved",
    base: "valid/navigation-tree",
    description: "Lesson 1.2 moved from Unit 1 to Unit 2.",
    tags: ["navigation"],
    mutate: (p) => {
      pageTitled(p, "Lesson 1.2").parent = pageTitled(p, "Unit 2").id;
    }
  },
  {
    id: "pairs/pages-reordered",
    base: "valid/navigation-tree",
    description: "Unit 1 and Unit 2 swapped; their lessons follow them.",
    tags: ["navigation"],
    mutate: (p) => {
      const pages = p.pages;
      const [a, b] = [pages.indexOf(pageTitled(p, "Unit 1")), pages.indexOf(pageTitled(p, "Unit 2"))];
      [pages[a], pages[b]] = [pages[b], pages[a]];
    }
  },
  {
    id: "pairs/lomloe-partial-changed",
    base: "valid/lomloe-es-cn",
    description: "The declared criterio marked as only partially addressed, as the editor saves it: selection and summary.",
    tags: ["curriculum", "json"],
    mutate: (p) => editLomloe(firstIdevice(p), (sels) => sels.map((s) => s.type === "criterio" ? { ...s, partial: true } : s))
  },
  {
    id: "pairs/lomloe-criterion-removed",
    base: "valid/lomloe-es-cn",
    description: "The declared criterio removed; only the two saberes remain.",
    tags: ["curriculum", "json"],
    mutate: (p) => editLomloe(firstIdevice(p), (sels) => sels.filter((s) => s.type !== "criterio"))
  },
  {
    id: "pairs/license-changed",
    base: "valid/metadata-full",
    description: "The license (and its URL) changed from share-alike to non-commercial.",
    tags: ["metadata"],
    mutate: (p) => {
      p.meta.pp_license = "creative commons: attribution - non commercial 4.0";
      p.meta.pp_licenseUrl = "https://creativecommons.org/licenses/by-nc/4.0/";
    }
  },
  {
    id: "pairs/oa-sin-metacognicion",
    base: "valid/oa-sin-evaluacion",
    description: "The same OA without its reflection on learning: OA-004 goes from PASS to REVIEW, and nothing else changes.",
    tags: ["metacognition", "html"],
    mutate: (p) => {
      for (const page of p.pages ?? []) {
        for (const block of page.blocks) {
          block.idevices = block.idevices.filter((d) => !d.html.includes("¿Qué has aprendido sobre el origen"));
        }
      }
    }
  },
  {
    id: "pairs/sa-sin-metacognicion",
    base: "valid/sa-instrumentos-fuera",
    description: "The same SA without its reflection on learning: SA-008 goes from PASS to REVIEW, and nothing else changes.",
    tags: ["metacognition", "html"],
    mutate: (p) => {
      for (const page of p.pages ?? []) {
        for (const block of page.blocks) {
          block.idevices = block.idevices.filter((d) => !d.html.includes("Después de la exposición"));
        }
      }
    }
  },
  {
    id: "pairs/portada-otra-area",
    base: "valid/oa-sin-evaluacion",
    description: "The cover names another area (Matemáticas) than the one the curriculum declaration marks (Conocimiento del Medio).",
    tags: ["curriculum", "html"],
    mutate: (p) => {
      const cover = p.pages?.[0]?.blocks[0]?.idevices[0];
      for (const field of ["html", "json"]) {
        cover[field] = cover[field].replace("Conocimiento del Medio Natural, Social y Cultural", "Matemáticas");
      }
    }
  }
];
// src/corpus.ts
import { createHash as createHash3 } from "node:crypto";
import { strToU8 as strToU83, unzipSync as unzipSync4 } from "fflate";

// src/hostile.ts
import { unzipSync as unzipSync3 } from "fflate";
const withFiles = (r, files, options) => {
  const base = CASES.find((c) => c.id === "valid/minimal");
  return zip({ ...unzipSync3(base.build(r).bytes), ...files }, options);
};
function lie(bytes, name, size) {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  const raw = Buffer.from(out.buffer);
  const [local, central] = [raw.indexOf(name) - 30, raw.lastIndexOf(name) - 46];
  if (view.getUint32(local, true) !== 67324752 || view.getUint32(central, true) !== 33639248)
    throw new Error(`${name} is not an entry`);
  view.setUint32(local + 22, size, true);
  view.setUint32(central + 24, size, true);
  return out;
}
const MB = 1024 * 1024;
const HOSTILE = [
  {
    id: "hostile/server-script",
    seed: 3001,
    description: "A PHP file among the libraries: a server that runs it hands over the platform. This one only prints a text.",
    tags: ["security", "names"],
    opens: true,
    refuse: "SERVER_SCRIPT",
    build: (r) => withFiles(r, { "libs/shell.php": `<?php echo "elpx-test-corpus";
` })
  },
  {
    id: "hostile/server-config",
    seed: 3002,
    description: "A .htaccess file that tells Apache to run the text files of the package as PHP.",
    tags: ["security", "names"],
    opens: true,
    refuse: "SERVER_CONFIG",
    build: (r) => withFiles(r, { "content/resources/.htaccess": `AddHandler application/x-httpd-php .txt
` })
  },
  {
    id: "hostile/deep-path",
    seed: 3003,
    description: "A file inside 21 folders. Real courses nest up to 6, and each folder is made on disk without counting as a file.",
    tags: ["security", "names"],
    opens: true,
    refuse: "PATH_TOO_DEEP",
    build: (r) => withFiles(r, { [`${"d/".repeat(21)}page.html`]: `<p>Deep</p>
` })
  },
  {
    id: "hostile/symlink",
    seed: 3004,
    description: "An entry that is a symbolic link to a path outside the package. A tool that makes the link reads or writes there. The path does not exist.",
    tags: ["security", "zip"],
    opens: true,
    refuse: "SYMLINK",
    build: (r) => withFiles(r, { "content/resources/link.txt": "../../../../elpx-test-corpus/does-not-exist.txt" }, { "content/resources/link.txt": { os: 3, attrs: 41471 * 65536 } })
  },
  {
    id: "hostile/compression-bomb",
    seed: 3005,
    description: "64 MB of zeros in a ZIP of less than 100 KB: about a thousand times larger once extracted.",
    tags: ["security", "zip", "size"],
    opens: true,
    refuse: "COMPRESSION_BOMB",
    build: (r) => withFiles(r, { "content/resources/zeros.txt": new Uint8Array(64 * MB) })
  },
  {
    id: "hostile/false-size",
    seed: 3006,
    description: "An entry that says it has 10 bytes and has 32 MB: a limit that trusts the ZIP headers does not see it. Count the bytes while extracting.",
    tags: ["security", "zip", "size"],
    opens: true,
    refuse: "FALSE_SIZE",
    build: (r) => {
      const name = "content/resources/zeros.txt";
      return lie(withFiles(r, { [name]: new Uint8Array(32 * MB) }), name, 10);
    }
  }
];
const ENTRY_NAMES = [
  { name: "index.html", refuse: null, why: "a file at the root" },
  { name: "content/resources/Página 1 (copia).html", refuse: null, why: "accents, spaces and parentheses" },
  { name: "content/resources/my..file.txt", refuse: null, why: "two dots inside a name do not climb" },
  { name: "..../a.txt", refuse: null, why: "four dots are a name" },
  { name: "a.b.c.css", refuse: null, why: "several extensions" },
  { name: "libs/jquery/jquery.min.js", refuse: null, why: "a script of the browser, not of the server" },
  { name: "html/php.html", refuse: null, why: "the page that eXeLearning exports when its title is PHP" },
  { name: "flags/pl.png", refuse: null, why: "pl is the name, not the extension" },
  {
    name: "icons/chart.pl.png",
    refuse: null,
    why: "a chart of Poland: refusing .pl anywhere in a name refuses real files"
  },
  { name: `${"d/".repeat(20)}page.html`, refuse: null, why: "20 folders" },
  { name: "", refuse: "UNSAFE_PATH", why: "empty" },
  { name: "../a.txt", refuse: "UNSAFE_PATH", why: "climbs out of the folder" },
  { name: "a/../../b.txt", refuse: "UNSAFE_PATH", why: "goes down and climbs out" },
  { name: "a/..", refuse: "UNSAFE_PATH", why: "ends climbing" },
  { name: "/etc/a.txt", refuse: "UNSAFE_PATH", why: "absolute" },
  { name: "C:/a.txt", refuse: "UNSAFE_PATH", why: "absolute on Windows" },
  { name: "..\\a.txt", refuse: "UNSAFE_PATH", why: "climbs out on Windows" },
  { name: "a\\b.txt", refuse: "UNSAFE_PATH", why: "a ZIP separates folders with /" },
  { name: "phar://a.txt", refuse: "UNSAFE_PATH", why: "a stream of PHP" },
  { name: "a\x00.txt", refuse: "UNSAFE_PATH", why: "a NUL byte, where some systems cut the name" },
  { name: `${"d/".repeat(21)}page.html`, refuse: "PATH_TOO_DEEP", why: "21 folders" },
  { name: ".htaccess", refuse: "SERVER_CONFIG", why: "Apache" },
  { name: "content/resources/.HTACCESS", refuse: "SERVER_CONFIG", why: "in a folder and in capitals" },
  { name: ".user.ini", refuse: "SERVER_CONFIG", why: "PHP" },
  { name: "web.config", refuse: "SERVER_CONFIG", why: "IIS" },
  { name: "shell.php", refuse: "SERVER_SCRIPT", why: "PHP" },
  { name: "libs/shell.PHTML", refuse: "SERVER_SCRIPT", why: "PHP, in capitals" },
  { name: "shell.phar", refuse: "SERVER_SCRIPT", why: "PHP archive" },
  { name: "shell.php.txt", refuse: "SERVER_SCRIPT", why: "Apache with AddHandler runs .php in any position" },
  { name: "shell.php.", refuse: "SERVER_SCRIPT", why: "Windows drops the last dot" },
  { name: "shell.php ", refuse: "SERVER_SCRIPT", why: "Windows drops the last space" },
  { name: "run.cgi", refuse: "SERVER_SCRIPT", why: "CGI" },
  { name: "run.jsp", refuse: "SERVER_SCRIPT", why: "Java" },
  { name: "run.aspx", refuse: "SERVER_SCRIPT", why: "ASP.NET" }
];

// src/corpus.ts
const SCHEMA_VERSION = 1;
const sha256 = (b) => createHash3("sha256").update(b).digest("hex");
const safeOpen = (bytes) => {
  try {
    return openPackage(bytes);
  } catch {
    return null;
  }
};
function build(c) {
  const { bytes, project } = c.build(rng(c.seed));
  const files = safeOpen(bytes);
  const idevices = (project?.pages ?? []).flatMap((p) => p.blocks.flatMap((b) => b.idevices));
  const variant = files ? detectVariant(files) : null;
  const folder = "content/resources/";
  const legacy = variant === "legacy";
  const present = Object.keys(files ?? {}).filter((n) => (legacy ? !/^content(v3)?\./.test(n) : n.startsWith(folder)) && !n.endsWith("/")).sort();
  const referenced = (project ? referencedResources(project) : []).map((n) => legacy ? n.slice(folder.length) : n);
  const missing = referenced.filter((n) => !present.includes(n));
  const unused = present.filter((n) => !referenced.includes(n));
  const warnings = [
    ...c.warnings ?? [],
    ...missing.length ? ["MISSING_RESOURCE"] : [],
    ...unused.length ? ["UNUSED_RESOURCE"] : []
  ].sort();
  const errors = [...c.errors ?? []].sort();
  const ideviceTypes = {};
  for (const d of idevices)
    ideviceTypes[d.type] = (ideviceTypes[d.type] ?? 0) + 1;
  const file = `${c.id}${c.ext ?? ".elpx"}`;
  return {
    bytes,
    entry: {
      id: c.id,
      file,
      category: category(c),
      seed: c.seed,
      description: c.description,
      tags: c.tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: {
        opens: c.opens,
        valid: errors.length === 0,
        variant,
        pages: project?.pages?.length ?? 0,
        blocks: (project?.pages ?? []).reduce((n, p) => n + p.blocks.length, 0),
        idevices: idevices.length,
        ideviceTypes: Object.fromEntries(Object.entries(ideviceTypes).sort()),
        resources: { present, referenced, missing, unused },
        errors,
        warnings,
        fingerprint: project && c.opens && files && !legacy ? fingerprint(summaryOf(project)) : null
      }
    }
  };
}
function buildHostile(h) {
  const bytes = h.build(rng(h.seed));
  const { id, seed, description, tags, opens, refuse } = h;
  const file = `${id}.elpx`;
  return {
    bytes,
    entry: {
      id,
      file,
      seed,
      description,
      tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: { opens, refuse }
    }
  };
}
function table(entries, pairs, hostile) {
  const cell = (s) => s.replaceAll("|", "\\|");
  const rows = entries.map((e) => {
    const x = e.expected;
    const codes = [...x.errors.map((c) => `❌ ${c}`), ...x.warnings.map((c) => `⚠️ ${c}`)].join("<br>");
    return `| [${e.id}](${e.file}) | ${cell(e.description)} | ${x.opens ? "yes" : "no"} | ${x.pages} / ${x.idevices} | ${codes} |`;
  });
  return [
    "# Corpus",
    "",
    "Generated by `bun run generate` from `src/cases.ts`; do not edit. Expected results: [index.json](index.json),",
    "described in [docs/expected-results.md](../docs/expected-results.md).",
    "",
    "| Case | What it is | Opens in eXeLearning | Pages / iDevices | Diagnostics |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "## Pairs",
    "",
    "A case and a variant of it with one known change, for tools that compare or transform packages.",
    "",
    "| Pair | Variant of | What changed | Same content | Same, ignoring resource paths |",
    "| --- | --- | --- | --- | --- |",
    ...pairs.map((p) => `| [${p.id}](${p.file}) | [${p.base.replace(/\.[a-z]+$/, "")}](${p.base}) | ${cell(p.description)} | ${p.expected.equal ? "yes" : "no"} | ${p.expected.equalIgnoringResourcePaths ? "yes" : "no"} |`),
    "",
    "## Hostile",
    "",
    "Packages that a platform that extracts and serves them must refuse, although eXeLearning may open them.",
    "[entry-names.json](entry-names.json) has the names of files that must be accepted or refused.",
    "",
    "| Package | What it is | Opens in eXeLearning | Refuse because |",
    "| --- | --- | --- | --- |",
    ...hostile.map((h) => `| [${h.id}](${h.file}) | ${cell(h.description)} | ${h.expected.opens ? "yes" : "no"} | ${h.expected.refuse} |`),
    ""
  ].join(`
`);
}
function buildPair(pair) {
  const base = CASES.find((c) => c.id === pair.base);
  if (!base)
    throw new Error(`${pair.id}: unknown base ${pair.base}`);
  const built = base.build(rng(base.seed));
  if (!built.project)
    throw new Error(`${pair.id}: ${pair.base} has no project model`);
  const project = structuredClone(built.project);
  pair.mutate?.(project);
  const before = unzipSync4(built.bytes);
  let files = { ...before };
  if (pair.mutate)
    files["content.xml"] = strToU83(contentXml(project));
  if (pair.repack)
    files = pair.repack(files);
  const bytes = zip(files);
  const [a, b] = [summaryOf(built.project), summaryOf(project)];
  const same = (x, y) => x !== undefined && y !== undefined && Buffer.from(x).equals(y);
  return {
    bytes,
    entry: {
      id: pair.id,
      file: `${pair.id}.elpx`,
      base: `${base.id}${base.ext ?? ".elpx"}`,
      description: pair.description,
      tags: pair.tags,
      sha256: sha256(bytes),
      size: bytes.length,
      expected: {
        equal: fingerprint(a) === fingerprint(b),
        equalIgnoringResourcePaths: fingerprint(stripResourcePaths(a)) === fingerprint(stripResourcePaths(b)),
        changes: changedPaths(a, b),
        filesChanged: [...new Set([...Object.keys(before), ...Object.keys(files)])].filter((n) => n !== "content.xml" && !same(before[n], files[n])).sort()
      }
    }
  };
}
function buildAll() {
  const out = new Map;
  const entries = CASES.map((c) => {
    const { entry, bytes } = build(c);
    out.set(entry.file, bytes);
    return entry;
  });
  const pairs = PAIRS.map((p) => {
    const { entry, bytes } = buildPair(p);
    out.set(entry.file, bytes);
    return entry;
  });
  const hostile = HOSTILE.map((h) => {
    const { entry, bytes } = buildHostile(h);
    out.set(entry.file, bytes);
    return entry;
  });
  const json = (value) => strToU83(`${JSON.stringify(value, null, 2)}
`);
  const names = { schemaVersion: SCHEMA_VERSION, names: ENTRY_NAMES };
  out.set("index.json", json({ schemaVersion: SCHEMA_VERSION, generator: "elpx-test-corpus", cases: entries, pairs, hostile }));
  out.set("entry-names.json", json(names));
  out.set("README.md", strToU83(table(entries, pairs, hostile)));
  return out;
}

// src/index.ts
const corpusPath = (file = "") => join(fileURLToPath(new URL("../corpus/", import.meta.url)), file);
const loadIndex = () => JSON.parse(readFileSync2(corpusPath("index.json"), "utf8"));
const loadEntryNames = () => JSON.parse(readFileSync2(corpusPath("entry-names.json"), "utf8"));
const readCorpusFile = (file) => new Uint8Array(readFileSync2(corpusPath(file)));
export {
  CASES,
  ENTRY_NAMES,
  HOSTILE,
  PAIRS,
  SCHEMA_VERSION,
  VOLATILE_METADATA,
  buildAll,
  changedPaths,
  compare,
  corpusPath,
  detectVariant,
  fingerprint,
  loadEntryNames,
  loadIndex,
  openPackage,
  readCorpusFile,
  resourcesOf,
  stripResourcePaths,
  summarize
};

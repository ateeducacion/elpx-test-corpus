// Scan resource paths without rewriting unrelated HTML, JSON escapes or educational text.
const PREFIX = '{{context_path}}/';
const TOKEN = /\{\{context_path\}\}\/([^"\s<>\\]+)/g;
const URL_ATTRIBUTE = /^(?:src|href|poster|data|background|xlink:href|data-(?:src|href|url|poster))$/i;
const URL_PROPERTY = /^(?:url|src|href|poster|path|image|audio|video|file|resource|sound)$|(?:url|path|src)$/i;

interface Reference {
  start: number;
  end: number;
  path: string;
}

function tokens(text: string, offset: number, srcset = false): Reference[] {
  return [...text.matchAll(TOKEN)].flatMap((m) => {
    // A srcset URL may end in commas that separate candidates, not part of the filename.
    const path = srcset ? (m[1] as string).replace(/,+$/, '') : (m[1] as string);
    const start = offset + m.index;
    return path ? [{ start, end: start + PREFIX.length + path.length, path }] : [];
  });
}

/** In CSS, `url(…)` ends at its closing quote or, without quotes, at the parenthesis; there can be several. */
function css(text: string, offset: number): Reference[] {
  const refs: Reference[] = [];
  let last = 0;
  for (const m of text.matchAll(/(url\(\s*('|"|&quot;|&#39;|))(.*?)\2\s*\)/gi)) {
    const start = m.index + (m[1] as string).length;
    refs.push(...tokens(text.slice(last, m.index), offset + last), ...url(m[3] as string, offset + start));
    last = m.index + m[0].length;
  }
  return [...refs, ...tokens(text.slice(last), offset + last)];
}

/** Only a single URL-valued attribute or property can contain unescaped spaces. */
function url(text: string, offset: number): Reference[] {
  // URLs trim ASCII space, not Unicode spaces that may be part of a filename.
  const value = text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');
  if (value.startsWith(PREFIX) && !/["<>\\\r\n\t]/.test(value) && !value.slice(PREFIX.length).includes(PREFIX)) {
    const path = value.slice(PREFIX.length);
    const start = offset + text.indexOf(value);
    return path ? [{ start, end: start + value.length, path }] : [];
  }
  return tokens(text, offset);
}

/** Scan tags and their attribute values separately from text nodes; don't serialize the HTML. */
function markup(text: string, embeddedJson = false): Reference[] {
  const textRefs = (value: string, offset: number): Reference[] => {
    // Some iDevices store JSON directly in an HTML text node. Only treat a complete
    // JSON object or array as structured data; quoted prose is still text.
    if (embeddedJson && /^\s*[[{]/.test(value)) {
      try {
        JSON.parse(value);
        return json(value).map((r) => ({ ...r, start: r.start + offset, end: r.end + offset }));
      } catch {
        // Not a JSON object or array.
      }
    }
    return tokens(value, offset);
  };
  const refs: Reference[] = [];
  let last = 0;
  for (const tag of text.matchAll(/<\/?[a-z][\w:-]*(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    refs.push(...textRefs(text.slice(last, tag.index), last));
    let end = 0;
    for (const attr of tag[0].matchAll(/\s([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/g)) {
      const [name, value] = [attr[1] as string, (attr[2] ?? attr[3] ?? attr[4]) as string];
      const start = attr.index + attr[0].length - value.length - (attr[4] === undefined ? 1 : 0);
      refs.push(...tokens(tag[0].slice(end, start), tag.index + end));
      refs.push(
        ...(URL_ATTRIBUTE.test(name)
          ? url(value, tag.index + start)
          : /^style$/i.test(name)
            ? css(value, tag.index + start)
            : tokens(value, tag.index + start, /^(?:srcset|imagesrcset)$/i.test(name))),
      );
      end = start + value.length;
    }
    refs.push(...tokens(tag[0].slice(end), tag.index + end));
    last = tag.index + tag[0].length;
  }
  refs.push(...textRefs(text.slice(last), last));
  return refs;
}

/** JSON strings can contain HTML. Decode for scanning, then map only the path spans back to the original escapes. */
function json(text: string): Reference[] {
  const refs: Reference[] = [];
  let last = 0;
  let key = '';
  for (const match of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"/g)) {
    const between = text.slice(last, match.index);
    refs.push(...tokens(between, last));
    const property = /^\s*:\s*$/.test(between) ? key : '';
    last = match.index + match[0].length;
    try {
      const value = JSON.parse(match[0]) as string;
      key = /^\s*:/.test(text.slice(last)) ? value : '';
      const found = key
        ? tokens(value, 0)
        : URL_PROPERTY.test(property) && value.trimStart().startsWith(PREFIX)
          ? url(value, 0)
          : /^(?:srcset|imagesrcset)$/i.test(property)
            ? tokens(value, 0, true)
            : markup(value);
      if (!found.length) continue;
      // Every JSON escape represents one UTF-16 code unit (including each surrogate escape).
      const offsets = [match.index + 1];
      for (const ch of match[0].slice(1, -1).matchAll(/\\(?:u[\da-f]{4}|.)|[^\\]/gi))
        offsets.push(match.index + 1 + ch.index + ch[0].length);
      for (const r of found)
        refs.push({ path: r.path, start: offsets[r.start] as number, end: offsets[r.end] as number });
    } catch {
      // Malformed jsonProperties are intentionally supported as opaque text.
      key = '';
      refs.push(...tokens(match[0], match.index));
    }
  }
  refs.push(...tokens(text.slice(last), last));
  return refs;
}

export function scanResourceReferences(text: string, isJson = false): Reference[] {
  return isJson ? json(text) : markup(text, true);
}

export function replaceResourceReferences(text: string, isJson = false): string {
  let last = 0;
  let result = '';
  for (const ref of scanResourceReferences(text, isJson)) {
    result += text.slice(last, ref.start) + '{{resource}}';
    last = ref.end;
  }
  return result + text.slice(last);
}

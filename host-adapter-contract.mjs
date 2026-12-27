import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST_ADAPTER_CONTRACT_VERSION = 1;

const defaultSkillsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'skills');
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function decodeHexEscape(source, start, length) {
  const hex = source.slice(start, start + length);
  if (hex.length !== length || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error(
      `invalid YAML hex escape: \\${length === 2 ? 'x' : length === 4 ? 'u' : 'U'}${hex}`,
    );
  }
  const codePoint = Number.parseInt(hex, 16);
  if (codePoint > 0x10ffff) throw new Error('YAML escape is outside the Unicode range');
  return String.fromCodePoint(codePoint);
}

function parseDoubleQuoted(source) {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char !== '\\') {
      out += char;
      continue;
    }
    const next = source[++i];
    if (next === undefined) throw new Error('unterminated YAML double-quoted escape');
    switch (next) {
      case '0':
        out += '\0';
        break;
      case 'a':
        out += '\x07';
        break;
      case 'b':
        out += '\b';
        break;
      case 't':
      case '\t':
        out += '\t';
        break;
      case 'n':
        out += '\n';
        break;
      case 'v':
        out += '\v';
        break;
      case 'f':
        out += '\f';
        break;
      case 'r':
        out += '\r';
        break;
      case 'e':
        out += '\x1b';
        break;
      case ' ':
        out += ' ';
        break;
      case '"':
        out += '"';
        break;
      case '/':
        out += '/';
        break;
      case '\\':
        out += '\\';
        break;
      case 'N':
        out += '\u0085';
        break;
      case '_':
        out += '\u00a0';
        break;
      case 'L':
        out += '\u2028';
        break;
      case 'P':
        out += '\u2029';
        break;
      case 'x':
        out += decodeHexEscape(source, i + 1, 2);
        i += 2;
        break;
      case 'u':
        out += decodeHexEscape(source, i + 1, 4);
        i += 4;
        break;
      case 'U':
        out += decodeHexEscape(source, i + 1, 8);
        i += 8;
        break;
      case '\n':
        while (source[i + 1] === ' ' || source[i + 1] === '\t') i++;
        break;
      case '\r':
        if (source[i + 1] === '\n') i++;
        while (source[i + 1] === ' ' || source[i + 1] === '\t') i++;
        break;
      default:
        throw new Error(`unsupported YAML escape \\${next}`);
    }
  }
  return out;
}

function parseYamlScalar(raw) {
  const value = String(raw ?? '').trim();
  if (value === '' || value.startsWith('#')) return '';
  if (value.startsWith("'")) {
    let end = 1;
    for (; end < value.length; end++) {
      if (value[end] !== "'") continue;
      if (value[end + 1] === "'") {
        end++;
        continue;
      }
      break;
    }
    if (end >= value.length) throw new Error('unterminated YAML single-quoted scalar');
    const rest = value.slice(end + 1).trim();
    if (rest && !rest.startsWith('#')) {
      throw new Error('unexpected content after YAML scalar');
    }
    return value.slice(1, end).replaceAll("''", "'");
  }
  if (value.startsWith('"')) {
    let end = 1;
    for (; end < value.length; end++) {
      if (value[end] === '\\') {
        end++;
        continue;
      }
      if (value[end] === '"') break;
    }
    if (end >= value.length) throw new Error('unterminated YAML double-quoted scalar');
    const rest = value.slice(end + 1).trim();
    if (rest && !rest.startsWith('#')) {
      throw new Error('unexpected content after YAML scalar');
    }
    return parseDoubleQuoted(value.slice(1, end));
  }
  const commentAt = value.search(/\s#/);
  return (commentAt >= 0 ? value.slice(0, commentAt) : value).trim();
}

function parseBlockScalar(header, lines, start) {
  const folded = header.startsWith('>');
  const chomp = header.endsWith('-') ? 'strip' : header.endsWith('+') ? 'keep' : 'clip';
  let indent = null;
  let end = start;
  const collected = [];
  while (end < lines.length) {
    const line = lines[end];
    if (line.trim() === '') {
      collected.push('');
      end++;
      continue;
    }
    const spaces = line.match(/^\s*/)[0].length;
    if (spaces === 0) break;
    if (indent === null) indent = spaces;
    if (spaces < indent) break;
    collected.push(line.slice(indent));
    end++;
  }
  let trailingBlanks = 0;
  while (collected.length > 0 && collected.at(-1) === '') {
    collected.pop();
    trailingBlanks++;
  }
  let value;
  if (folded) {
    value = '';
    let pendingBlankLines = 0;
    let previousMoreIndented = false;
    for (const line of collected) {
      if (line === '') {
        pendingBlankLines++;
        continue;
      }
      const moreIndented = /^[ \t]/.test(line);
      if (value.length > 0) {
        if (pendingBlankLines > 0) value += '\n'.repeat(pendingBlankLines);
        else if (previousMoreIndented || moreIndented) value += '\n';
        else value += ' ';
      } else if (pendingBlankLines > 0) {
        value += '\n'.repeat(pendingBlankLines);
      }
      value += line;
      previousMoreIndented = moreIndented;
      pendingBlankLines = 0;
    }
  } else {
    value = collected.join('\n');
  }
  if (chomp === 'clip') value += '\n';
  else if (chomp === 'keep') value += '\n'.repeat(trailingBlanks + 1);
  return { value, nextIndex: end - 1 };
}

function readFrontmatterFields(block) {
  const fields = new Map();
  const lines = block.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!match || fields.has(match[1])) continue;
    const raw = (match[2] ?? '').trim();
    if (/^[|>][+-]?$/.test(raw)) {
      const scalar = parseBlockScalar(raw, lines, i + 1);
      fields.set(match[1], { raw: scalar.value, block: true });
      i = scalar.nextIndex;
    } else {
      fields.set(match[1], { raw, block: false });
    }
  }
  return fields;
}

function sanitizeControlChars(value) {
  return Array.from(String(value ?? ''), (char) => {
    const code = char.codePointAt(0);
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? '?' : char;
  }).join('');
}

function errorMessage(error) {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const message = sanitizeControlChars(raw).trim().replace(/\s+/g, ' ');
  return message || 'unknown error';
}

export function discoverSkillIds(root = defaultSkillsRoot) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) return false;
      try {
        return (
          statSync(path.join(root, entry.name, 'SKILL.md'), { throwIfNoEntry: false })?.isFile() ===
          true
        );
      } catch {
        return true;
      }
    })
    .map((entry) => entry.name)
    .sort();
}

export function parseSkill(filePath, id = path.basename(path.dirname(filePath))) {
  let source = readFileSync(filePath, 'utf8');
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  const match = source.match(FRONTMATTER_RE);
  if (!match) throw new Error(`Invalid frontmatter in ${id}/SKILL.md`);

  const fields = readFrontmatterFields(match[1]);
  const nameField = fields.get('name');
  const descriptionField = fields.get('description');
  const name = (nameField?.block ? nameField.raw : parseYamlScalar(nameField?.raw)) || id;
  const description = descriptionField?.block
    ? descriptionField.raw
    : parseYamlScalar(descriptionField?.raw);
  if (!description) throw new Error(`Missing description in ${id}/SKILL.md`);

  return { id, name, description, path: path.resolve(filePath), content: match[2] };
}

export function loadSkills(root = defaultSkillsRoot) {
  return discoverSkillIds(root).map((id) => parseSkill(path.join(root, id, 'SKILL.md'), id));
}

export function toSkillRegistration(skill) {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    path: skill.path,
    content: skill.content,
  };
}

export function registerSkills({
  skillsRoot = defaultSkillsRoot,
  register,
  transform = toSkillRegistration,
  onError,
} = {}) {
  if (typeof register !== 'function') throw new TypeError('register must be a function');
  if (typeof transform !== 'function') throw new TypeError('transform must be a function');

  const registered = [];
  const skipped = [];
  for (const id of discoverSkillIds(skillsRoot)) {
    try {
      const skill = parseSkill(path.join(skillsRoot, id, 'SKILL.md'), id);
      const entry = transform(skill);
      register(entry);
      registered.push(entry);
    } catch (error) {
      const safeId = sanitizeControlChars(id);
      const reason = errorMessage(error);
      skipped.push({ id: safeId, reason });
      if (typeof onError === 'function') {
        try {
          const handled = onError(safeId, reason, error);
          if (handled && typeof handled.then === 'function') handled.catch(() => {});
        } catch {
          // Failure isolation must not be broken by a throwing error reporter.
        }
      }
    }
  }
  return { registered, skipped };
}

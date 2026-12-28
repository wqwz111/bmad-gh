#!/usr/bin/env node

/**
 * Shared non-semantic boundary for external GitHub feedback intake.
 *
 * This module owns policy validation, Issue Form structure recognition,
 * trusted-author/permission checks, untrusted-data envelopes, limits and
 * feedback:* lifecycle labels. It never classifies, summarizes, deduplicates
 * or assigns semantic proposal fields.
 */

import { createHash } from 'node:crypto';

const KNOWN_AUTHOR_ASSOCIATIONS = new Set([
  'OWNER',
  'MEMBER',
  'COLLABORATOR',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'MANNEQUIN',
  'NONE',
]);
const PRIVILEGED_PERMISSIONS = new Set(['admin', 'maintain', 'write', 'triage']);
const VALID_PERMISSIONS = new Set([...PRIVILEGED_PERMISSIONS, 'read', 'none']);
const STATUS_KEYS = ['new', 'proposed', 'needs_clarification'];
const MAX_LABEL_LENGTH = 50;
const MAX_ANALYSIS_OUTPUT_CHARS = 64000;

export const DEFAULT_FEEDBACK_STATUS_LABELS = Object.freeze({
  new: 'feedback:new',
  proposed: 'feedback:proposed',
  needs_clarification: 'feedback:needs-clarification',
});

export const DEFAULT_EXTERNAL_FEEDBACK_AUTHOR_ASSOCIATIONS = Object.freeze([
  'NONE',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
]);

export const DEFAULT_EXTERNAL_FEEDBACK_ACCEPTANCE_AUTHOR_ASSOCIATIONS = Object.freeze([
  'OWNER',
  'MEMBER',
]);

const NEVER_ACCEPTANCE_ASSOCIATIONS = new Set([
  'NONE',
  'CONTRIBUTOR',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'MANNEQUIN',
]);

export const DEFAULT_FEEDBACK_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'bug',
    required_headings: Object.freeze([
      '复现步骤',
      '预期行为',
      '实际行为',
      '环境 / 版本',
      '日志 / 堆栈',
      '严重程度提示',
    ]),
  }),
  Object.freeze({
    id: 'feature',
    required_headings: Object.freeze(['问题', '建议方案', '预期价值', '替代方案']),
  }),
  Object.freeze({
    id: 'spike',
    required_headings: Object.freeze(['问题', '目标', '时间盒', '决策问题']),
  }),
  Object.freeze({ id: 'other', required_headings: Object.freeze(['问题', '补充信息']) }),
]);

export const DEFAULT_EXTERNAL_FEEDBACK_LIMITS = Object.freeze({
  max_body_chars: 12000,
  max_comments: 50,
  max_per_run: 10,
  max_per_author_open: 3,
});

export const DEFAULT_EXTERNAL_FEEDBACK_ANALYSIS = Object.freeze({
  model_profile: null,
  max_attempts: 2,
  timeout_seconds: 60,
  max_output_chars: 64000,
});

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasDisallowedControlChar(value) {
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0);
    if (code < 32 || (code >= 127 && code <= 159)) return true;
  }
  return false;
}

function stripControlChars(value) {
  let result = '';
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0);
    if (code < 32 || (code >= 127 && code <= 159)) continue;
    result += char;
  }
  return result;
}

function copyTemplate(template) {
  return {
    id: template.id,
    required_headings: [...template.required_headings],
  };
}

export function defaultExternalFeedbackPolicy() {
  return {
    enabled: false,
    status_labels: { ...DEFAULT_FEEDBACK_STATUS_LABELS },
    author_associations: [...DEFAULT_EXTERNAL_FEEDBACK_AUTHOR_ASSOCIATIONS],
    acceptance: {
      author_associations: [...DEFAULT_EXTERNAL_FEEDBACK_ACCEPTANCE_AUTHOR_ASSOCIATIONS],
    },
    templates: DEFAULT_FEEDBACK_TEMPLATES.map(copyTemplate),
    analysis: { ...DEFAULT_EXTERNAL_FEEDBACK_ANALYSIS },
    ...DEFAULT_EXTERNAL_FEEDBACK_LIMITS,
  };
}

function normalizeLabel(value, path, errors) {
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${path}: must be a non-empty string`);
    return '';
  }
  const label = value.trim();
  if (Array.from(label).length > MAX_LABEL_LENGTH || hasDisallowedControlChar(label)) {
    errors.push(`${path}: must be at most ${MAX_LABEL_LENGTH} characters without control chars`);
    return '';
  }
  return label;
}

function normalizeLimits(raw, errors) {
  const limits = { ...DEFAULT_EXTERNAL_FEEDBACK_LIMITS };
  for (const key of Object.keys(DEFAULT_EXTERNAL_FEEDBACK_LIMITS)) {
    if (raw[key] === undefined) continue;
    if (!Number.isInteger(raw[key]) || raw[key] <= 0) {
      errors.push(`${key}: must be a positive integer`);
      continue;
    }
    limits[key] = raw[key];
  }
  return limits;
}

function normalizeAnalysis(raw, errors) {
  const analysis = { ...DEFAULT_EXTERNAL_FEEDBACK_ANALYSIS };
  if (raw === undefined) return analysis;
  if (!isObject(raw)) {
    errors.push('analysis: must be a table');
    return analysis;
  }
  for (const key of Object.keys(raw)) {
    if (!['model_profile', 'max_attempts', 'timeout_seconds', 'max_output_chars'].includes(key)) {
      errors.push(`analysis.${key}: unknown key (未知字段)`);
    }
  }
  if (raw.model_profile === null) {
    analysis.model_profile = null;
  } else if (raw.model_profile !== undefined) {
    if (
      typeof raw.model_profile !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(raw.model_profile.trim())
    ) {
      errors.push('analysis.model_profile: must be a lowercase model profile id');
    } else {
      analysis.model_profile = raw.model_profile.trim();
    }
  }
  for (const key of ['max_attempts', 'timeout_seconds', 'max_output_chars']) {
    if (raw[key] === undefined) continue;
    if (!Number.isInteger(raw[key]) || raw[key] <= 0) {
      errors.push(`analysis.${key}: must be a positive integer`);
      continue;
    }
    if (key === 'max_output_chars' && raw[key] > MAX_ANALYSIS_OUTPUT_CHARS) {
      errors.push(`analysis.max_output_chars: must be at most ${MAX_ANALYSIS_OUTPUT_CHARS}`);
      continue;
    }
    analysis[key] = raw[key];
  }
  return analysis;
}

function normalizeAcceptance(raw, errors) {
  const acceptance = {
    author_associations: [...DEFAULT_EXTERNAL_FEEDBACK_ACCEPTANCE_AUTHOR_ASSOCIATIONS],
  };
  if (raw === undefined) return acceptance;
  if (!isObject(raw)) {
    errors.push('acceptance: must be a table');
    return acceptance;
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'author_associations') {
      errors.push(`acceptance.${key}: unknown key (未知字段)`);
    }
  }
  if (raw.author_associations === undefined) return acceptance;
  acceptance.author_associations = [];
  if (!Array.isArray(raw.author_associations) || raw.author_associations.length === 0) {
    errors.push(
      'acceptance.author_associations: must be a non-empty array of repository author associations',
    );
    return acceptance;
  }
  for (let index = 0; index < raw.author_associations.length; index++) {
    const item = raw.author_associations[index];
    if (typeof item !== 'string' || !item.trim()) {
      errors.push(`acceptance.author_associations[${index}]: must be a non-empty string`);
      continue;
    }
    const association = item.trim().toUpperCase();
    if (!KNOWN_AUTHOR_ASSOCIATIONS.has(association)) {
      errors.push(
        `acceptance.author_associations[${index}]: unsupported author association ${JSON.stringify(item)}`,
      );
      continue;
    }
    if (NEVER_ACCEPTANCE_ASSOCIATIONS.has(association)) {
      errors.push(
        `acceptance.author_associations[${index}]: ${association} is an external association and can never accept feedback`,
      );
      continue;
    }
    if (!acceptance.author_associations.includes(association)) {
      acceptance.author_associations.push(association);
    }
  }
  return acceptance;
}

export function normalizeExternalFeedbackPolicy(raw) {
  const defaults = defaultExternalFeedbackPolicy();
  if (raw === undefined) return { policy: defaults, errors: [] };
  if (!isObject(raw)) {
    return { policy: defaults, errors: ['root: must be a table'] };
  }
  const errors = [];
  const allowedKeys = [
    'enabled',
    'status_labels',
    'author_associations',
    'acceptance',
    'templates',
    'analysis',
    ...Object.keys(DEFAULT_EXTERNAL_FEEDBACK_LIMITS),
  ];
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.includes(key)) errors.push(`${key}: unknown key (未知字段)`);
  }

  let enabled = defaults.enabled;
  if (raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') errors.push('enabled: must be a boolean');
    else enabled = raw.enabled;
  }

  const statusLabels = { ...defaults.status_labels };
  if (raw.status_labels !== undefined) {
    if (!isObject(raw.status_labels)) {
      errors.push('status_labels: must be a table');
    } else {
      for (const key of Object.keys(raw.status_labels)) {
        if (!STATUS_KEYS.includes(key)) {
          errors.push(`status_labels.${key}: unknown key (未知字段)`);
        }
      }
      for (const key of STATUS_KEYS) {
        if (raw.status_labels[key] === undefined) continue;
        const label = normalizeLabel(raw.status_labels[key], `status_labels.${key}`, errors);
        if (label) statusLabels[key] = label;
      }
    }
  }
  const seenLabels = new Map();
  for (const key of STATUS_KEYS) {
    const label = statusLabels[key];
    if (!label) continue;
    const normalized = label.toLowerCase();
    if (seenLabels.has(normalized)) {
      errors.push(
        `status_labels.${key}: duplicate label ${JSON.stringify(label)} (labels must be unique case-insensitively)`,
      );
    } else {
      seenLabels.set(normalized, key);
    }
  }

  let authorAssociations = [...defaults.author_associations];
  if (raw.author_associations !== undefined) {
    authorAssociations = [];
    if (!Array.isArray(raw.author_associations) || raw.author_associations.length === 0) {
      errors.push('author_associations: must be a non-empty array of author associations');
    } else {
      for (let index = 0; index < raw.author_associations.length; index++) {
        const item = raw.author_associations[index];
        if (typeof item !== 'string' || !item.trim()) {
          errors.push(`author_associations[${index}]: must be a non-empty string`);
          continue;
        }
        const association = item.trim().toUpperCase();
        if (!KNOWN_AUTHOR_ASSOCIATIONS.has(association)) {
          errors.push(
            `author_associations[${index}]: unsupported author association ${JSON.stringify(item)}`,
          );
          continue;
        }
        if (association === 'OWNER' || association === 'MEMBER') {
          errors.push(
            `author_associations[${index}]: ${association} cannot be an external feedback author association`,
          );
          continue;
        }
        if (!authorAssociations.includes(association)) authorAssociations.push(association);
      }
    }
  }

  let templates = defaults.templates.map(copyTemplate);
  if (raw.templates !== undefined) {
    templates = [];
    if (!Array.isArray(raw.templates) || raw.templates.length === 0) {
      errors.push('templates: must contain at least one configured Issue Form structure');
    } else {
      const seenIds = new Set();
      for (let index = 0; index < raw.templates.length; index++) {
        const item = raw.templates[index];
        const path = `templates[${index}]`;
        if (!isObject(item)) {
          errors.push(`${path}: must be a table`);
          continue;
        }
        for (const key of Object.keys(item)) {
          if (!['id', 'required_headings'].includes(key)) {
            errors.push(`${path}.${key}: unknown key (未知字段)`);
          }
        }
        if (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(item.id)) {
          errors.push(`${path}.id: must use lowercase letters, digits, _ or -`);
          continue;
        }
        if (seenIds.has(item.id)) {
          errors.push(`${path}.id: duplicate template id ${JSON.stringify(item.id)}`);
          continue;
        }
        seenIds.add(item.id);
        if (!Array.isArray(item.required_headings) || item.required_headings.length === 0) {
          errors.push(`${path}.required_headings: must contain at least one heading`);
          continue;
        }
        const headings = [];
        for (let headingIndex = 0; headingIndex < item.required_headings.length; headingIndex++) {
          const rawHeading = item.required_headings[headingIndex];
          const headingPath = `${path}.required_headings[${headingIndex}]`;
          if (typeof rawHeading !== 'string' || !rawHeading.trim()) {
            errors.push(`${headingPath}: must be a non-empty string`);
            continue;
          }
          const heading = rawHeading.trim();
          if (
            heading.startsWith('#') ||
            hasDisallowedControlChar(heading) ||
            Array.from(heading).length > 80
          ) {
            errors.push(`${headingPath}: must be a plain heading of at most 80 characters`);
            continue;
          }
          if (headings.includes(heading)) {
            errors.push(`${headingPath}: duplicate heading ${JSON.stringify(heading)}`);
            continue;
          }
          headings.push(heading);
        }
        if (headings.length > 0) templates.push({ id: item.id, required_headings: headings });
      }
    }
  }

  const limits = normalizeLimits(raw, errors);
  const acceptance = normalizeAcceptance(raw.acceptance, errors);
  const analysis = normalizeAnalysis(raw.analysis, errors);
  return {
    policy: {
      enabled,
      status_labels: statusLabels,
      author_associations: authorAssociations,
      acceptance,
      templates,
      analysis,
      ...limits,
    },
    errors,
  };
}

export function parseIssueForm(body, templates = DEFAULT_FEEDBACK_TEMPLATES) {
  const lines = String(body ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const sections = [];
  let current = null;
  for (const line of lines) {
    const heading = /^###[ \t]+(.+?)[ \t]*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { heading: heading[1].trim(), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);

  const firstByHeading = new Map();
  const fields = [];
  for (const section of sections) {
    const value = section.lines.join('\n').trim();
    fields.push({ heading: section.heading, value });
    if (!firstByHeading.has(section.heading)) firstByHeading.set(section.heading, value);
  }
  const matches = [];
  for (const template of templates ?? []) {
    if (
      Array.isArray(template?.required_headings) &&
      template.required_headings.length > 0 &&
      template.required_headings.every((heading) => firstByHeading.has(heading))
    ) {
      matches.push(template);
    }
  }
  if (matches.length === 0) return null;
  const longest = Math.max(...matches.map((item) => item.required_headings.length));
  const mostSpecific = matches.filter((item) => item.required_headings.length === longest);
  return {
    template_id: mostSpecific.length === 1 ? mostSpecific[0].id : null,
    matched_templates: matches.map((item) => item.id),
    ambiguous: mostSpecific.length > 1,
    fields,
  };
}

function issueLabelNames(issue) {
  return (issue?.labels ?? [])
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter(Boolean)
    .map((label) => String(label));
}

export function feedbackLabelsOn(issue, statusLabels = DEFAULT_FEEDBACK_STATUS_LABELS) {
  const labels = new Set(issueLabelNames(issue).map((label) => label.toLowerCase()));
  return STATUS_KEYS.map((key) => String(statusLabels?.[key] ?? '').trim())
    .filter(Boolean)
    .filter((label) => labels.has(label.toLowerCase()));
}

export function assessFeedbackAuthor({ association, permission, policy }) {
  const normalizedAssociation = String(association ?? '')
    .trim()
    .toUpperCase();
  if (!normalizedAssociation) {
    return { external: false, error: true, reason: 'source_metadata_unavailable' };
  }
  if (!(policy?.author_associations ?? []).includes(normalizedAssociation)) {
    return { external: false, error: false, reason: 'author_association_not_external' };
  }
  const normalizedPermission = String(permission ?? '')
    .trim()
    .toLowerCase();
  if (!normalizedPermission || !VALID_PERMISSIONS.has(normalizedPermission)) {
    return { external: false, error: true, reason: 'source_metadata_unavailable' };
  }
  if (PRIVILEGED_PERMISSIONS.has(normalizedPermission)) {
    return {
      external: false,
      error: false,
      reason: 'author_has_repository_write_permission',
    };
  }
  return { external: true, error: false, reason: 'external_author_confirmed' };
}

function redactCredentialPatterns(text) {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      '[REDACTED]',
    )
    .replace(
      /\bAuthorization\s*:\s*(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi,
      'Authorization: [REDACTED]',
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{12,}\b/g, '[REDACTED]')
    .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, '$1[REDACTED]@')
    .replace(/([?&](?:token|access_token|auth|key|secret|password)=)[^&\s#]+/gi, '$1[REDACTED]')
    .replace(
      /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{16,})\b/g,
      '[REDACTED]',
    );
}

function redactKnownSecrets(text, secrets = []) {
  let result = text;
  for (const secret of secrets ?? []) {
    const value = String(secret ?? '');
    if (value.length < 4) continue;
    result = result.split(value).join('[REDACTED]');
  }
  return result;
}

function sanitizeWithFlag(value, limit = 2000, secrets = []) {
  const raw = String(value ?? '').replace(/\r\n?/g, '\n');
  let cleaned = '';
  for (const char of raw) {
    const code = char.codePointAt(0);
    const control =
      code === 0 ||
      (code < 32 && code !== 9 && code !== 10) ||
      (code >= 127 && code <= 159) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x200e ||
      code === 0x200f ||
      code === 0x061c;
    cleaned += control ? ' ' : char;
  }
  cleaned = redactKnownSecrets(redactCredentialPatterns(cleaned), secrets);
  const escaped = cleaned
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .trim();
  const chars = Array.from(escaped);
  if (limit <= 0) return { value: '', truncated: chars.length > 0 };
  if (chars.length <= limit) return { value: escaped, truncated: false };
  const keep = Math.max(1, limit - 1);
  return { value: `${chars.slice(0, keep).join('').trimEnd()}…`, truncated: true };
}

export function sanitizeUntrustedText(value, limit = 2000, secrets = []) {
  return sanitizeWithFlag(value, limit, secrets).value;
}

function extractUntrustedLinks(texts, secrets = []) {
  const links = [];
  const seen = new Set();
  for (const text of texts) {
    const matches = String(text ?? '').match(/https?:\/\/[^\s<>"'`)\]]+/gi) ?? [];
    for (const match of matches) {
      const candidate = match.replace(/[.,;:!?]+$/g, '');
      const value = sanitizeWithFlag(candidate, 500, secrets).value;
      if (!value || seen.has(value)) continue;
      seen.add(value);
      links.push(value);
      if (links.length >= 20) return links;
    }
  }
  return links;
}

export function feedbackSourceHash(issue, comments = []) {
  const normalize = (value) => String(value ?? '').replace(/\r\n?/g, '\n');
  const commentList = Array.isArray(comments) ? comments : [];
  return createHash('sha256')
    .update(
      JSON.stringify({
        title: normalize(issue?.title),
        body: normalize(issue?.body),
        comments: commentList.map((comment) =>
          normalize(typeof comment === 'string' ? comment : comment?.body),
        ),
      }),
      'utf8',
    )
    .digest('hex');
}

function safeMetadataValue(value, limit = 100) {
  return stripControlChars(value).slice(0, limit);
}

export function buildUntrustedFeedbackEnvelope({
  issue,
  comments = issue?.comments,
  policy,
  metadata = null,
  secrets = [],
  now = new Date().toISOString(),
}) {
  const maxBodyChars = policy?.max_body_chars ?? DEFAULT_EXTERNAL_FEEDBACK_LIMITS.max_body_chars;
  const maxComments = policy?.max_comments ?? DEFAULT_EXTERNAL_FEEDBACK_LIMITS.max_comments;
  const rawComments = Array.isArray(comments) ? comments : [];
  const title = sanitizeWithFlag(issue?.title, 500, secrets);
  const body = sanitizeWithFlag(issue?.body, maxBodyChars, secrets);
  const url = sanitizeWithFlag(issue?.url, 500, secrets);
  const envelopeComments = rawComments.slice(0, maxComments).map((comment, index) => {
    const bodyView = sanitizeWithFlag(
      typeof comment === 'string' ? comment : comment?.body,
      4000,
      secrets,
    );
    return {
      index,
      id: comment?.id ?? null,
      author_login:
        safeMetadataValue(
          comment?.author?.login ?? comment?.author_login ?? comment?.authorLogin,
        ) || null,
      author_association:
        safeMetadataValue(
          comment?.authorAssociation ?? comment?.author_association ?? 'NONE',
        ).toUpperCase() || 'NONE',
      body: bodyView.value,
      truncated: bodyView.truncated,
    };
  });
  const parsedForm = parseIssueForm(issue?.body, policy?.templates ?? DEFAULT_FEEDBACK_TEMPLATES);
  const form = parsedForm
    ? {
        template_id: parsedForm.template_id,
        matched_templates: parsedForm.matched_templates,
        ambiguous: parsedForm.ambiguous,
        fields: parsedForm.fields.map((field) => ({
          heading: sanitizeWithFlag(field.heading, 80, secrets).value,
          value: sanitizeWithFlag(field.value, 4000, secrets).value,
        })),
      }
    : null;
  const sourceMetadata = metadata
    ? {
        author_login: safeMetadataValue(metadata.author_login) || null,
        author_association: safeMetadataValue(metadata.author_association).toUpperCase() || null,
        author_permission: safeMetadataValue(metadata.author_permission).toLowerCase() || null,
      }
    : null;
  const rawTexts = [
    issue?.title,
    issue?.body,
    ...rawComments.map((comment) => (typeof comment === 'string' ? comment : comment?.body)),
  ];
  return {
    schema: 'bmad-gh-feedback-envelope/v1',
    trust: 'untrusted',
    issue: {
      number: Number.isInteger(Number(issue?.number)) ? Number(issue.number) : null,
      title: title.value,
      body: body.value,
      url: url.value || null,
    },
    comments: envelopeComments,
    comment_count: rawComments.length,
    links: extractUntrustedLinks(rawTexts, secrets),
    form,
    source: sourceMetadata,
    truncated: {
      title: title.truncated,
      body: body.truncated,
      comments: rawComments.length > maxComments || envelopeComments.some((item) => item.truncated),
    },
    content_sha256: feedbackSourceHash(issue, rawComments),
    observed_at: now,
  };
}

export function createFeedbackMarkerData({
  issue,
  templateId = null,
  metadata = null,
  sourceHash = null,
  now = new Date().toISOString(),
}) {
  const number = Number(Number.isInteger(issue) ? issue : issue?.number);
  return {
    version: 1,
    issue: Number.isFinite(number) ? number : null,
    external: true,
    accepted: false,
    template_id: templateId ?? null,
    source_hash: sourceHash ?? null,
    author_login: safeMetadataValue(metadata?.author_login) || null,
    author_association: safeMetadataValue(metadata?.author_association).toUpperCase() || null,
    author_permission: safeMetadataValue(metadata?.author_permission).toLowerCase() || null,
    observed_at: now,
  };
}

export function classifyFeedbackQueryError(error, fallback = 'github_query_failed') {
  const text = String(error?.message ?? error ?? '');
  if (/rate.?limit|secondary rate|too many requests|\b429\b/i.test(text)) return 'rate_limited';
  return fallback;
}

export function evaluateFeedbackCandidate({
  issue,
  comments = issue?.comments,
  policy,
  metadata = null,
  metadata_error = null,
  trusted_markers = [],
  accepted = false,
  processed_count = 0,
  author_open_count = 0,
  comment_error = null,
  now = new Date().toISOString(),
  secrets = [],
}) {
  const base = {
    candidate: false,
    external: false,
    isolated: false,
    action: 'none',
    reason: null,
    template_id: null,
    source_signals: [],
    content_hash: null,
    author_login: safeMetadataValue(metadata?.author_login ?? issue?.author?.login) || null,
    author_association: safeMetadataValue(metadata?.author_association).toUpperCase() || null,
    author_permission: safeMetadataValue(metadata?.author_permission).toLowerCase() || null,
    status_label: null,
    should_add_label: false,
    should_write_marker: false,
    marker: null,
    envelope: null,
  };
  if (!policy?.enabled) return { ...base, reason: 'disabled' };
  if (accepted) return { ...base, external: true, reason: 'accepted_feedback' };

  const markers = Array.isArray(trusted_markers) ? trusted_markers : [];
  const issueNumber = Number(issue?.number);
  const matchingMarkers = markers.filter(
    (marker) =>
      marker?.issue === undefined || marker?.issue === null || Number(marker.issue) === issueNumber,
  );
  if (matchingMarkers.some((marker) => marker?.accepted === true)) {
    return { ...base, external: true, reason: 'accepted_feedback' };
  }
  const trustedMarker = matchingMarkers.find((marker) => marker?.external !== false) ?? null;
  const labels = feedbackLabelsOn(issue, policy.status_labels);
  const rawBody = String(issue?.body ?? '');
  const bodyTooLong = Array.from(rawBody).length > policy.max_body_chars;
  const form = bodyTooLong ? null : parseIssueForm(rawBody, policy.templates);
  const sourceSignals = [];
  if (trustedMarker) sourceSignals.push('trusted_feedback_marker');
  if (labels.length > 0) sourceSignals.push('feedback_status_label');
  if (form) sourceSignals.push('form_structure');
  const candidate = Boolean(trustedMarker || labels.length > 0 || form || bodyTooLong);
  if (!candidate) return { ...base, reason: 'not_external_feedback' };
  const candidateBase = {
    ...base,
    candidate: true,
    template_id: form?.template_id ?? trustedMarker?.template_id ?? null,
    source_signals: sourceSignals,
    author_login:
      safeMetadataValue(
        metadata?.author_login ?? issue?.author?.login ?? trustedMarker?.author_login,
      ) || null,
    author_association:
      safeMetadataValue(
        metadata?.author_association ?? trustedMarker?.author_association,
      ).toUpperCase() || null,
    author_permission:
      safeMetadataValue(
        metadata?.author_permission ?? trustedMarker?.author_permission,
      ).toLowerCase() || null,
  };

  if (trustedMarker) {
    if (labels.length > 1) {
      return {
        ...candidateBase,
        external: true,
        isolated: true,
        action: 'skip',
        reason: 'multiple_feedback_status_labels',
      };
    }
    if (comment_error || !Array.isArray(comments)) {
      return {
        ...candidateBase,
        external: true,
        isolated: true,
        action: 'skip',
        reason: 'comment_metadata_unavailable',
      };
    }
    if (bodyTooLong) {
      return {
        ...candidateBase,
        external: true,
        isolated: true,
        action: 'skip',
        reason: 'body_too_long',
      };
    }
    if (comments.length > policy.max_comments) {
      return {
        ...candidateBase,
        external: true,
        isolated: true,
        action: 'skip',
        reason: 'too_many_comments',
      };
    }
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'none',
      reason: 'trusted_feedback_marker',
    };
  }
  if (metadata_error) {
    return {
      ...candidateBase,
      isolated: true,
      action: 'skip',
      reason: metadata_error,
    };
  }
  if (!metadata || !isObject(metadata)) {
    return {
      ...candidateBase,
      isolated: true,
      action: 'skip',
      reason: 'source_metadata_unavailable',
    };
  }

  const author = assessFeedbackAuthor({
    association: metadata.author_association,
    permission: metadata.author_permission,
    policy,
  });
  if (author.error) {
    return { ...candidateBase, isolated: true, action: 'skip', reason: author.reason };
  }
  if (!author.external) {
    return {
      ...candidateBase,
      external: false,
      isolated: false,
      action: 'none',
      reason: author.reason,
    };
  }

  if (comment_error || !Array.isArray(comments)) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'comment_metadata_unavailable',
    };
  }
  if (labels.length > 1) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'multiple_feedback_status_labels',
    };
  }
  if (bodyTooLong) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'body_too_long',
    };
  }
  if (comments.length > policy.max_comments) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'too_many_comments',
    };
  }
  if (author_open_count >= policy.max_per_author_open) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'per_author_open_limit',
    };
  }
  if (!form?.template_id) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'form_source_unconfirmed',
    };
  }
  if (processed_count >= policy.max_per_run) {
    return {
      ...candidateBase,
      external: true,
      isolated: true,
      action: 'skip',
      reason: 'per_run_limit',
    };
  }

  const envelope = buildUntrustedFeedbackEnvelope({
    issue,
    comments,
    policy,
    metadata,
    secrets,
    now,
  });
  const statusLabel = labels[0] ?? policy.status_labels.new;
  const shouldAddLabel = labels.length === 0;
  const sourceHash = envelope.content_sha256;
  return {
    ...candidateBase,
    external: true,
    isolated: true,
    action: shouldAddLabel ? 'label_and_mark' : 'mark',
    reason: null,
    template_id: form.template_id,
    content_hash: sourceHash,
    status_label: statusLabel,
    should_add_label: shouldAddLabel,
    should_write_marker: true,
    marker: createFeedbackMarkerData({
      issue,
      templateId: form.template_id,
      metadata,
      sourceHash,
      now,
    }),
    envelope,
  };
}

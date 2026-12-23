/**
 * DOM scanning — reads card data from the live Basecamp board DOM.
 * All functions are read-only: they query and return data, never modify the DOM.
 */

import { CARD_WRAP_SELECTOR, COLLAPSED_COLUMN_SELECTOR } from '../constants.js';
import { extractTags } from '../utils/tags.js';
import { parseAuthorName, matchAuthorToAssignee } from '../utils/names.js';

// ──────────────────────────────────────────────
// Card & column helpers
// ──────────────────────────────────────────────

/** Returns true if a card wrap is inside a collapsed kanban column. */
export function isInCollapsedColumn(wrapEl) {
  return wrapEl.closest(COLLAPSED_COLUMN_SELECTOR) !== null;
}

/** Returns the assignee person-ID strings for a card wrap. */
export function getCardAssigneeIds(wrapEl) {
  const imgs = wrapEl.querySelectorAll('.kanban-card__assignee img[data-avatar-for-person-id]');
  return Array.from(imgs).map((img) => img.dataset.avatarForPersonId);
}

/** Returns true when a card has no assignees. */
export function isUnassigned(wrapEl) {
  return getCardAssigneeIds(wrapEl).length === 0;
}

/** Returns the abbreviated author name for a card wrap, or null. */
export function getCardAuthorName(wrapEl) {
  const authorEl = wrapEl.querySelector('.task-details__assignee');
  if (!authorEl) return null;
  // Drop the <time> child: its text varies ("on Feb 23", "Thu at 13:57", "18 minutes ago").
  const clone = authorEl.cloneNode(true);
  clone.querySelectorAll('time').forEach((el) => el.remove());
  return parseAuthorName(clone.textContent);
}

/**
 * Returns a card's due date as a Date (midnight local time), or null if none/unparsable.
 * Reads `.task-details__due-date`, e.g. "Fri, Jul 10" or "Fri, Jul 10, 2027".
 */
export function getCardDueDate(wrapEl) {
  const el = wrapEl.querySelector('.task-details__due-date');
  if (!el) return null;

  const text = el.textContent.trim().replace(/^[A-Za-z]{3},\s*/, '');
  const match = text.match(/^([A-Za-z]{3})\w*\s+(\d{1,2})(?:,\s*(\d{4}))?/);
  if (!match) return null;

  const [, month, day, year] = match;
  const y = year ? parseInt(year, 10) : new Date().getFullYear();
  const date = new Date(`${month} ${day}, ${y}`);
  return isNaN(date.getTime()) ? null : date;
}

/** Returns a card's due date as 'YYYY-MM-DD', or null. */
export function getCardDueDateISO(wrapEl) {
  const date = getCardDueDate(wrapEl);
  return date ? dateToISO(date) : null;
}

/** Formats a Date as local 'YYYY-MM-DD' (no UTC shift, unlike Date#toISOString). */
export function dateToISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns today's local date as 'YYYY-MM-DD'. */
export function getTodayISO() {
  return dateToISO(new Date());
}

/**
 * Get tags from a card wrap element.
 * Reads from the data-bkf-tags cache on the title element if available.
 */
export function getCardTags(wrapEl) {
  const titleEl = wrapEl.querySelector('.kanban-card__title');
  if (!titleEl) return [];
  const stored = titleEl.dataset.bkfTags;
  if (stored && stored !== 'none') return stored.split(',');
  if (stored === 'none') return [];
  return extractTags(titleEl.textContent);
}

// ──────────────────────────────────────────────
// Board-level scans
// ──────────────────────────────────────────────

/**
 * Scan all card wraps for tags.
 * Returns a Map of normalized tag → count.
 */
export function scanTags() {
  const tagCounts = new Map();
  document.querySelectorAll(CARD_WRAP_SELECTOR).forEach((wrap) => {
    if (isInCollapsedColumn(wrap)) return;
    const titleEl = wrap.querySelector('.kanban-card__title');
    if (!titleEl) return;

    const stored = titleEl.dataset.bkfTags;
    let cardTags = [];
    if (stored && stored !== 'none') {
      cardTags = stored.split(',');
    } else if (!stored) {
      cardTags = extractTags(titleEl.textContent);
    }
    cardTags.forEach((t) => tagCounts.set(t, (tagCounts.get(t) || 0) + 1));
  });
  return tagCounts;
}

/**
 * Scan all card wraps for assignees and authors.
 * Returns { assignees: Map, authors: Map, unassignedCount: number }.
 */
export function scanPersons() {
  const assigneeMap = new Map();
  const authorMap = new Map(); // key = abbreviated name, value = { name, count }

  document.querySelectorAll(CARD_WRAP_SELECTOR).forEach((wrap) => {
    if (isInCollapsedColumn(wrap)) return;

    wrap.querySelectorAll('.kanban-card__assignee img[data-avatar-for-person-id]').forEach((img) => {
      const id = img.dataset.avatarForPersonId;
      if (!assigneeMap.has(id)) {
        assigneeMap.set(id, { id, name: img.alt || 'Unknown', src: img.src, count: 0 });
      }
      assigneeMap.get(id).count++;
    });

    const name = getCardAuthorName(wrap);
    if (name) {
      if (!authorMap.has(name)) {
        authorMap.set(name, { name, count: 0 });
      }
      authorMap.get(name).count++;
    }
  });

  // Count unassigned cards
  let unassignedCount = 0;
  document.querySelectorAll(CARD_WRAP_SELECTOR).forEach((wrap) => {
    if (isInCollapsedColumn(wrap)) return;
    if (isUnassigned(wrap)) unassignedCount++;
  });

  // Map authors to assignees for avatar + full name
  for (const [abbrev, authorData] of authorMap) {
    const matched = matchAuthorToAssignee(abbrev, assigneeMap);
    if (matched) {
      authorData.fullName = matched.name;
      authorData.avatarSrc = matched.src;
    }
  }

  return { assignees: assigneeMap, authors: authorMap, unassignedCount };
}

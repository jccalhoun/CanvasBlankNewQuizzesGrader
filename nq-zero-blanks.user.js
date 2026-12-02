// ==UserScript==
// @name         New Quizzes: Zero Blank Answers
// @namespace    https://github.com/jccalhoun
// @version      0.2.0
// @description  Adds a button to the New Quizzes grading view that clicks "Mark as incorrect" on every ungraded question the student left blank, and lists answered questions that still need grading.
// @match        https://ivylearn.ivytech.edu/courses/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // The grading view lives in a frame inside SpeedGrader; skip top-level Canvas pages.
  if (window.top === window.self) return;

  // Set to true to also click "Update" after zeroing (only when nothing else needs grading).
  const AUTO_UPDATE = false;
  // Pause between clicks so React can process each one.
  const CLICK_DELAY_MS = 150;

  const SEL = {
    question: '[data-automation="sdk-grading-result-wrapper"]',
    number: '[data-automation="sdk-position-box-text"] [aria-hidden="true"]',
    response: '[data-automation="sdk-item-wrapper"] .fs-mask .user_content',
    score: '[data-automation="sdk-grading-edit-score-input"]',
    update: '[data-automation="sdk-update-grade-button"]',
  };
  const BLANK_TEXT = '(no answer)';
  const BOX_ID = 'nq-zero-blanks';
  const HILITE = '3px solid #b5112b';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let busy = false;
  let afterRunMsg = ''; // prefix shown in the status line after a run

  // Manually graded questions (they have a "Mark as incorrect" button) whose score box is empty,
  // split into blank responses and answered ones.
  function scan() {
    const blank = [];
    const answered = [];
    for (const q of document.querySelectorAll(SEL.question)) {
      const score = q.querySelector(SEL.score);
      if (!score || score.value.trim() !== '') continue;
      const markBtn = [...q.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Mark as incorrect'
      );
      if (!markBtn) continue;
      const resp = q.querySelector(SEL.response);
      const num = q.querySelector(SEL.number)?.textContent.trim() || '?';
      const item = { q, markBtn, score, num };
      if (resp && resp.textContent.trim() === BLANK_TEXT) blank.push(item);
      else answered.push(item);
    }
    return { blank, answered };
  }

  function buildBox() {
    const box = document.createElement('div');
    box.id = BOX_ID;
    Object.assign(box.style, {
      position: 'fixed',
      top: '8px',
      right: '8px',
      zIndex: 99999,
      maxWidth: '320px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: '4px',
      font: '14px Lato, sans-serif',
    });

    const btn = document.createElement('button');
    btn.type = 'button';
    Object.assign(btn.style, {
      padding: '6px 12px',
      font: 'bold 14px Lato, sans-serif',
      color: '#fff',
      background: '#b5112b',
      border: 'none',
      borderRadius: '4px',
      boxShadow: '0 1px 4px rgba(0,0,0,.3)',
    });
    btn.addEventListener('click', run);

    const status = document.createElement('div');
    Object.assign(status.style, {
      padding: '6px 10px',
      background: '#fff8e1',
      border: '1px solid #e0a800',
      borderRadius: '4px',
      boxShadow: '0 1px 4px rgba(0,0,0,.2)',
      display: 'none',
    });

    box.append(btn, status);
    document.body.appendChild(box);
    return box;
  }

  function jumpTo(q) {
    q.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function refresh() {
    if (busy) return;
    if (!document.querySelector(SEL.question)) return; // grading view not rendered yet
    const box = document.getElementById(BOX_ID) || buildBox();
    const [btn, status] = box.children;
    const { blank, answered } = scan();

    // Only touch the DOM when something changed, or the observer below would loop forever.
    const key = `${blank.length}|${answered.map((a) => a.num).join(',')}|${afterRunMsg}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;

    // Drop the outline from questions that have since been graded.
    const stillOpen = new Set(answered.map((a) => a.q));
    for (const q of document.querySelectorAll(SEL.question)) {
      if (q.style.outline && !stillOpen.has(q)) q.style.outline = '';
    }

    btn.textContent = `Zero blank answers (${blank.length})`;
    btn.disabled = blank.length === 0;
    btn.style.opacity = blank.length ? '1' : '0.5';
    btn.style.cursor = blank.length ? 'pointer' : 'default';

    status.replaceChildren();
    if (afterRunMsg) status.append(afterRunMsg, ' ');
    if (answered.length) {
      status.append(`${answered.length} answered still need grading: `);
      answered.forEach((a, i) => {
        const link = document.createElement('a');
        link.href = '#';
        link.textContent = `Q${a.num}`;
        link.addEventListener('click', (e) => {
          e.preventDefault();
          jumpTo(a.q);
        });
        if (i) status.append(', ');
        status.append(link);
      });
    } else if (afterRunMsg) {
      status.append('Nothing else needs grading. Click Update to save.');
    }
    status.style.display = status.childNodes.length ? 'block' : 'none';
  }

  async function run() {
    const { blank } = scan();
    if (!blank.length) return;
    const box = document.getElementById(BOX_ID);
    const [btn] = box.children;
    busy = true;
    btn.disabled = true;

    let done = 0;
    for (const { markBtn, score } of blank) {
      markBtn.click();
      await sleep(CLICK_DELAY_MS);
      if (score.value.trim() !== '') done++;
      btn.textContent = `Zeroing… ${done}/${blank.length}`;
    }
    const failed = blank.length - done;

    const { answered } = scan();
    afterRunMsg = failed ? `Zeroed ${done}; ${failed} didn't take.` : `Zeroed ${done}.`;

    // Outline what still needs attention.
    for (const a of answered) a.q.style.outline = HILITE;
    const update = document.querySelector(SEL.update);
    if (answered.length) {
      jumpTo(answered[0].q);
    } else if (update) {
      if (AUTO_UPDATE && !failed && !update.disabled) {
        update.click();
        afterRunMsg = `Zeroed ${done} and clicked Update.`;
      } else {
        update.style.outline = HILITE;
        update.style.outlineOffset = '2px';
        jumpTo(update);
      }
    }

    busy = false;
    delete box.dataset.key;
    refresh();
  }

  // React renders the grading view after load and re-renders on changes, so watch the DOM.
  // Typing a score changes an input's value without a DOM mutation, so also refresh on input/click.
  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      refresh();
    });
  };
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  document.addEventListener('input', schedule, true);
  document.addEventListener('click', () => setTimeout(schedule, 100), true);

  refresh();
})();

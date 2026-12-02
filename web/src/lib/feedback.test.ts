import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { clearFeedbackDraft, feedbackDraft, feedbackErrorMessage, FEEDBACK_KINDS, FEEDBACK_MAX, openFeedback, setFeedbackDraft, validateFeedback } from './feedback';

describe('Ge feedback', () => {
  afterEach(() => clearFeedbackDraft());

  it('har fyra sorter med samma id som servern', () => {
    expect(FEEDBACK_KINDS.map((k) => k.id)).toEqual(['bug', 'idea', 'content', 'praise']);
    expect(FEEDBACK_KINDS.every((k) => k.label.length > 0 && k.hint.length > 0)).toBe(true);
  });

  it('kräver sort och text, och stoppar för långt och HTML innan något skickas', () => {
    expect(validateFeedback(null, 'Hej')).toMatch(/Välj/);
    expect(validateFeedback('bug', '   ')).toMatch(/Skriv något/);
    expect(validateFeedback('bug', 'x'.repeat(FEEDBACK_MAX + 1))).toMatch(/högst 2000/);
    expect(validateFeedback('bug', 'x'.repeat(FEEDBACK_MAX))).toBeNull();
    expect(validateFeedback('bug', '<script>alert(1)</script>')).toMatch(/HTML/);
    expect(validateFeedback('idea', 'jag gillar <3 och 2 < 3')).toBeNull();
  });

  it('minns en halvskriven text i minnet tills den skickats', () => {
    setFeedbackDraft('halv text', 'idea');
    expect(feedbackDraft()).toEqual({ text: 'halv text', kind: 'idea' });
    clearFeedbackDraft();
    expect(feedbackDraft()).toEqual({ text: '', kind: null });
  });

  it('säger tydligt att det kräver nät, och att texten finns kvar', () => {
    const offline = feedbackErrorMessage(new ApiError('x', 0, true));
    expect(offline).toMatch(/nät/);
    expect(offline).toMatch(/text finns kvar/i);
    expect(feedbackErrorMessage(new ApiError('x', 429))).toMatch(/Din text finns kvar/);
    expect(feedbackErrorMessage(new ApiError('Skriv något först.', 400))).toBe('Skriv något först.');
    expect(feedbackErrorMessage(new Error('boom'))).toMatch(/Något gick fel/);
  });

  it('openFeedback är ofarligt utan ett monterat ark', () => {
    expect(() => openFeedback({ kind: 'bug' })).not.toThrow();
  });
});

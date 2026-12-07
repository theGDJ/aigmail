import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  status: { enabled: true, status: 'ready', total: 2, processed: 2 },
  stream: vi.fn(), clear: vi.fn(), reindex: vi.fn(), reload: vi.fn(),
}));
vi.mock('../services/index.js', () => ({ assistantApi: { clearHistory: mocks.clear, reindex: mocks.reindex } }));
vi.mock('../services/assistantStream.js', () => ({ streamAssistant: mocks.stream }));
vi.mock('../hooks/useAssistantStatus.js', () => ({
  useAssistantStatus: () => ({ data: mocks.status, loading: false, error: '', reload: mocks.reload }),
  notifyAssistantChange: () => {},
}));
import MailAssistant from './MailAssistant.jsx';
const open = () => { render(<MemoryRouter><Routes><Route path="*" element={<MailAssistant />} /><Route path="/inbox/:id" element={<p>Opened source email</p>} /></Routes></MemoryRouter>); fireEvent.click(screen.getByRole('button', { name: 'Mail Assistant' })); };
beforeEach(() => {
  vi.clearAllMocks(); mocks.status = { enabled: true, status: 'ready', total: 2, processed: 2 };
  mocks.clear.mockResolvedValue({ cleared: true }); mocks.reload.mockResolvedValue(mocks.status);
});
afterEach(cleanup);

describe('Mail Assistant widget', () => {
  it('shows first-use setup and indexing progress', () => {
    mocks.status = { enabled: false, status: 'disabled', total: 0, processed: 0 };
    open(); expect(screen.getByRole('button', { name: 'Enable and index emails' })).toBeTruthy();
  });
  it('shows indexing progress while the job runs', () => {
    mocks.status = { enabled: true, status: 'indexing', total: 5, processed: 2 };
    open(); expect(screen.getByText(/indexing 2 of 5 emails/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' }).disabled).toBe(true);
  });
  it('streams response text and links each cited email', async () => {
    mocks.stream.mockImplementation(async function* () {
      yield { type: 'sources', citations: [{ emailId: 'abc', subject: 'Deadline', sender: 'boss@example.com', date: '2026-01-01' }] };
      yield { type: 'delta', text: 'Due ' }; yield { type: 'delta', text: 'Friday.' }; yield { type: 'done' };
    });
    open(); fireEvent.click(screen.getByRole('button', { name: "Summarize today's unread emails" }));
    expect(await screen.findByText('Due Friday.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Deadline/ }).getAttribute('href')).toBe('/inbox/abc');
    fireEvent.click(screen.getByRole('link', { name: /Deadline/ }));
    expect(await screen.findByText('Opened source email')).toBeTruthy();
  });
  it('stops an in-flight stream', async () => {
    mocks.stream.mockImplementation(async function* (_question, _history, signal) {
      yield { type: 'delta', text: 'Partial' };
      await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Stopped'), { name: 'AbortError' }))));
    });
    open(); fireEvent.click(screen.getByRole('button', { name: 'Any emails from my VIPs?' }));
    expect(await screen.findByText('Partial')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
    expect(await screen.findByText('Generation stopped.')).toBeTruthy();
  });
  it('clears chat and does not keep old turns as history', async () => {
    mocks.stream.mockImplementation(async function* () { yield { type: 'delta', text: 'Answer' }; yield { type: 'done' }; });
    open(); fireEvent.click(screen.getByRole('button', { name: 'What needs a reply?' }));
    await screen.findByText('Answer');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat' }));
    await waitFor(() => expect(mocks.clear).toHaveBeenCalled());
    expect(screen.queryByText('Answer')).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'What needs a reply?' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'What needs a reply?' }));
    await screen.findByText('Answer');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy());
    expect(mocks.stream.mock.calls.at(-1)[1]).toEqual([]);
  });
  it('clears the displayed chat when the assistant is disabled', async () => {
    mocks.stream.mockImplementation(async function* () { yield { type: 'delta', text: 'A private answer' }; yield { type: 'done' }; });
    open(); fireEvent.click(screen.getByRole('button', { name: 'What needs a reply?' }));
    await screen.findByText('A private answer');
    fireEvent(window, new CustomEvent('assistant:change', { detail: { disabled: true } }));
    await waitFor(() => expect(screen.queryByText('A private answer')).toBeNull());
  });
  it('surfaces model errors without a fake answer', async () => {
    mocks.stream.mockImplementation(async function* () { throw new Error('Local model unavailable. Check Ollama.'); });
    open(); fireEvent.click(screen.getByRole('button', { name: 'What needs a reply?' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Local model unavailable');
  });
});

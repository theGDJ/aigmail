import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const mocks = vi.hoisted(() => ({ disable: vi.fn(), reindex: vi.fn(), reload: vi.fn(), notify: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/index.js', () => ({ assistantApi: { disable: mocks.disable, reindex: mocks.reindex } }));
vi.mock('../hooks/useAssistantStatus.js', () => ({ useAssistantStatus: () => ({ data: { enabled: true, status: 'ready' }, loading: false, error: '', reload: mocks.reload }), notifyAssistantChange: mocks.notify }));
vi.mock('../context/ToastContext.jsx', () => ({ useToast: () => mocks.toast }));
import AssistantSettings from './AssistantSettings.jsx';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
it('disables the assistant and requests deletion of the index', async () => {
  vi.stubGlobal('confirm', vi.fn(() => true));
  mocks.disable.mockResolvedValue({ enabled: false }); mocks.reload.mockResolvedValue({ enabled: false });
  render(<AssistantSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Disable and delete index' }));
  await waitFor(() => expect(mocks.notify).toHaveBeenCalledWith(true));
  expect(mocks.disable).toHaveBeenCalledOnce();
});

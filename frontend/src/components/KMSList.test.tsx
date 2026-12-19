import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KMSList } from './KMSList';
import { kms } from '../../wailsjs/go/models';
import { GetKMSKeys, ScheduleKMSKeyDestruction, CreateKMSKey } from '../../wailsjs/go/main/App';

vi.mock('../../wailsjs/go/main/App');

function makeKey(overrides: Partial<kms.KeyInfo> = {}): kms.KeyInfo {
  return new kms.KeyInfo({
    id: '123456789012',
    name: 'my-kms-key',
    description: '',
    status: 'active',
    keyOrigin: 'generated',
    latestVersion: 1,
    tags: [],
    createdAt: '2026-01-01T00:00:00+09:00',
    deletionScheduledAfter: '',
    ...overrides,
  });
}

describe('KMSList', () => {
  beforeEach(() => {
    vi.mocked(GetKMSKeys).mockReset();
    vi.mocked(ScheduleKMSKeyDestruction).mockReset();
    vi.mocked(CreateKMSKey).mockReset();
  });

  it('lists KMS keys returned by GetKMSKeys', async () => {
    vi.mocked(GetKMSKeys).mockResolvedValueOnce([makeKey()]);

    render(<KMSList profile="default" onSelectKey={() => {}} />);

    expect(await screen.findByText('my-kms-key')).toBeInTheDocument();
    expect(GetKMSKeys).toHaveBeenCalledWith('default');
    expect(screen.getByText('アクティブ')).toBeInTheDocument();
  });

  it('shows an empty state when there are no keys', async () => {
    vi.mocked(GetKMSKeys).mockResolvedValueOnce([]);

    render(<KMSList profile="default" onSelectKey={() => {}} />);

    expect(await screen.findByText('KMSキーがありません')).toBeInTheDocument();
  });

  it('navigates to detail when a card is clicked', async () => {
    vi.mocked(GetKMSKeys).mockResolvedValueOnce([makeKey()]);
    const onSelectKey = vi.fn();
    const user = userEvent.setup();

    render(<KMSList profile="default" onSelectKey={onSelectKey} />);
    await screen.findByText('my-kms-key');

    await user.click(screen.getByText('my-kms-key'));

    expect(onSelectKey).toHaveBeenCalledWith('123456789012');
  });

  it('schedules key destruction after confirmation without triggering navigation, then reloads the list', async () => {
    vi.mocked(GetKMSKeys)
      .mockResolvedValueOnce([makeKey()])
      .mockResolvedValueOnce([makeKey({ status: 'pending_destruction', deletionScheduledAfter: '2026-02-01T00:00:00+09:00' })]);
    vi.mocked(ScheduleKMSKeyDestruction).mockResolvedValueOnce(undefined);
    const onSelectKey = vi.fn();
    const user = userEvent.setup();

    render(<KMSList profile="default" onSelectKey={onSelectKey} />);
    await screen.findByText('my-kms-key');

    await user.click(screen.getByRole('button', { name: '削除予約' }));

    expect(onSelectKey).not.toHaveBeenCalled();
    expect(await screen.findByText('KMSキー「my-kms-key」の削除を予約しますか？')).toBeInTheDocument();

    const days = screen.getByLabelText('削除までの日数 (7〜90日)');
    await user.clear(days);
    await user.type(days, '14');
    await user.click(screen.getByRole('button', { name: '削除を予約する' }));

    await waitFor(() => {
      expect(ScheduleKMSKeyDestruction).toHaveBeenCalledWith('default', '123456789012', 14);
    });
    expect(await screen.findByText('削除予定')).toBeInTheDocument();
    expect(screen.getByText(/^削除予定日時: 2026\/0[12]\/\d{2} \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '削除予約' })).toBeDisabled();
  });

  it('does not allow scheduling destruction outside 7 to 90 days', async () => {
    vi.mocked(GetKMSKeys).mockResolvedValueOnce([makeKey()]);
    const user = userEvent.setup();

    render(<KMSList profile="default" onSelectKey={() => {}} />);
    await screen.findByText('my-kms-key');

    await user.click(screen.getByRole('button', { name: '削除予約' }));
    const days = screen.getByLabelText('削除までの日数 (7〜90日)');
    await user.clear(days);
    await user.type(days, '3');

    expect(screen.getByRole('button', { name: '削除を予約する' })).toBeDisabled();
    expect(ScheduleKMSKeyDestruction).not.toHaveBeenCalled();
  });

  it('creates a key with the entered fields, then reloads the list', async () => {
    vi.mocked(GetKMSKeys)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeKey({ name: 'new-key' })]);
    vi.mocked(CreateKMSKey).mockResolvedValueOnce(makeKey({ name: 'new-key' }));
    const user = userEvent.setup();

    render(<KMSList profile="default" onSelectKey={() => {}} />);
    await screen.findByText('KMSキーがありません');

    await user.click(screen.getByRole('button', { name: '+ キー作成' }));
    await user.type(screen.getByPlaceholderText('my-key'), 'new-key');
    await user.type(screen.getByPlaceholderText('任意', { exact: true }), 'a new key');
    await user.click(screen.getByRole('button', { name: '作成する' }));

    await waitFor(() => {
      expect(CreateKMSKey).toHaveBeenCalledWith('default', 'new-key', 'a new key', 'generated', '', []);
    });
    await waitFor(() => {
      expect(GetKMSKeys).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('new-key')).toBeInTheDocument();
  });

  it('requires a plain key when importing a key', async () => {
    vi.mocked(GetKMSKeys).mockResolvedValueOnce([]);
    const user = userEvent.setup();

    render(<KMSList profile="default" onSelectKey={() => {}} />);
    await screen.findByText('KMSキーがありません');

    await user.click(screen.getByRole('button', { name: '+ キー作成' }));
    await user.type(screen.getByPlaceholderText('my-key'), 'imported-key');
    await user.selectOptions(screen.getByRole('combobox'), 'imported');

    const plainKeyInput = screen.getByPlaceholderText('インポートする鍵データ') as HTMLInputElement;
    await user.click(screen.getByRole('button', { name: '作成する' }));

    expect(plainKeyInput.validity.valid).toBe(false);
    expect(CreateKMSKey).not.toHaveBeenCalled();
  });
});

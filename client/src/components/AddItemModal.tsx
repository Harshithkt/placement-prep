import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import type { Difficulty, Item, Topic, TrackKind } from '../api/types';
import { errMsg } from '../hooks/useAsync';
import { useToast } from './Toast';

export function AddItemModal({
  open,
  trackKey,
  trackKind,
  topics,
  editItem,
  onClose,
  onSaved,
}: {
  open: boolean;
  trackKey: string;
  trackKind: TrackKind;
  topics: Topic[];
  editItem?: Item | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('core');
  const [topicId, setTopicId] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [targetCount, setTargetCount] = useState('20');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editItem) {
      setTitle(editItem.title);
      setUrl(editItem.url ?? '');
      setDifficulty(editItem.difficulty ?? 'core');
      setTopicId(editItem.topicId ?? topics[0]?._id ?? '');
      setNewTopic('');
      setTargetCount(String(editItem.targetCount ?? 20));
    } else {
      setTitle('');
      setUrl('');
      setDifficulty('core');
      setTopicId(topics[0]?._id ?? '');
      setNewTopic('');
      setTargetCount('20');
    }
  }, [open, editItem, topics]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      if (editItem) {
        await api.updateItem(editItem._id, {
          title: title.trim(),
          url: url.trim() || null,
          difficulty: trackKind === 'aptitude' ? null : difficulty,
          topicId: topicId || null,
          targetCount: trackKind === 'aptitude' ? Math.max(1, Number(targetCount) || 20) : null,
        });
        toast.success('Item updated');
      } else {
        const chosenTopic = topics.find((t) => t._id === topicId)?.name;
        await api.createItem({
          trackKey,
          title: title.trim(),
          url: url.trim() || null,
          difficulty: trackKind === 'aptitude' ? null : difficulty,
          topicName: newTopic.trim() || chosenTopic || null,
          targetCount: trackKind === 'aptitude' ? Math.max(1, Number(targetCount) || 20) : null,
        });
        toast.success('Item added');
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-lg border border-line bg-card/90 p-5 shadow-xl backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">{editItem ? 'Edit item' : 'Add custom item'}</h3>
          <button type="button" onClick={onClose} className="text-muted hover:text-fg" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label className="label" htmlFor="item-title">
            Title *
          </label>
          <input
            id="item-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={trackKind === 'aptitude' ? 'e.g. Data Interpretation' : 'e.g. Two Sum'}
            className="input"
          />
        </div>

        <div>
          <label className="label" htmlFor="item-url">
            URL (optional)
          </label>
          <input
            id="item-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://leetcode.com/problems/..."
            className="input"
          />
        </div>

        {trackKind !== 'aptitude' ? (
          <div>
            <label className="label" htmlFor="item-diff">
              Difficulty
            </label>
            <select
              id="item-diff"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              className="input"
            >
              <option value="basic">Easy</option>
              <option value="core">Medium</option>
              <option value="pro">Hard</option>
            </select>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="item-target">
              Practice target count
            </label>
            <input
              id="item-target"
              type="number"
              min={1}
              max={500}
              value={targetCount}
              onChange={(e) => setTargetCount(e.target.value)}
              className="input"
            />
          </div>
        )}

        <div>
          <label className="label" htmlFor="item-topic">
            Topic
          </label>
          <select
            id="item-topic"
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            className="input"
          >
            {topics.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
          </select>
          {!editItem && (
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="Or type a new topic name…"
              className="input mt-2 text-xs"
            />
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving…' : editItem ? 'Save changes' : 'Add item'}
          </button>
        </div>
      </form>
    </div>
  );
}
